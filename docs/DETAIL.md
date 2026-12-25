# dsh-ae-studio

**只给 DeepSeek Harness 的 After Effects 2026 插件。**

DeepSeek Harness 把工具调用交给我，我把命令写进文件信箱；AE 里的 bootstrap 轮询执行，把结果写回来。
没有 CEP 面板，没有 ZXP 签名，不改 Adobe 安装目录。AE 2026 装好、允许脚本写文件，就能开始。

## 为什么只给 DSH

- **工具就是 DSH 的工具**：参数和输出都写在 schema 里（类型、必填、输出校验），不合规当场拒，不靠提示词自觉。
- **技能跟着工具走**：插件自带 `ae-studio` 技能，经 DSH 的技能目录加载——什么时候拆层、音频怎么落地、交付前查什么，进门就有。
- **工作区来自会话**：工具按当前 DSH 会话的工作区解析路径，不让你满盘乱跑（`restrictToWorkspace`）。
- **多会话共用一座桥**：AE 只有一个，谁在操作、多久前动过，写进所有权；`takeover: true` 才换手。
- **给代理的一条龙**：素材 → 结构化的 `.aep` → 联系表 → 自包含交付包 → aerender 成片，接口都为「在对话里做完一支片子」设计。

## 能做什么

- **结构化编辑**：`ae_apply` 一次提交一组 op（建合成、纯色、文字、形状、关键帧、表达式、效果、
  父子、遮罩、预合成、相机/灯光、音频、轨道遮罩……），整组一个 undo 组，并自动备份 `.aep`。
- **先验证再动手**：`ae_dry_run` 只解析 comp / layer / property / 字体 / 文件路径，不改工程；
  `ae_verify` 改完读回比对。
- **对象级拆层**：`ae_split_layers` 经 Illustrator 自动化把 `.ai` / `.eps` 里每个对象提升为独立顶层图层并
  存副本（原文件不动）；`ae_layer_map` 把拆出来的 `Object 1..N` 排成带编号对照图，方便认对象。
- **素材来源**：`ae_find_audio`（Freesound，CC0/CC-BY）、`ae_find_image`（Pixabay 图片/视频）、
  `scripts/fetch-music.ps1` / `fetch-sfx.ps1`（Mixkit），自动落盘并记录来源与许可。
- **音频流程**：`ae_audio_wav` 转 WAV → `ae_beat_map` 测 BPM/打标记 → `ae_sfx` 落音效 → `ae_duck` 闪避。
- **看画面**：`ae_preview` 单帧 PNG；`ae_contact_sheet` 多时间点联系表（`labels: true` 带时间码）；
  `ae_diff_frames` 像素对比。
- **交付体检**：`ae_preflight` 报告缺失字体/素材、表达式错误、空 bin / 松散文件夹。
- **可编辑交付**：`ae_save` 存 `.aep`；`ae_collect` 打包工程、素材、字体清单与 `manifest.json`；
  `ae_footage_ops {"action":"relink-folder"}` 把包内工程指到自带 `footage\`，做到自包含。
- **出片**：`ae_render` / `ae_render_batch` / `ae_render_queue` / `ae_templates` / `ae_export_formats`。
- **工程整理**：`ae_organize` 折叠 `个图层` 文件夹并删空 bin；`ae_find_file` 按文件名搜工作区。

## 安装

面向普通用户的逐步教程：[中文安装教程](INSTALL-GUIDE.zh.md) · [English install guide](INSTALL-GUIDE.en.md)。

插件以 DSH bundle 形式装进 profile：

```
Plugins → Add plugin → 选择本目录
```

或由代理执行 `plugin_manager install_bundle`，目标为本目录。安装后新会话可见 72 个 `ae_*` 工具和
`ae-studio` 技能。当前版本要求 DSH `^0.2.0-rc.2 || ^0.3.0-rc.1`，在 **DSH 0.3.0-rc.1** 上实测通过。

## 使用

直接描述目标即可，例如：

> 用 AE 做一个 1920×1080、10 秒的标题动画：深色背景、金色标题淡入上移，做完给我预览图和可编辑工程。

典型链路：`ae_status → ae_launch → ae_inspect → ae_dry_run → ae_apply → ae_verify → ae_preview → ae_save`。

## 前置条件

- 本机安装 Adobe After Effects 2026（26.5x89 zh_CN）实测；更早的 2024/2025 未在本版重测。可选 Illustrator 2026（30.8.1）实测（仅拆层需要）。
- AE 的「首选项 → 脚本和表达式」里勾选**允许脚本写入文件和访问网络**。
- 插件按本机实际存在的盘符动态探测常见 Adobe 安装位置（`Program Files\Adobe` 以及各盘的 `RuanJian\adobe` 工具目录下的 `Adobe After Effects 20xx`），取版本最高者；
  可用 `DSH_AE_ROOT` / `DSH_AI_ROOT` 追加搜索根目录，需要固定时在 profile 的 patch 里设置 `aeExecutable`。

## 已知限制

- AE 是单线程的：脚本跑起来无法从外部中断。任何模态框（授权、崩溃修复、保存确认、脚本报错）
  都会让桥停摆，需要人工点掉，或用 `ae_rescue` 抢救工程。
- 启动时若出现「崩溃修复选项」，必须点**继续**；安全模式不加载脚本，桥起不来。
- `ae_render` 用独立 `aerender` 进程；`reuse: true` 会在渲染期间占住 AE 与桥。
- `.aep` 为 AE 26.x 格式，旧版 AE 打不开；素材是链接而非嵌入，换机器需一并复制（`ae_collect` 会打包）。
- 中文版 AE 的渲染模板名是本地化的（如 `H.264 - 匹配渲染设置 - 15 Mbps`），`ae_templates` 会回报
  `current`，把它直接传给 `ae_render` 的 `om_template`。
- 部分 AE 安装只有 `AIFF 48kHz` 音频输出模板；`ae_audio_wav` 会自动在宿主转成 WAV。

## 版本

当前 `0.38.1`（相对 0.38.0 的发布后维护：英文 README、GitHub Actions、许可证表格修复与文档措辞修正，插件功能不变）。关键节点：0.27–0.30 接入 Freesound / Mixkit / Pixabay 素材；0.31 新增
`ae_layer_map`、`ae_find_file`、联系表时间码；0.32 适配 DSH 0.3.0-rc.1；0.33 修复输出 schema；
0.35 移除风格审计；0.36 命名/归类改为通用做法；0.37 重写发布信息（只面向 DSH 的定位）；0.38 GitHub 首发（自制测试夹具、通用路径、许可证核验）；
0.38.1 发布后维护（英文 README、GitHub Actions、许可证表格修复与兼容性措辞修正）。
变更见 `CHANGELOG.md`，来源见 `PROVENANCE.md`。
