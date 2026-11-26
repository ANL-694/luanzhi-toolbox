# 第三方组件许可说明

应用随附的第三方组件继续遵循各自的许可协议。

## MiSans

- 本应用不随仓库或安装包分发 MiSans 字体文件。若用户已在系统中安装 MiSans，界面会通过本机字体使用它。
- 版权所有：Beijing Xiaomi Mobile Software Co., Ltd.；字体元数据列有汉仪字库信息。
- 官方许可协议要求在使用软件中特别注明 MiSans，并禁止单独分发字体软件或其副本；因此本项目不嵌入或再分发字体文件。
- 官方下载与许可协议：<https://hyperos.mi.com/font/download>。

## Sinter

- 字体文件：`public/fonts/Sinter-Regular.otf`，版本 1.00。
- 字体元数据注明由 Source Han Sans CN 与 Inter 字体组合，并按 SIL Open Font License 1.1 授权。
- OFL 许可文本：<https://openfontlicense.org/open-font-license-official-text/>。

## Cubic 11

- 字体文件：`public/fonts/Cubic.ttf`。
- 字体元数据包含字体许可与署名信息，允许复制、分发和修改；衍生字体须沿用相同许可。
- 字体元数据列出的作者包括 Neo K. Shih-yin、Ke. Cen-cyun、Liu. Luke Liu，以及 M+ BITMAP FONTS 项目作者。

## PawnIO Setup

- 版本：2.2.0。
- 官方发布页：<https://github.com/namazso/PawnIO.Setup/releases/tag/2.2.0>。
- 仓库不分发安装器；用户主动执行 PawnIO 安装或卸载时，应用从官方发布地址下载，并校验 SHA-256：`1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032`。

## 本机字体

`AiDianFengYaHei.ttf` 不随本仓库分发。若本机已安装该字体，应用可通过系统字体使用；也可通过字体导入功能加载用户有权使用的字体文件。

## FxSound FXVAD

- 版本：14.1.0.0
- 来源：<https://github.com/fxsound2/fxsound-driver/tree/v14.1.0.0>
- 来源提交：`2771cd2836a9dd8a3948bba9e0ecf02a8370c52c`（核验日期：2026-11-26）
- 许可文件：`src-tauri/resources/binaries/fxvad/LICENSE` 与 `src-tauri/resources/binaries/fxvad/license.rtf`
- `LICENSE` 为 GNU AGPL v3；`license.rtf` 为 Microsoft Limited Public License 1.1。

## NVIDIA NVAPI

- 文件：`R560-developer/amd64/nvapi64.lib`
- 许可文件：[NVIDIA-NVAPI-LICENSE.txt](../NVIDIA-NVAPI-LICENSE.txt)
- 官方许可来源：<https://github.com/NVIDIA/nvapi/blob/main/License.txt>（访问日期：2026-11-26）

## NVIDIA Profile Inspector

工具二进制不直接提交到仓库。运行 `npm run prepare:nvidia-profile-inspector` 时，会从官方 v3.0.2.3 发布包下载并验证 SHA-256；许可文本见 [NVIDIA-Profile-Inspector-LICENSE.txt](../NVIDIA-Profile-Inspector-LICENSE.txt)。

## ICC 滤镜工具包

- 工具目录：`src-tauri/resources/binaries/icc-tools/`
- 运行时来源：`https://gitee.com/muliuawa/nexbox/raw/master/icc-tools.zip`
- 包含：`DVChange.exe`、`GammaAdjust.exe`、`GammaApplier.exe`、`icc_gen.exe`、`xcalib.exe`
- 这些文件不是本项目源码的一部分，当前不随公开仓库或安装包分发；用户在启用显示滤镜并确认后，由程序从上游地址下载。
- 当前已核实这些文件带有 `RushRush Network Technology Ltd` 的有效 Authenticode 签名，但尚未找到这组二进制的独立许可证或明确的公开再分发授权。不得将其表述为 GPL-3.0 组件。
