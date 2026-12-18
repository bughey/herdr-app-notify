# herdr-app-notify

[English](README.md) | 简体中文

[Herdr app](https://herdr.dev) 的 `desktop-notify` mod：智能体状态变成 **blocked**（需要你处理）或 **done**（已完成），并且 Herdr 窗口不在前台时，发一条系统桌面通知。

| 平台 | 发送方式 |
|---|---|
| macOS | 有 `terminal-notifier` 时用它，点通知会切回 Herdr 并定位到该智能体；没有或失败时用 `osascript` |
| Linux | `notify-send`（blocked 为 critical，done 为 normal） |
| Windows | PowerShell Toast（`Windows.UI.Notifications`） |

## 安装

需要 Python 3.8+，并且 Herdr 正在运行。

**一条命令（不用克隆）：**

```sh
curl -fsSL https://raw.githubusercontent.com/bughey/herdr-app-notify/main/install.py | python3 -
```

**或者克隆后安装：**

```sh
git clone https://github.com/bughey/herdr-app-notify
python3 herdr-app-notify/install.py
```

**或者交给你的编码智能体：** 告诉它「读 `~/.config/herdr-app/AGENTS.md`，安装 https://github.com/bughey/herdr-app-notify 这个 mod」。

**或者用 herdr-pkg**（如果你装了它）：先运行 `pkg.py install bughey/herdr-app-notify --yes`，再运行一次本仓库的 `install.py`，把 mod 挂进布局。

安装脚本会做三件事：

1. 把 `mods/desktop-notify/` 复制到 `~/.config/herdr-app/mods/`（有 `HERDR_APP_HOME` 时用它）。已有的不同版本会先移到 `mod-backups/`。
2. 在你**当前显示的个人布局**里加一个 0px 的块 `{"mod": "desktop-notify"}`，让 mod 在后台常驻。布局文件会先备份成 `*.bak-desktop-notify`。
3. 运行 `herdr-app check` 检查 mod。

常用参数：

```sh
python3 install.py --layout my-main   # 指定布局
python3 install.py --uninstall        # 卸载：移除布局里的块和 mod 文件夹（mod 会留一份在 mod-backups/）
```

> Herdr 自带的布局（`main`、`terminals`、`win98`）是只读的。如果你正在用它们，先复制一份：
> `herdr-app do layout.clone '{"name":"main"}'`（会自动切换到副本），再运行安装脚本。

## 为什么要改布局

这个 mod 不画任何东西，但 Herdr 里的 mod 只有放进布局才会运行。`mod.json` 里的 `"place": "bottom"` 能让 Herdr 自动挂载，但它会把整个布局根节点包进一层新的 column，把根节点上的 `titlebar`、`theme`、`options` 都挪进去。所以这里用 `"place": "none"`，由安装脚本只加一个 0px 块。

## 这个 mod 做了什么（安装前请知悉）

- **会运行系统程序**（通过 `exec`）：`terminal-notifier` / `osascript` / `notify-send` / `powershell.exe`，以及用 `/bin/sh` 查找 `terminal-notifier` 和 `herdr-app`。
- macOS 上，如果 `terminal-notifier` 因为权限被拒（常见于 `brew upgrade` 之后），会自动用 `lsregister` 登记它的 `.app`，再用 `open` 启动一次，然后重发。每个 App 路径只试一次，还不行就用 `osascript`。
- **不联网**，不读写自己文件夹以外的文件。

## macOS 提示

- 想让点通知能跳转，运行 `brew install terminal-notifier`。
- 通知停留多久由系统决定：在系统设置 → 通知里，把 **terminal-notifier**（或用 `osascript` 时的**脚本编辑器**）的样式改成「提醒」，通知就会一直留着，直到你手动关掉。
- brew 装完后从命令行调用如果没有弹出授权，运行一次
  `open "$(brew --prefix terminal-notifier)/terminal-notifier.app"`，再去系统设置里允许通知。

## 文件

```
mods/desktop-notify/main.js    mod 本体
mods/desktop-notify/mod.json   {"place": "none"}
install.py                     安装 / 卸载
RECIPE.md                      从零重建这个 mod 的说明（Herdr 分享格式）
README.md                      英文版说明（默认）
```
