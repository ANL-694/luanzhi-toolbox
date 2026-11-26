# 游戏口琴

游戏口琴在乱枝工具箱桌面端的三角洲页面内运行，复用 HarmonicaScript 的 MIDI 转换引擎。

## 功能

- 本地曲库：添加 MIDI 文件或扫描文件夹、搜索、刷新、从索引移除。源 MIDI 文件保留在原位置。
- 兼容原曲库：首次打开时只读导入 `%LOCALAPPDATA%\HarmonicaScript\library.json` 中的路径索引；后续曲库由工具箱单独维护。
- 转换分析：设置速度、时序方案、自动或手动移调和复音处理方式；查看音符保留、移调、速度上限、修正计数和指法时间轴。
- 指法配置：读取引擎当前生效的指法与时序配置。
- 简谱：预览并导出 `.hsq`。
- 离线试听：生成 WAV，使用工具箱内置音频控件播放；支持曲目队列、上一首/下一首及列表循环。
- 数据导出：支持 `.hscore.json` 和 `.hscore.csv`。

不包含游戏内键鼠输入、游戏宏生成或外设脚本导出。当前引擎的试听和指法时间轴仅支持“保留最高音”复音策略；转换分析和乐谱导出可使用全部列出的复音策略。

## 构建与开发

需要 Windows、PowerShell 7、Node.js、Rust 工具链和 .NET 10 SDK。将 `HARMONICA_PROJECT_PATH` 指向 HarmonicaScript 源码目录：

```powershell
$env:HARMONICA_PROJECT_PATH = "<HarmonicaScript source checkout>"
npm run tauri:dev:harmonica
```

构建 Windows 安装包：

```powershell
$env:HARMONICA_PROJECT_PATH = "<HarmonicaScript source checkout>"
npm run tauri:build:harmonica
```

脚本会发布自包含的 Windows CLI，并把引擎及其 MIT 许可证复制到 `src-tauri/resources/harmonica/`。生成的引擎目录已加入 Git 忽略规则；安装包构建时将资源打入应用。

引擎来源：[`LianZiZhou/HarmonicaScript`](https://github.com/LianZiZhou/HarmonicaScript)。
