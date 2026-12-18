// desktop-notify: when an agent turns "blocked" or "done" while the Herdr
// window is not in the foreground, post a system desktop notification.
//   macOS   : terminal-notifier (if installed, click focuses the agent) → osascript
//   Linux   : notify-send
//   Windows : PowerShell toast (Windows.UI.Notifications)
// Lives in a 0px block of the layout; it draws nothing.

import { View, div } from "gpui-kit";
import { agents, window as appWindow, exec, checking } from "herdr";

const NOTIFY = { blocked: true, done: true };
const LABEL = { blocked: "需要你处理", done: "已完成" };
// Same agent + same status within this window is not re-notified.
const COOLDOWN_MS = 5000;

// Strip control characters and cap length: these go into argv / script literals.
function clean(s, max = 200) {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

const LSREGISTER = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

// Finds terminal-notifier (PATH first, then an app in /Applications or
// ~/Applications, using the binary inside it) and herdr-app. Tagged lines so
// login-shell noise on stdout is ignored.
const FIND_TOOLS = `
tn=$(command -v terminal-notifier 2>/dev/null)
if [ -z "$tn" ]; then
  for a in /Applications/terminal-notifier.app "$HOME/Applications/terminal-notifier.app"; do
    if [ -x "$a/Contents/MacOS/terminal-notifier" ]; then tn="$a/Contents/MacOS/terminal-notifier"; break; fi
  done
fi
echo "TN:$tn"
echo "HA:$(command -v herdr-app 2>/dev/null)"
`;

// Given the terminal-notifier command ($1), prints the .app bundle it runs:
//  1. a *.app folder above the resolved path (a symlink to .app/Contents/MacOS/...);
//  2. for a wrapper script, the .app/Contents/MacOS/ path written in it (brew);
//  3. a terminal-notifier.app next to its bin/ folder.
// Exits 1 if none exists.
const FIND_APP = `
r=$(readlink -f "$1") || exit 1
d=$r
while [ "$d" != "/" ] && [ -n "$d" ]; do
  case "$d" in *.app) [ -d "$d" ] && { echo "$d"; exit 0; } ;; esac
  d=$(dirname "$d")
done
if [ "$(head -c 2 "$r" 2>/dev/null)" = "#!" ]; then
  a=$(grep -o '"[^"]*\\.app/Contents/MacOS/' "$r" | head -n 1 | sed 's/^"//')
  [ -n "$a" ] || a=$(grep -o "[^\\"' ]*\\.app/Contents/MacOS/" "$r" | head -n 1)
  a=\${a%/Contents/MacOS/}
  [ -n "$a" ] && [ -d "$a" ] && { echo "$a"; exit 0; }
fi
a="$(dirname "$(dirname "$r")")/terminal-notifier.app"
[ -d "$a" ] && { echo "$a"; exit 0; }
exit 1
`;

// terminal-notifier exits 3 with "Notifications are not allowed" when macOS refuses it.
function isPermissionError(r) {
  return r.code === 3 || /not allowed|permission/i.test(r.stderr);
}

export default class DesktopNotify extends View {
  init(_props, _cx) {
    this.last = null;           // address -> status seen last render
    this.sentAt = new Map();    // `${address}:${status}` -> ms
    this.notifierPath = undefined; // macOS: terminal-notifier path, null if absent
    this.herdrApp = null;          // absolute herdr-app path for click actions
    this.repaired = new Set();     // terminal-notifier.app paths already re-registered
    this.repairing = null;         // the repair in progress (a Promise<boolean>), if any
  }

  render(_cx) {
    this.scan();
    return div();
  }

  scan() {
    const list = agents();
    const now = new Map(list.map((a) => [a.address, a.status]));
    const prev = this.last;
    this.last = now;
    // First render (and herdr-app check): just record, never notify.
    if (prev === null || checking()) return;

    const w = appWindow();
    const foreground = !!(w && w.active && w.visible);
    if (foreground) return;

    for (const a of list) {
      if (!NOTIFY[a.status] || prev.get(a.address) === a.status) continue;
      const key = `${a.address}:${a.status}`;
      const t = Date.now();
      if (t - (this.sentAt.get(key) ?? 0) < COOLDOWN_MS) continue;
      this.sentAt.set(key, t);
      this.send(w?.platform, a).catch((e) => console.log(`desktop-notify: ${e}`));
    }
    // Forget cooldowns of agents that are gone.
    for (const k of this.sentAt.keys()) {
      if (!now.has(k.slice(0, k.lastIndexOf(":")))) this.sentAt.delete(k);
    }
  }

  async send(platform, a) {
    const who = a.pane_name || a.app || a.program?.name || "agent";
    const tab = a.tab_name || `tab ${a.tab_index}`;
    const title = clean(`${who} ${LABEL[a.status]}`, 80);
    const body = clean(`${a.space_name} › ${tab}${a.title ? ` · ${a.title}` : ""}`);

    if (platform === "macos") return this.sendMac(a, title, body);
    if (platform === "linux") {
      return exec("notify-send", [
        "-a", "Herdr",
        "-u", a.status === "blocked" ? "critical" : "normal",
        title, body,
      ]);
    }
    if (platform === "windows") return this.sendWindows(title, body);
  }

  async sendMac(a, title, body) {
    if (this.notifierPath === undefined) {
      const r = await exec("/bin/sh", ["-lc", FIND_TOOLS]).catch(() => ({ stdout: "" }));
      const pick = (tag) => {
        const l = r.stdout.split("\n").find((s) => s.startsWith(tag));
        return l ? l.slice(tag.length).trim() || null : null;
      };
      this.notifierPath = pick("TN:");
      this.herdrApp = pick("HA:");
    }
    if (this.notifierPath) {
      const args = [
        "-title", "Herdr", "-subtitle", title, "-message", body,
        "-group", `herdr-${a.address}`,
        "-activate", "dev.herdr.app",
      ];
      if (a.status === "blocked") args.push("-sound", "default");
      // Clicking focuses that agent. Addresses are like "t2c" or "vps/t7".
      if (this.herdrApp && /^[\w./-]+$/.test(a.address)) {
        args.push("-execute",
          `'${this.herdrApp}' do agent.focus '{"terminal":"${a.address}"}'`);
      }
      // terminal-notifier → (permission denied: re-register app, retry once) → osascript.
      try {
        let r = await exec(this.notifierPath, args);
        if (r.code !== 0 && isPermissionError(r) && (await this.repairNotifier(args))) {
          r = await exec(this.notifierPath, args);
        }
        if (r.code === 0) return r;
        console.log(`desktop-notify: terminal-notifier exit ${r.code}: ${clean(r.stderr)}; using osascript`);
      } catch (e) {
        // Could not start (uninstalled?): look it up again next time.
        this.notifierPath = undefined;
        console.log(`desktop-notify: terminal-notifier failed: ${e}; using osascript`);
      }
    }
    return this.sendOsascript(title, body);
  }

  // After `brew upgrade` the ad-hoc signed terminal-notifier.app lives in a new
  // Cellar folder macOS hasn't seen, and the CLI is refused without a prompt.
  // Registering the bundle with LaunchServices and launching it once via `open`
  // fixes that. Tried once per app path per mod copy. Returns true only if the
  // bundle was found and both steps succeeded (worth retrying the CLI).
  // Notifications failing at the same moment share one repair: the first starts it,
  // the rest wait for its result (and retry too if it worked).
  repairNotifier(args) {
    if (!this.repairing) {
      this.repairing = this.doRepairNotifier(args).finally(() => { this.repairing = null; });
    }
    return this.repairing;
  }

  async doRepairNotifier(args) {
    const r = await exec("/bin/sh", ["-c", FIND_APP, "_", this.notifierPath])
      .catch(() => ({ code: 1, stdout: "" }));
    const app = r.code === 0 ? r.stdout.trim() : "";
    if (!app) {
      console.log(`desktop-notify: no terminal-notifier.app found for ${this.notifierPath}`);
      return false;
    }
    if (this.repaired.has(app)) return false;
    this.repaired.add(app);
    console.log(`desktop-notify: re-registering ${app}`);
    try {
      const reg = await exec(LSREGISTER, ["-f", app]);
      if (reg.code !== 0) throw new Error(`lsregister exit ${reg.code}: ${clean(reg.stderr)}`);
      // Same -group as the retry, so if this one shows, the retry replaces it.
      const op = await exec("open", ["-g", "-W", app, "--args", ...args], { timeout: 15000 });
      if (op.code !== 0) throw new Error(`open exit ${op.code}: ${clean(op.stderr)}`);
      return true;
    } catch (e) {
      console.log(`desktop-notify: repair failed: ${e}`);
      return false;
    }
  }

  sendOsascript(title, body) {
    // Pass text as argv so nothing needs AppleScript escaping.
    return exec("osascript", [
      "-e", "on run argv",
      "-e", "display notification (item 2 of argv) with title \"Herdr\" subtitle (item 1 of argv)",
      "-e", "end run",
      title, body,
    ]);
  }

  sendWindows(title, body) {
    // Single-quoted PowerShell literals ('' escapes '), XML-escaped inside PS.
    const q = (s) => `'${s.replace(/'/g, "''").replace(/"/g, "'")}'`;
    const script = [
      "$ErrorActionPreference='Stop'",
      "[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]",
      "[void][Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom.XmlDocument,ContentType=WindowsRuntime]",
      `$t=[System.Security.SecurityElement]::Escape(${q(title)})`,
      `$b=[System.Security.SecurityElement]::Escape(${q(body)})`,
      "$x=New-Object Windows.Data.Xml.Dom.XmlDocument",
      "$x.LoadXml('<toast><visual><binding template=''ToastGeneric''><text>'+$t+'</text><text>'+$b+'</text></binding></visual></toast>')",
      "$app='{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'",
      "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))",
    ].join("; ");
    return exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]);
  }
}
