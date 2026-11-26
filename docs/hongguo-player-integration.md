# 红果播放器接入说明

## 使用方式

- 侧栏“红果短剧”进入播放器管理页。
- 优先点击“启动播放器”，让播放器本体按自己的更新提示更新当前副本。
- 若本体更新不可用，工具箱会从 GitHub 检查正式版 ZIP；用户点击备用安装按钮后，工具箱下载、校验并解压到本机管理目录。
- 默认管理目录位于工具箱程序旁的 `managed-apps/hongguo-player/versions/<tag>/`。页面可选择其他可写目录，选择会保存在当前工具箱配置中；若程序目录不可写，请选择有写入权限的位置。
- 更改管理目录只切换后续读取和安装位置，不会自动移动或删除旧目录中的播放器。需要继续使用旧安装时，可重新选择旧的红果管理目录。
- 外部 GitHub 发布页是最后的手动备用入口，不会被工具箱自动导入为受管理版本。
- 首次安装完成后仍需用户点击“启动播放器”；工具箱不在后台自动执行刚下载的第三方程序。
- 仍可通过“选择已有版本”启动本机已有的播放器。

## 更新隔离

每个正式版本解压到独立的 `<工具箱程序目录>/managed-apps/hongguo-player/versions/<tag>/` 目录，或用户选择目录下对应的 `versions/<tag>/`。播放器本体更新只替换它当前副本中的 `短剧播放器.exe`；工具箱备用更新只在新版本目录落盘，不覆盖当前副本、外部选择的程序或正在运行的 EXE。工具箱不自动删除旧版本。

安装流程只接受 `yangbin1322/hongguo-player` 的精确正式版 ZIP 资产和 HTTPS GitHub Releases 地址，并检查 ZIP 大小上限、解压体积、路径边界、符号链接及主程序格式。GitHub 提供有效 SHA-256 digest 时会校验；未提供时，桌面端会在下载前告知用户且要求确认。GitHub API 不可用时，工具箱从正式版页面读取资产，不依赖额外的 HEAD 大小请求；若发行信息未提供大小，则以流式 150 MB 下载上限和 ZIP 内容检查保护安装。下载完成后新版本目录才会发布给工具箱使用。

## 来源与限制

截至 2026-11-26，官方 README 说明正式版 Windows 新安装使用 ZIP；播放器检测到新版本后提示用户重启更新，只替换当前副本中的主 EXE。README 还说明 Windows 程序未进行代码签名，仓库提供预构建程序。乱枝工具箱不把播放器打进自己的安装包，也不重写其界面；播放器继续作为独立桌面程序运行。

- 官方仓库与 README：<https://github.com/yangbin1322/hongguo-player>
- GitHub 正式版发行页：<https://github.com/yangbin1322/hongguo-player/releases/latest>
- 正式版 API：<https://api.github.com/repos/yangbin1322/hongguo-player/releases/latest>
- 当前核验记录：2026-11-26，GitHub API 与正式版发行页均确认 latest 为 `v1.2.33`；Windows ZIP 为 `hongguo-v1.2.33-windows-amd64.zip`，发行页提供有效 SHA-256。工具箱回退解析使用 GitHub expanded assets 页面，适配 API 限流场景。
