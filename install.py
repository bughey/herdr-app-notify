#!/usr/bin/env python3
"""Install (or remove) the desktop-notify mod for the Herdr app.

  python3 install.py                     install into the layout Herdr shows now
  python3 install.py --layout NAME       ...into layouts/NAME.json instead
  python3 install.py --uninstall         remove the mod and its layout block

Without a clone:
  curl -fsSL https://raw.githubusercontent.com/bughey/herdr-app-notify/main/install.py | python3 -

What it does:
  1. Copies mods/desktop-notify/ into <herdr home>/mods/ (an existing, different copy is
     moved to <herdr home>/mod-backups/ first).
  2. Adds one 0px block {"mod": "desktop-notify"} to your personal layout, so the mod runs
     in the background. The layout file is backed up next to it as *.bak-desktop-notify.
     Herdr's own layouts (main, terminals, win98) are read-only: clone one first.
  3. Runs `herdr-app check` on the mod.

Herdr home: $HERDR_APP_HOME, else ~/.config/herdr-app. Standard library only (Python 3.8+).
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

MOD = "desktop-notify"
FILES = ["main.js", "mod.json"]
RAW = "https://raw.githubusercontent.com/bughey/herdr-app-notify/{ref}/mods/desktop-notify/{file}"
BLOCK_ID = "desktop-notify"
SHIPPED_LAYOUTS = {"main", "terminals", "win98"}

HOME = os.environ.get("HERDR_APP_HOME") or os.path.join(os.path.expanduser("~"), ".config", "herdr-app")


def say(msg):
    print(f"[desktop-notify] {msg}")


def die(msg):
    print(f"[desktop-notify] error: {msg}", file=sys.stderr)
    sys.exit(1)


def herdr_app(*args, timeout=30):
    """Runs herdr-app; returns (code, output) or None when it isn't on PATH."""
    exe = shutil.which("herdr-app")
    if not exe:
        return None
    try:
        r = subprocess.run([exe, *args], capture_output=True, encoding="utf-8", errors="replace", timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as e:
        return 1, str(e)
    return r.returncode, (r.stdout + r.stderr).strip()


# ---------------------------------------------------------------- mod files

def source_files(ref):
    """{name: bytes} from the clone next to this script, else from GitHub."""
    here = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else None
    local = os.path.join(here, "mods", MOD) if here else None
    if local and all(os.path.isfile(os.path.join(local, f)) for f in FILES):
        say(f"using files from {local}")
        out = {}
        for f in FILES:
            with open(os.path.join(local, f), "rb") as fh:
                out[f] = fh.read()
        return out
    say(f"downloading from github.com/bughey/herdr-app-notify ({ref})")
    out = {}
    for f in FILES:
        url = RAW.format(ref=ref, file=f)
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                out[f] = r.read()
        except Exception as e:  # noqa: BLE001
            die(f"could not download {url}: {e}")
    return out


def install_mod(files):
    dest = os.path.join(HOME, "mods", MOD)
    if os.path.isdir(dest):
        same = all(
            os.path.isfile(os.path.join(dest, f)) and open(os.path.join(dest, f), "rb").read() == data
            for f, data in files.items()
        )
        if same:
            say(f"mod already up to date: {dest}")
            return dest
        backup = os.path.join(HOME, "mod-backups", f"{MOD}-{time.strftime('%Y%m%d-%H%M%S')}")
        os.makedirs(os.path.dirname(backup), exist_ok=True)
        shutil.move(dest, backup)
        say(f"previous copy moved to {backup}")
    # Build it outside mods/ (Herdr would load a half-written folder there), then move it in.
    os.makedirs(os.path.join(HOME, "mods"), exist_ok=True)
    tmp = tempfile.mkdtemp(prefix=f"{MOD}-")
    for f, data in files.items():
        with open(os.path.join(tmp, f), "wb") as fh:
            fh.write(data)
    shutil.move(tmp, dest)
    say(f"mod installed: {dest}")
    return dest


# ---------------------------------------------------------------- layout

def current_layout():
    r = herdr_app("status")
    if r and r[0] == 0:
        try:
            return json.loads(r[1]).get("layout")
        except ValueError:
            pass
    return None


def walk(node, parent=None):
    yield node, parent
    for child in node.get("children", []) if isinstance(node, dict) else []:
        yield from walk(child, node)


def has_block(root):
    return any(
        isinstance(n, dict) and isinstance(n.get("content"), dict) and n["content"].get("mod") == MOD
        for n, _ in walk(root)
    )


def is_zero_block(n):
    return isinstance(n, dict) and n.get("type") == "block" and n.get("size") == {"px": 0}


def add_block(root):
    """Puts the block beside an existing 0px block (a proven invisible spot), else at the
    end of the root row/column. Returns where it went."""
    block = {"id": BLOCK_ID, "type": "block", "content": {"mod": MOD}, "size": {"px": 0}}
    ids = {n.get("id") for n, _ in walk(root) if isinstance(n, dict)}
    if BLOCK_ID in ids:
        block["id"] = f"{BLOCK_ID}-{int(time.time())}"
    for n, parent in walk(root):
        if parent is not None and is_zero_block(n):
            kids = parent["children"]
            kids.insert(kids.index(n) + 1, block)
            return f"next to the 0px block '{n.get('id')}'"
    if root.get("type") in ("row", "column"):
        root.setdefault("children", []).append(block)
        return "at the end of the layout's root"
    die("the layout's root is not a row or column; add this block yourself:\n  " + json.dumps(block))


def remove_block(root):
    removed = 0
    for n, _ in list(walk(root)):
        if isinstance(n, dict) and "children" in n:
            keep = [c for c in n["children"]
                    if not (isinstance(c, dict) and isinstance(c.get("content"), dict) and c["content"].get("mod") == MOD)]
            removed += len(n["children"]) - len(keep)
            n["children"] = keep
    return removed


def layout_path(name):
    if not name:
        die("could not tell which layout Herdr shows (is it running?). Pass --layout NAME.")
    if name in SHIPPED_LAYOUTS:
        die(
            f"'{name}' is one of Herdr's own layouts, which are read-only.\n"
            f"  Duplicate it (Herdr switches to the copy), then run this again:\n"
            f"    herdr-app do layout.clone '{{\"name\":\"{name}\"}}'"
        )
    p = os.path.join(HOME, "layouts", f"{name}.json")
    if not os.path.isfile(p):
        die(f"no layout file {p}")
    return p


def write_layout(path, root):
    shutil.copy2(path, path + ".bak-desktop-notify")
    tmp = path + ".tmp-desktop-notify"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(root, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    os.replace(tmp, path)


def check_layout_error(name):
    err = os.path.join(HOME, "layouts", f"{name}.error")
    time.sleep(1.5)
    if os.path.isfile(err):
        with open(err, encoding="utf-8", errors="replace") as fh:
            say(f"warning: Herdr reported a layout problem ({err}):\n{fh.read().strip()}")


# ---------------------------------------------------------------- commands

def install(args):
    if not os.path.isdir(HOME):
        die(f"Herdr home not found: {HOME} (set HERDR_APP_HOME if it lives elsewhere)")
    name = args.layout or current_layout()
    path = layout_path(name)  # validate before touching anything
    with open(path, encoding="utf-8") as fh:
        root = json.load(fh)
    dest = install_mod(source_files(args.ref))

    if has_block(root):
        say(f"layout '{name}' already has the block")
    else:
        where = add_block(root)
        write_layout(path, root)
        say(f"added a 0px block to layout '{name}' {where} (backup: {path}.bak-desktop-notify)")
        check_layout_error(name)

    r = herdr_app("check", dest, timeout=60)
    if r is None:
        say("herdr-app is not on PATH; skipped `herdr-app check`")
    elif r[0] != 0:
        die(f"herdr-app check failed:\n{r[1]}")
    else:
        say(r[1])
    say("done. Notifications fire when an agent turns blocked/done while Herdr is not in front.")
    if sys.platform == "darwin" and not shutil.which("terminal-notifier"):
        say("tip: `brew install terminal-notifier` makes clicking a notification jump to the agent.")


def uninstall(args):
    names = [args.layout] if args.layout else [
        f[:-5] for f in sorted(os.listdir(os.path.join(HOME, "layouts")))
        if f.endswith(".json") and f[:-5] not in SHIPPED_LAYOUTS
    ]
    for name in names:
        path = os.path.join(HOME, "layouts", f"{name}.json")
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            root = json.load(fh)
        n = remove_block(root)
        if n:
            write_layout(path, root)
            say(f"removed {n} block(s) from layout '{name}'")
    dest = os.path.join(HOME, "mods", MOD)
    if os.path.isdir(dest):
        backup = os.path.join(HOME, "mod-backups", f"{MOD}-{time.strftime('%Y%m%d-%H%M%S')}")
        os.makedirs(os.path.dirname(backup), exist_ok=True)
        shutil.move(dest, backup)
        say(f"mod removed (kept a copy at {backup})")
    say("done.")


def main():
    ap = argparse.ArgumentParser(description="Install the desktop-notify mod for the Herdr app.")
    ap.add_argument("--layout", help="personal layout to add the block to (default: the one shown now)")
    ap.add_argument("--ref", default="main", help="git branch/tag/commit to download (default: main)")
    ap.add_argument("--uninstall", action="store_true", help="remove the mod and its layout blocks")
    args = ap.parse_args()
    (uninstall if args.uninstall else install)(args)


if __name__ == "__main__":
    main()
