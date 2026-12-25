# dsh-ae-studio

[![CI](https://github.com/WuTong0103/dsh-ae-studio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/WuTong0103/dsh-ae-studio/actions/workflows/ci.yml)

**An Adobe After Effects plugin built only for DeepSeek Harness — verified on After Effects 2026.**

简体中文 · [English](README.en.md)

> **第一次安装？** 看面向普通用户的逐步教程（不需要 Git、Node.js、命令行）：**[中文安装教程](docs/INSTALL-GUIDE.zh.md)** · [English install guide](docs/INSTALL-GUIDE.en.md)

只给 DeepSeek Harness 用的 Adobe After Effects 插件：72 个 `ae_*` 工具，经文件信箱驱动 AE ——
建合成与关键帧、Illustrator 对象级拆层、BGM 卡点、联系表、自包含交付与 aerender 出片。
不要 CEP，不要 ZXP，不改 Adobe 安装目录。

```
DeepSeek Harness session  →  ae_* tools  →  <stateDir>/bridge/{inbox,outbox,heartbeat.json}
                                                   ↘  bootstrap inside AE (scheduleTask poller)
```

## 为什么只给 DSH

- **工具就是 DSH 的工具**：参数与输出都写在 tool schema 里（类型、必填、输出校验），不合规当场拒。
- **技能跟着工具走**：随包一份 `ae-studio` 技能，经 DSH 的技能目录加载——拆层、音频、交付前的步骤进门就有。
- **工作区来自会话**：路径按当前 DSH 会话的工作区解析，受 `restrictToWorkspace` 约束。
- **多会话共用一座桥**：AE 只有一个；谁在操作、多久前动过写进所有权，`takeover: true` 才换手。
- **给代理的一条龙**：素材 → 结构化 `.aep` → 联系表 → 自包含交付包 → aerender 成片。

## 能做什么

- **结构化编辑** — `ae_apply` 一次提交一组 op（合成、纯色、文字、形状、关键帧、表达式、效果、父子、遮罩、预合成、相机/灯光、音频、轨道遮罩……），一个 undo 组，自动备份 `.aep`；`ae_dry_run` / `ae_verify` 先验再改、改完自证。
- **对象级拆层** — `ae_split_layers` 经 Illustrator 自动化把 `.ai` / `.eps` 里每个对象提升为独立顶层图层（存副本，原文件不动）；`ae_layer_map` 把 `Object 1..N` 排成带编号对照图。
- **素材来源** — `ae_find_audio`（Freesound，CC0/CC-BY）、`ae_find_image`（Pixabay 图片/视频）、`scripts/fetch-music.ps1` / `fetch-sfx.ps1`（Mixkit）；落盘并记录来源与许可。
- **音频流程** — `ae_audio_wav` 转 WAV → `ae_beat_map` 测 BPM / 打标记 → `ae_sfx` 落音效 → `ae_duck` 闪避。
- **看画面** — `ae_preview`、`ae_contact_sheet`（`labels: true` 带时间码）、`ae_diff_frames`。
- **交付** — `ae_preflight`、`ae_save`、`ae_collect`（`.aep` + `footage\` + `manifest.json`）、`ae_footage_ops {"action":"relink-folder"}` 让包内工程自包含；`ae_render` / `ae_render_batch` 交给 aerender。

完整 72 个工具（含参数）见 [docs/TOOLS.md](docs/TOOLS.md)；逐项说明见 [docs/DETAIL.md](docs/DETAIL.md)。

## 安装

> 新手请直接看 **[中文安装教程](docs/INSTALL-GUIDE.zh.md)**（含下载、SHA-256 校验、解压、目录选择、AE 设置与故障排查）；下面是要点摘要。

### 前置条件

- DSH **0.3.0-rc.1**（本版实测）。`package.json` 的 `engines.dsh` 允许 `^0.2.0-rc.2 || ^0.3.0-rc.1`；0.2.x 属于声明范围，本版**未重测**。
- Adobe After Effects **2026（26.5x89 zh_CN）**实测；更早的 2024/2025 版本未在本版重测。
- 可选：Adobe Illustrator **2026（30.8.1）**实测（只有 `ae_split_layers` 需要）。
- Node.js **>= 22.12**（仅从仓库运行离线测试时需要；插件本身运行在 DSH 宿主里）。
- AE 里勾选「首选项 → 脚本和表达式 → 允许脚本写入文件和访问网络」。

宿主依赖（`peerDependencies`，由 DSH 安装提供，**不随插件 npm 包分发**，两个都标为 optional）：
`@deepseek-ai/dsh-tools` `^0.1.0-rc.6 || ^0.2.0-rc.2 || ^0.2.1-alpha.1 || ^0.3.0-rc.1` 与
`@deepseek-ai/schemastery` `^3.18.1 || ^3.18.5-alpha.1`。本版实测宿主提供 `dsh-tools` 0.3.0-rc.3、`schemastery` 3.20.1，
详见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

### 装进 DSH

```powershell
git clone https://github.com/WuTong0103/dsh-ae-studio.git
```

然后二选一：

1. 在 DSH 里 **Plugins → Add plugin**，选择克隆下来的目录。
2. 让 DSH 代理调用 `plugin_manager` 工具：`{"action":"install_bundle","target":"<克隆目录的绝对路径>"}`。

也可以下载 Releases 里的 `dsh-ae-studio-<版本>.tgz`，先校验 SHA-256，再 `tar -xzf` 解包，把解出的 `package` 目录按上面的方式安装。

安装后**新开一个 DSH 会话**，应该看到 72 个 `ae_*` 工具和 `ae-studio` 技能。然后：

```
ae_status      # 看 runtime、状态目录、所有权
ae_launch      # 冷启动 AE + 注入 bootstrap（首次可能 30–90 秒）
ae_status      # bridge.alive = true
```

更多配置（`aeExecutable`、`stateDir`、超时、备份保留数）以及可选环境变量（`DSH_WORKSPACE`、`DSH_AE_ROOT`、`DSH_AI_ROOT`、`DSH_ARCHIVE_MIRROR`）见 [INSTALL.md](INSTALL.md)。

## 用法

直接对 DSH 说目标即可，比如：

> 用 AE 做一个 1920×1080、10 秒的标题动画：深色背景、金色标题淡入上移，做完给我预览图和可编辑工程。

典型链路：`ae_status → ae_launch → ae_inspect → ae_dry_run → ae_apply → ae_verify → ae_preview → ae_save`。

## 工作原理

- 插件用 `AfterFX.exe -r bootstrap.jsx` 拉起 AE，脚本设置 `app.exitAfterLaunchAndEval = false` 使 AE 留在后台；bootstrap 用 `app.scheduleTask` 轮询文件信箱并执行命令。
- AE 已经开着（没有桥）时，用 `-noui -r` 注入运行中的实例，不重启它。
- 状态默认在 `%USERPROFILE%\.dsh-ae\`（`owner.json`、`bridge/`、`backups/`）；`stateDir` 可改成绝对路径。
- AE 是单线程的：脚本无法从外部中断，模态框会让桥停摆（用 `ae_rescue` 抢救）。详见「已知限制」。

## 兼容性与已知限制

- DSH `^0.2.0-rc.2 || ^0.3.0-rc.1`；在 DSH 0.3.0-rc.1 上实测 72 个工具、技能、`ae_launch` / `ae_run_jsx` 正常；0.2.x 未在本版重测。
- `.aep` 为 AE 26.x 格式；素材是链接而非嵌入（`ae_collect` 会打包）。
- 启动时若弹「崩溃修复选项」请点**继续**（不要安全模式）；不要强杀 AE，退出用 `ae_quit`。
- 中文版 AE 的渲染输出模板名是本地化的，`ae_templates` 会返回 `current`，直接传给 `ae_render` 的 `om_template`。
- 部分 AE 安装只有 `AIFF 48kHz` 音频输出模板，`ae_audio_wav` 会在宿主转成 WAV。

## 开发与自测

```powershell
node --import ./test/stubs/register.mjs test/offline.mjs   # 离线：72 个工具 + 模板占位符 + 围栏
node test/preflight.mjs                                     # bootstrap 语法预检（Windows Script Host / cscript）
npm pack                                                    # 检查 npm 安装包内容
```

GitHub Actions 工作流 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 在 `windows-latest` 上跑 Node.js 语法检查、离线套件、ES3 预检和 `npm pack` 内容检查（Node 22.x / 24.x）。
**真机 AE / Illustrator 测试需要本机安装对应 Adobe 应用，不在云端 CI 中运行**：脚本在 `test/live-*.mjs`、`test/split-smoke.mjs`。

版本历史见 [CHANGELOG.md](CHANGELOG.md)，来源说明见 [PROVENANCE.md](PROVENANCE.md)，给外部模型的提示词简报见 [docs/PLUGIN-BRIEF.md](docs/PLUGIN-BRIEF.md)。

## 许可

[MIT](LICENSE) © dsh-ae-studio contributors

第三方依赖与许可证核验（版本、版权声明、分发方式）见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

部分工具清单的边界参考了 [Tuanzi010/aemcp](https://github.com/Tuanzi010/aemcp) 的工具列表；未复制其代码，
AE API 行为均在本机 26.5x89 上重新实测（详见 [PROVENANCE.md](PROVENANCE.md)）。
