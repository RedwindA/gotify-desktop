# Gotify Desktop

[English](README.md) | 简体中文

[Gotify](https://gotify.net) 的桌面客户端，只接收消息。它常驻托盘，保持和一个或多个 Gotify 服务器的连接，把消息显示为系统原生通知。优先支持 Windows，其次 macOS，Linux 也能用。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/main-zh-dark.png">
  <img alt="macOS 上的 Gotify Desktop，带原生毛玻璃侧边栏，显示来自两个服务器的消息" src="docs/main-zh-light.png">
</picture>

截图来自 macOS 原生应用，使用演示数据，展示原生毛玻璃侧边栏。侧边栏会融合窗口后方的桌面背景，效果随壁纸和主题变化。[浅色](docs/main-zh-light.png) · [深色](docs/main-zh-dark.png)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/main-windows-zh-dark.png">
  <img alt="Windows 11 上的 Gotify Desktop，带 Mica 侧边栏，显示来自两个服务器的消息" src="docs/main-windows-zh-light.png">
</picture>

截图来自 Windows 11，使用演示数据。侧边栏使用系统的 Mica 材质，会带上壁纸的色调。[浅色](docs/main-windows-zh-light.png) · [深色](docs/main-windows-zh-dark.png)

## 为什么不直接开着 Gotify 网页？

gotify/server 自带的 WebUI 很适合管理服务器，但用来在桌面上接收通知就不太合适：

- **不用一直开着浏览器标签。** WebUI 只有标签页开着时才能收到消息，而浏览器会节流甚至冻结后台标签。Gotify Desktop 是单实例的托盘程序，关掉窗口也照常接收。托盘图标会显示三种状态：全部已读、有未读、有服务器离线。
- **断线自动恢复。** 每个服务器都有一个 supervisor，用 ping/pong 检测 websocket 是否还活着，断开后按退避策略重连，电脑从睡眠中唤醒时会立即重连。重连后通过 REST 补回断线期间漏掉的消息，每条只存一次，不会漏，也不会重复。在 Web UI 或其他客户端删除的消息，这里也会随之消失：Gotify 不推送删除事件，所以每次连接时和之后每 10 分钟，应用都会把本地副本与服务器核对一次。在 Windows 上会使用“Internet 选项”中的系统代理（不读取 PAC 脚本）；在任何系统上，`HTTPS_PROXY` 和 `HTTP_PROXY` 环境变量优先。
- **原生通知，并且有通知策略。** Windows 用 Toast，macOS 用 UNUserNotificationCenter，Linux 用 D-Bus。不需要浏览器授权通知，通知上也不会带浏览器的名字。通知按 Gotify 的 priority 分级：0 不通知，1–3 静默，4–7 普通，8 及以上为高优先级。此外还支持：
  - 免打扰时段（可以跨午夜），可以设置让高优先级消息照常通知；
  - 暂停通知，以及按应用单独静音或设置最低优先级；
  - 合并刷屏：同一应用 10 秒内超过 3 条时合并成一条通知，补回的消息超过 3 条时只显示一条"错过了 N 条"的汇总；
  - 显示消息 extras 中的大图，点击通知打开 extras 中的链接；
  - 通知上带有“标为已读”和“打开链接”按钮。
- **同时连接多个服务器。** WebUI 一次只能登录一个服务器；这里每个服务器都有自己的连接，消息汇总在同一个列表里。
- **本地历史。** 消息保存在本地 SQLite 数据库中，服务器宕机时也能查看历史。可以在设置中改为只保留一周到一年，更早的消息只会从这台电脑上删除。用 Ctrl+点击（⌘+点击）、Shift+点击或 Ctrl+A 选择多条消息，可以一起标为已读或删除；也可以在应用或服务器的菜单中删除它的全部消息。client token 以明文存放在同目录的 `tokens.json` 中，只有当前用户可读：能读到这个文件的人就能以你的 Gotify 用户身份操作。
- **桌面窗口体验。** macOS 上使用原生毛玻璃侧边栏；消息正文用 Markdown 渲染，图片可以在应用内查看；支持深浅色主题和中英文；消息很多时列表依然流畅。

WebUI 仍然更擅长的地方：不用安装，任何有浏览器的设备都能用，而且能管理服务器，包括应用、客户端、用户和插件。Gotify Desktop 只负责接收消息，这些操作请继续在 WebUI 里完成。

## 安装

在 [Releases](../../releases) 下载对应系统的安装包。Windows 用 setup `.exe`，macOS 用 `.dmg`，Linux 用 `.deb`、`.AppImage`，或 `.tar.gz` 配合 `install.sh`。

**AppImage（x86_64）** 使用系统的 GTK 3 和 WebKitGTK 4.1，托盘图标还需要 libayatana-appindicator3。Debian 和 Ubuntu 用户可安装 `libwebkit2gtk-4.1-0` 和 `libayatana-appindicator3-1`。

- 用 `chmod +x Gotify-Desktop-linux-x86_64.AppImage` 或在文件管理器的属性里把文件设为可执行。
- 没有 FUSE 时，可用 `./Gotify-Desktop-linux-x86_64.AppImage --appimage-extract-and-run` 手动启动。**开机启动**不会保留这个参数。
- 应用不会自行更新 AppImage，请用 AppImageUpdate 或 Gear Lever 更新。启用「开机启动」后，请保留原文件名和位置，确保登录时能启动更新后的版本。

安装包没有签名，第一次打开时系统会警告：

- **Windows：** SmartScreen 提示「Windows 已保护你的电脑」，点 **更多信息**，再点 **仍要运行**。
- **macOS：** 第一次尝试打开后，到 **系统设置 → 隐私与安全性** 点 **仍要打开**。也可以运行 `xattr -dr com.apple.quarantine "/Applications/Gotify Desktop.app"`。

## 构建

需要 Go 和 [Bun](https://bun.sh)。整个项目不依赖 cgo。

```sh
cd frontend && bun install && bun run build && cd ..
go run github.com/egoist/mygo/cmd/mygo dev                  # 运行应用
GOTIFY_DEMO=1 go run github.com/egoist/mygo/cmd/mygo dev    # 同上，使用演示数据
go run github.com/egoist/mygo/cmd/mygo build -platform windows/amd64,windows/arm64,darwin/universal,linux/amd64 -o build
```

macOS 的签名和 `.dmg` 需要在 Mac 上生成，Windows 安装包需要 `makensis`。测试和其他命令见 [AGENTS.md](AGENTS.md)。

## 许可证

Copyright © 2026 RedwindA。Gotify Desktop 是自由软件，以 [GNU 通用公共许可证第 3 版](LICENSE)发布。
