# Desktop Notify

An invisible mod that posts a system desktop notification whenever an agent turns
**blocked** (needs you) or **done** (finished) while the Herdr window is not in front:
you're in another app, the window is minimized, covered or on another Space. Nothing is
drawn inside Herdr; Herdr's own toast and attention sound keep working as before.

## What you see

- Nothing in the window. The mod lives in a 0px block of the person's layout.
- A system notification per transition:
  - title (macOS: subtitle under "Herdr"): `<who> 需要你处理` for blocked, `<who> 已完成` for
    done. `<who>` is the pane name, else the agent's reported `app` (e.g. `claude-code`),
    else its program name, else `agent`.
  - body: `<space name> › <tab name or "tab N"> · <terminal title>`.
- macOS with `terminal-notifier`: grouped per agent (a newer one replaces the older),
  blocked plays the default sound, clicking brings Herdr forward and shows that agent.
  With `osascript` only: a plain notification (clicking opens Script Editor).
- Linux: `notify-send -a Herdr`, urgency `critical` for blocked, `normal` for done.
- Windows: a toast from PowerShell's app id with two text lines (title, body).

## How it behaves

- **blocked** / **done**: notify once on the change into that status, only if the window is
  not foreground (`window().active && window().visible` is false).
- **working** / **idle**: never notify. done → idle (the person looked) is silent.
- First render records every agent's status and notifies nothing, so starting Herdr or
  reloading the mod doesn't replay old states.
- The same agent + same status is not notified again within 5 s. Cooldowns of agents that
  are gone are dropped.
- No clicks, keys or hovers inside Herdr.

## Built from

- `mods/desktop-notify/mod.json`: `{"place": "none", "title": "Desktop Notify"}`.
- Layout: one block `{"id": "desktop-notify", "type": "block", "content": {"mod": "desktop-notify"}, "size": {"px": 0}}`,
  placed next to an existing 0px block (the default layout's `search-keys` in the `work`
  column) or appended to the root row/column. `install.py` does this.
- `main.js`: a `View` whose `render(cx)` calls `scan()` and returns `div()`. Herdr re-renders
  on every live-data change, so no polling. `scan()` diffs `agents()` (`address`, `status`)
  against the previous render.
- `herdr` functions: `agents()`, `window()` (`platform`, `active`, `visible`), `exec()`,
  `checking()`. Commands: `agent.focus {terminal}` (run by terminal-notifier's `-execute`
  via `herdr-app do`).
- Programs:
  - macOS: `/bin/sh -lc` once to find `terminal-notifier` (PATH, then
    `/Applications` / `~/Applications/terminal-notifier.app/Contents/MacOS/terminal-notifier`)
    and `herdr-app`. `terminal-notifier -title Herdr -subtitle … -message … -group herdr-<address> -activate dev.herdr.app [-sound default] [-execute "'<herdr-app>' do agent.focus '{\"terminal\":\"<address>\"}'"]`.
    Fallback: `osascript -e 'on run argv' -e 'display notification (item 2 of argv) with title "Herdr" subtitle (item 1 of argv)' -e 'end run' <title> <body>`.
    Repair on a permission error: find the `.app` (an `*.app` ancestor of the resolved
    path; else the `….app/Contents/MacOS/` path written in a wrapper script, as brew's;
    else `../terminal-notifier.app` beside `bin/`), then
    `lsregister -f <app>` and `open -g -W <app> --args <same args>`, then retry once.
  - Linux: `notify-send`.
  - Windows: `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command <script>`
    loading `Windows.UI.Notifications`, app id
    `{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe`.
- No art.

## Watch out

- A mod only runs while a layout shows its block. `"place": "bottom"` makes Herdr dock it
  automatically, but Herdr then wraps the whole layout root in a new column and moves the
  root's `titlebar`, `theme`, `options` and `link_handlers` inside. Keep `"place": "none"`
  and add the 0px block yourself. Herdr's shipped layouts are read-only: clone first.
- The detection runs in `render`; keep it cheap and never notify on the first render or
  while `checking()`.
- Text goes to argv / script literals: strip control characters, cap length; pass
  AppleScript text as `argv` items; PowerShell strings as single-quoted literals with `'`
  doubled and XML-escaped with `SecurityElement.Escape`.
- brew's `terminal-notifier` 3.1.0 is ad-hoc signed and its `.app` lives in a versioned
  Cellar folder. From the CLI, macOS can refuse it (exit 3, "Notifications are not allowed
  for this application") without ever prompting, e.g. after `brew upgrade`. Registering
  and `open`ing the bundle once fixes it; this needs no code change by the person.
- `terminal-notifier` installed as a Ruby gem has no `.app` path in its wrapper: no repair,
  it falls back to `osascript`.
- Notification duration is the system's (macOS banner vs alert style per app; Linux
  server default; Windows short toast). The mod sets none.

## Done when

- `herdr-app check mods/desktop-notify` passes.
- With Herdr in front, an agent turning blocked or done posts no system notification.
- With another app in front, an agent turning blocked posts one notification naming its
  space and tab; done does the same; working and idle post nothing.
- Reloading the mod (saving `main.js`) does not post notifications for agents that are
  already blocked or done.
- macOS with `terminal-notifier`: clicking the notification brings Herdr forward on that agent.
- macOS with `terminal-notifier` failing: the notification still arrives via `osascript`.
