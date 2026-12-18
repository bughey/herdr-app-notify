# herdr-app-notify

English | [简体中文](README.zh-CN.md)

A `desktop-notify` mod for the [Herdr app](https://herdr.dev): when an agent turns **blocked** (needs you) or **done** (finished) while the Herdr window is not in front, it posts a system desktop notification.

| Platform | How it notifies |
|---|---|
| macOS | `terminal-notifier` when available (clicking brings Herdr forward on that agent); `osascript` when it's missing or fails |
| Linux | `notify-send` (urgency `critical` for blocked, `normal` for done) |
| Windows | PowerShell toast (`Windows.UI.Notifications`) |

## Install

Requires Python 3.8+ and a running Herdr.

**One command (no clone):**

```sh
curl -fsSL https://raw.githubusercontent.com/bughey/herdr-app-notify/main/install.py | python3 -
```

**Or clone and install:**

```sh
git clone https://github.com/bughey/herdr-app-notify
python3 herdr-app-notify/install.py
```

**Or ask your coding agent:** "Read `~/.config/herdr-app/AGENTS.md` and install the mod at https://github.com/bughey/herdr-app-notify".

**Or with herdr-pkg** (if you have it): run `pkg.py install bughey/herdr-app-notify --yes`, then run this repo's `install.py` once to add the mod to your layout.

The install script does three things:

1. Copies `mods/desktop-notify/` into `~/.config/herdr-app/mods/` (or `$HERDR_APP_HOME/mods/`). An existing, different copy is moved to `mod-backups/` first.
2. Adds one 0px block `{"mod": "desktop-notify"}` to the **personal layout Herdr shows now**, so the mod runs in the background. The layout file is backed up first as `*.bak-desktop-notify`.
3. Runs `herdr-app check` on the mod.

Options:

```sh
python3 install.py --layout my-main   # pick the layout
python3 install.py --uninstall        # remove the layout block(s) and the mod folder (a copy stays in mod-backups/)
```

> Herdr's own layouts (`main`, `terminals`, `win98`) are read-only. If you use one, duplicate it first:
> `herdr-app do layout.clone '{"name":"main"}'` (Herdr switches to the copy), then run the install script.

## Why it edits your layout

The mod draws nothing, but a Herdr mod only runs while a layout shows it. `"place": "bottom"` in `mod.json` would make Herdr dock it automatically, but Herdr then wraps the whole layout root in a new column and moves the root's `titlebar`, `theme` and `options` inside. So `mod.json` uses `"place": "none"` and the install script adds just a 0px block.

## What the mod does (read before installing)

- **Runs programs** (via `exec`): `terminal-notifier` / `osascript` / `notify-send` / `powershell.exe`, plus `/bin/sh` to locate `terminal-notifier` and `herdr-app`.
- On macOS, if `terminal-notifier` is refused permission (common after `brew upgrade`), it registers its `.app` with `lsregister`, launches it once with `open`, and retries. It tries once per app path, then falls back to `osascript`.
- **No network access**, and it reads or writes no files outside its own folder.

## macOS tips

- For click-to-jump, run `brew install terminal-notifier`.
- How long a notification stays is up to the system: in System Settings → Notifications, set **terminal-notifier** (or **Script Editor** when using `osascript`) to the "Alerts" style and notifications stay until you dismiss them.
- If calling it from the command line after a brew install never shows a permission prompt, run
  `open "$(brew --prefix terminal-notifier)/terminal-notifier.app"` once, then allow notifications in System Settings.

## Files

```
mods/desktop-notify/main.js    the mod
mods/desktop-notify/mod.json   {"place": "none"}
install.py                     install / uninstall
RECIPE.md                      brief for rebuilding this mod from scratch (Herdr's sharing format)
README.zh-CN.md                this README in Simplified Chinese
```
