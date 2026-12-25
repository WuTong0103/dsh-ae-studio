## 0.38.1 — 2026-12-25

公开后的首轮维护版本：只改文档与 CI，不改插件功能（仍为 72 个工具）。

### 文档

- 新增完整英文 README（`README.en.md`）；与中文 README 互相链接；安装步骤、兼容性声明、宿主依赖与 `package.json` 对齐。
- 兼容性措辞改为如实：DSH 0.3.0-rc.1 实测，0.2.x 属 `engines.dsh` 声明范围但本版未重测；AE / Illustrator 2026 实测，2024/2025 未在本版重测。
- 安装说明写明 DSH 的两种安装方式（Plugins → Add plugin / `plugin_manager` 工具调用）及 Release `.tgz` 的安装方法。
- 修复 `THIRD-PARTY-NOTICES.md` 表格：`peerDependencies` 行里的 `||` 未转义，GitHub 渲染时把一行拆成多列；并补充 CI 使用的 GitHub Actions（MIT，不随包分发）。
- DETAIL / PLUGIN-BRIEF / PROVENANCE 当前版本更新为 0.38.1；`package.json` 增加 repository / homepage / bugs 元数据。

### 自动化

- 新增 `.github/workflows/ci.yml`：`windows-latest` 上 Node 22.x / 24.x 的 `node --check`、离线套件、ES3 预检；Node 24 的 `npm pack` 内容检查（含 LICENSE、THIRD-PARTY-NOTICES.md，无 node_modules）。
- 真机 AE / Illustrator 测试**不在**云端 CI 中运行（需要本机安装 Adobe 应用）。

## 0.38.0 — 2026-12-25

GitHub 发布准备（含发布前审计整改，同一发布版本）。

- README 重写为 GitHub 落地页：定位、功能、安装、用法、原理、限制、开发与许可；72 工具表移到 `docs/TOOLS.md`。
- 新增 `LICENSE`（MIT）。
- 新增 `docs/releases/v0.38.0.md`（GitHub Release 正文）。
- 新增 `.gitattributes`（文本 LF，PowerShell 脚本 CRLF）。
- 修正旧 README 里过期的版本号与工具数。

### 发布前审计整改

- **来源不明的资源全部替换为自制资源**：`test/fixtures/cny-1.ai`（`make-artwork.jsx` 在 Illustrator 2026 中生成）、
  `test/fixtures/fade-in.ffx`（`make-preset.jsx` 在 AE 2026 中用 `Layer.savePreset()` 生成）、
  `icon.svg`（重绘原创图标）。哈希、制作方式见 `test/fixtures/README.md`；旧件不再随公开快照分发。
- **去掉个人电脑默认路径**：`scripts/*.ps1` 的默认 Workspace / OutDir / Mirror 改为环境变量
  （`DSH_WORKSPACE`、`DSH_ARCHIVE_MIRROR`）或按脚本位置的项目相对路径推导；
  AE / Illustrator 自动探测由写死的盘符改为枚举本机实际盘符，并可用 `DSH_AE_ROOT` / `DSH_AI_ROOT` 追加根目录。
- **测试自包含**：`test/live-tools.mjs` 不再依赖作者工作区的旧项目音/图素材，改为运行时由
  `test/fixtures/make-media.mjs` 合成到 `<workspace>/临时/ae-smoke/media`；`.ffx` / `.ai` 夹具改为相对测试文件解析。
- 4 篇 `docs/回归/` 报告补「历史版本 + 素材已替换」说明。
- `PROVENANCE.md` 填入已核实的许可证：DSH peer 包（MIT，版本 0.3.0-rc.3 / 3.20.1 等）与
  aemcp 参考声明（自定义非商用许可，仅参考清单，未复制代码）。
- 新增/更新 `docs/release-audit/v0.38.0-audit.md`。
- 新增 `THIRD-PARTY-NOTICES.md`：实际安装的 5 个 DSH peer/传递依赖版本、LICENSE 原文、SHA-256 证据、分发边界与 MIT/NOTICE 结论；加入 `files` 随 npm 包发布。

## 0.37.0 — 2026-12-25

重写发布信息：只面向 DeepSeek Harness 的定位与口吻。

### 发布信息

- DSH 插件卡片（`locale/zh.json` / `locale/en.json`）：明说"只给 DeepSeek Harness 的 After Effects 2026 插件"，
  72 个 `ae_*` 工具、文件信箱、免 CEP/ZXP。
- `package.json` description、README 首屏同步重写（第一人称、"只给 DSH"的定位）。
- `docs/DETAIL.md` 全文重写：新增「为什么只给 DSH」一节（DSH 工具 schema、技能目录、会话工作区、多会话所有权、代理一条龙）。
- `docs/PLUGIN-BRIEF.md` 抬头同步版本 0.37.0 与 DSH 专用定位。

## 0.36.0 — 2026-12-25

命名 / 归类规范改成大众化的通用做法，不再绑定个人作业风格。

### 调整

- SKILL「硬规则速查」与「命名与归类（通用做法）」：去掉必须叫 `总合成` / `第一幕`…`第N幕`、必须无前缀、必须按幕分 bin、主合成只放幕这些硬性要求；
  改为常见做法：见名知意即可，前缀式（`背景_红纸`）或直接式（`灯笼1`）都行；bin 可按类型（合成/预合成/素材/音频/纯色）或按镜头/场次分；
  主合成里放镜头预合成，音频/字幕放主合成或子合成都行；文件用 `主题_版本`；源文件不改名保留。
- `docs/PLUGIN-BRIEF.md` 第 4 节同步改为通用做法。
- `AE\命名规范.md` 重写为通用指南（保留原文件不改名、交付包自包含）。
- `scripts/check-ae-layout.ps1` 不再卡命名风格（去掉七前缀、日期文件夹、分辨率后缀、预览/交付包命名等正则检查）；
  只保留目录结构、`00_说明.md`、manifest、`交付说明.md`、音频来源记录这些结构性检查。

## 0.35.0 — 2026-12-25

移除"反 AI 味"功能（这是作业需求，不属于通用插件能力）。

### 移除

- 工具 **`ae_style_check`**（连同 AE 侧 `dshStyleCheck` 与分发）；工具数 73 → 72。
- SKILL 里的 A3「人味母题 / 反 AI 套路」段、交付前"反 AI 味"自查清单、顶部硬规则里的"不要 AI 味"条。
- `ae_transition` / `ae_template` / `ae_grade` 描述里关于"AI cut / 模板脸 / machine-graded"的提示语，恢复中性描述。
- README / DETAIL / PLUGIN-BRIEF / locale / package description 里的"风格自查（反 AI 味）"字样与工具计数 72。

命名与归类规范（`总合成` / `第一幕` / 无前缀 / 源文件不改名）保留不动。

## 0.34.0 — 2026-12-25

重写对外的发布信息（功能与版本未变，文案统一）。

### 发布信息

- DSH 插件卡片文案（`locale/zh.json`、`locale/en.json`）：73 个工具、三源免费素材、拆层、卡点、
  联系表、风格自查、自包含交付、DSH 0.3 适配。
- `package.json` 的 description 与 README 首屏同步为同一版介绍。
- `docs/DETAIL.md` 重写：补对象识别、素材源、音频流程、风格审计、自包含交付与 DSH 0.3 说明。
- `docs/PLUGIN-BRIEF.md` 升到 0.34.0 / 73 个工具，工具清单补 `ae_layer_map`、`ae_find_file`。
- `CHANGELOG.md` 各版本之间补空行。

## 0.33.0 — 2026-12-14

按 1214 模型实作会话暴露的问题修：

### 修复

- **`ae_layer_map` 输出 schema**：把 `failures`/`failedNames` 声明进 schema（之前未声明被 DSH 判为 invalid output，整个调用失败）。
- **`ae_project_ops`**：`consolidate` / `remove-unused` 返回的 `before`/`after` 补进 schema。
- README 离线工具数 68 → 73。

### 技能

- SKILL 顶部新增「硬规则速查」：只改工程内部（源文件不改名）、无前缀命名/总合成/第N幕、按幕分 bin、总合成只放幕、`Object N` 用 `ae_layer_map`、音频源与交付流程、反 AI 味要点、`ae_run_jsx kit` 用途。1214 会话里出现的"源文件也被分类/命名""整理后像 AI"就是这些规则没被读到。

## 0.32.0 — 2026-12-14

适配 DSH **0.3.0-rc.1**（本次 DSH 升级后插件曾因版本门禁被整体跳过）。

### 兼容

- `package.json` 增加 `engines.dsh: "^0.2.0-rc.2 || ^0.3.0-rc.1"`（有 `engines.dsh` 时它单独决定兼容性）。
- `peerDependencies["@deepseek-ai/dsh-tools"]` 范围追加 `|| ^0.3.0-rc.1`。
- 在 0.3.0-rc.1 上实测：73 个 `ae_*` 工具与 `ae-studio` 技能正常加载；`ae_status` 能定位工作区；
  `ae_launch` 起 AE 26.5x89、`ae_run_jsx` 正常返回（`app.version=26.5x89`）。
- 文档同步：INSTALL / DETAIL 的 DSH 版本与工具数（67 → 73）更正。

## 0.31.0 — 2026-12-13

拆层后的对象识别与交付排障（71 → 73 工具）。

### 新增

- **`ae_layer_map`**：把一个合成的所有图层排成带编号的网格并渲染一张 PNG，
  返回"编号 → 图层名/来源/格子"映射；结束后还原位置、缩放、旋转、父级、表达式
  （关键帧属性用 t=0 关键帧实现，恢复时删除临时关键帧）。用于拆层后全是 `Object 1..N` 的场景。
- **`ae_find_file`**：按文件名在工作区递归搜索（大小写不敏感、可按扩展名过滤），
  解决"素材在 春节素材 / 素材1 两处、直接按路径找不到"的来回。

### 改进

- `ae_contact_sheet` 新增 `labels: true`：每格左下角烧入时间码，反复看联系表时不用猜第几秒。
- `ae_preflight` 新增 `looseBins`：列出名字里带"个图层"的松散文件夹。
- `ae_style_check` 的 single-effect 告警只对 ≥8 层的合成报，减少源合成噪声。
- 注入 poller 前先做语法检查：脚本有语法错误时由 DSH 直接报错，不再弹 AE 模态框卡死（这次踩过）。

## 0.30.0 — 2026-12-13

素材来源补齐：Pixabay 图片/视频 + Mixkit 音效（70 → 71 工具）。

### 新增

- **`ae_find_image`**：按主题搜 Pixabay 图片/视频，按最小宽度过滤，下载到 `AE\素材库\图片\_候选`，
  写 `来源记录_图片.csv`（id / tags / Pixabay 内容许可 / 页面 URL）。
- **`scripts/fetch-sfx.ps1`**：Mixkit 音效页抓取（gong / fireworks / cymbal / drum…），
  命名 `音效_<tag>_<id>.mp3`，来源写 `来源记录.csv`。

### 说明

- Pixabay key 读 `PIXABAY_API_KEY` 或 `~/.dsh-ae/pixabay.token`；Freesound key 读 `~/.dsh-ae/freesound.token`。
- 三个源都只下载到 `素材库\_候选`，不自动进工程；选定后导入/重链。

## 0.29.0 — 2026-12-12

把"去 AI 化"变成插件能力（69 → 70 工具）。

### 新增

- **`ae_style_check`**：审计工程里的 AI 套路并给 0–100 分：
  镜头时长跨度（等长）、文字层居中比例、发光/粒子层数、每层关键帧密度（过度动画）、效果种类数；
  每条告警带修改建议，交付前和联系表一起看。

### 调整（默认值去套路）

- `ae_transition`：说明里点明 flash 是"最像 AI 的切法"，全片最多一次，其余用硬切。
- `ae_template`：明确模板只是脚手架，交付前必须改母题、节奏与缓动。
- `ae_grade`：一层调色足够，叠暗角+颗粒是最快显机器感的方式。
- `scene-kit` 的 `kitEase` 支持预设 `soft` / `ease` / `snap` / `hold`，不再只有一条 33% 曲线。

### 文档

- 工具数 69 → 70；SKILL 交付前自查增加 `ae_style_check`。

## 0.28.0 — 2026-12-12

按一次春节 MG 实作中暴露的卡点问题补齐（68 → 69 工具）。

### 修复

- **`ae_find_audio` 路径**：workspace 是 `<工作区>\AE` 时不再拼成 `<工作区>\AE\AE\素材库`；
  无结果 / 下载失败返回 `count:0` + 提示，不再抛错中断流程。
- **`ae_split_layers` 非法 JSON**：坐标与画板尺寸统一清洗（NaN / Infinity / -0），
  修复 `invalid output: value is not lossless JSON`。
- **`ae_apply`**：`import` 缺 `path`/`folder` 时报 "import op needs path or folder"，不再 `asset not found: undefined`。
- **`ae_templates`**：工程里没有合成时自动建临时合成做探测，完成后删除，不再 "create one first"。
- **`ae_launch` 所有权**：心跳超过 90 s（AE 已退出/卡死）或 owner 5 分钟未动即可接管，不用等满 10 分钟。

### 新增

- **`ae_audio_wav`**：经 AE 渲染把 MP3/M4A 转 WAV（临时合成 + WAV 输出模板，用后清场），
  之后可直接 `ae_beat_map`。
- **`ae_footage_ops action=relink-folder`**：按文件名批量重链到一个文件夹，交付包自包含化用。
- **`ae_run_jsx kit:true`**：先加载 `lib/scene-kit.jsx`，提供
  `kitText` / `kitSolid` / `kitKey` / `kitEase` / `kitStagger` / `kitParent` / `kitFit` /
  `kitNest` / `kitMaskRect` / `kitBin` / `kitCleanup` 等 20 个 helper。
- **`ae_organize removeEmptyBins`**（默认开）：把 AE 导入生成的 `<name> 个图层` 文件夹并回素材 bin，
  再删除空 bin。
- **`ae_preflight`** 返回 `emptyBins`；**`ae_preview`** 默认输出到工程 `03_预览\`。

### 补充（同日）

- **导入前签名校验**：`.png` 里装的是 JPEG 曾在 AE 里弹 PNGIO 模态框、把桥卡死；
  现在宿主先读文件头，扩展名与字节不符直接报 `not PNG`（jpg/psd/ai/eps/tif 同理）。
- **AIFF→WAV 兜底**：本机 AE 只有 `AIFF 48kHz` 音频输出模板，`ae_audio_wav` 渲染后
  在宿主把 AIFF PCM 转成 WAV（含 16/24/32-bit 字节序转换），再交给 `ae_beat_map`。
- **`dshSafeValue` 修正**：带 `text` 字段的普通对象（如 scene-kit 返回值）不再被折叠成 `{text}`，
  只有真正的 TextDocument 才走文本快路径。
- **scene kit 实测**：`kitText`/`kitSolid`/`kitKey` 在空工程里一次建出 2 层、2 个关键帧；
  `ae_templates` 空工程自动建临时合成；`ae_preflight` 返回 `emptyBins`。

### 文档

- 工具数 68 → 69，SKILL/README/INSTALL 同步。

## 0.27.0 — 2026-12-12

音频来源接入网络免费素材（67 → 68 工具），并把"先找声音"写进流程与交付门禁。

### 新增

- **`ae_find_audio`**：按主题关键词搜 Freesound，过滤 **CC0 / CC-BY**（NC 一律排除）与时长，
  下载 preview MP3 到 `AE\素材库\音频\_候选`，每个文件追加一行到 `来源记录.csv`
  （id / 名称 / 许可 / 作者 / 时长 / 文件名）。token 读 `FREESOUND_TOKEN` 或 `~\.dsh-ae\freesound.token`。
- **`scripts/fetch-audio.ps1`**：同能力的命令行版（批量、可脚本化）。
- **`scripts/fetch-music.ps1`**：Mixkit 标签页抓 BGM（无 API），按 `-Tag` / `-Query` 选曲并记来源。

### 变更

- **检查器**新增规则：项目 `02_素材` 或交付包 `footage\` 里出现 `.mp3` 时，
  `素材库\音频\来源记录.csv` 必须有对应行，否则交付不通过（合成 `.wav` 不受限）。
- **SKILL** 新增 `A2. 音频先落地`：网络免费源为默认、合成音频为备选；音频必须在搭工程前定下来。
- 音频政策改为"网络源为主、合成为辅"（`素材库\README.md` 同步）。

## 0.26.0 — 2026-12-12

把"值得搬"的六项补齐（65 → 67 工具），全部自研。

### 新增

- **`ae_text_style`**：就地改**已有**文字层（字体/字号/填充/描边/字距/行距/基线/仿粗斜体/对齐/文字内容），
  不重建图层，所以关键帧与文字动画器都保留；换字体前用 `dshAssertFont` 校验。
- **`ae_checkpoint`**：命名检查点（`save` / `list` / `restore`）。有工程文件时先原地保存再复制，
  没有文件时直接 Save As 到检查点目录；`restore` 关闭当前工程（不保存）再打开检查点。
  自动保留最新 20 份。
- **`ae_keyframe_ops`**：`clear`（清空全部关键帧）与 `remove`（按 index 或 time 删单个）。
- **`ae_shape_operator`**：`set`（改已有算子的 trim start/end/offset、copies、radius、amount，
  可选 `duration` 重打 trim 关键帧）与 `remove`。
- **`ae_template logo_reveal`**：圆标缩放 + 字标上浮 + 标语淡入，带 `hold` 标记。
- **表达式清理**：`ae_apply` 的 `expression` op 现在接受 `clear:true`（或空 `code`），
  真正移除表达式并关闭 `expressionEnabled`，而不是留一个空表达式。

### 真机暴露后补的防护

- **`ae_quit` 在"已保存且改过"的工程上会卡住并被强杀**（连续两次）。现在两处加固：
  ① quit 期间 `app.beginSuppressDialogs()`，AE 若没退出再 `endSuppressDialogs()`；
  ② 宿主侧**默认不再强杀**——超时只报告"仍在运行"，要杀得显式 `force:true`。
  **已复验**：建工程 → `ae_save` → 再改一层（脏）→ `ae_quit {"save":false}` 返回
  `quit:true, killed:false`，进程干净退出。
- **同名合成被静默复用**：AE 允许两个合成同名，而所有按名字解析的 op 会命中**先建的那个**。
  测试里重跑 `ae_template` 就把两层模板叠成了 8 层。`newComp` 现在直接报
  `composition already exists: <name>`（错误码 `ALREADY_EXISTS`），要么换名，要么先删。
- `ae_checkpoint` 的 `copyOnly` 分支原先要求 `path`，导致"工程已有文件"时保存失败；已调整校验顺序。

### 实测（真机，AE 2026）

- `ae_text_style` 改 size/color/tracking/fauxBold → `applied` 四项齐全，`state.size = 64`。
- `ae_keyframe_ops clear`：2 个关键帧 → 0；`remove index:1`：2 → 1。
- 表达式 `clear:true` → `cleared: true`。
- `ae_shape_operator set`（trim `to:40`）→ `applied:["to"]`；`remove` → 算子数减 1。
- `ae_template logo_reveal` → 建出 5 层（BG/Mark/Word/Tagline/…）并带标记。
- `ae_checkpoint save` → 文件落地；`list` 有记录；`restore` 打开后 `comps >= 1`。
- 离线套件 67 工具 + 新增守卫（`ae_text_style` 必须给至少一个样式字段、checkpoint save/restore 缺 name）。

## 0.25.0 — 2026-12-12

只补"有实际价值"的那几项（工具数不变，65）。

### 新增能力

- **`ae_path` 支持 `action:"get"` / `"set"`**：对**已有**形状图层读写矢量路径
  （`layer`、`group` 可选，`atTime` 可写成关键帧）。之前只能新建路径，改一条现成路径得手写 JSX。
  注意 `get` 返回的是图层空间坐标；`ae_path create` 会把图层位置归零，两者坐标系一致。
- **`ae_mask_path` 支持 `action:"get"`**：返回真实顶点/入切线/出切线/closed（之前只能看到数量）。
- **`ae_text_animator`**：新增 `offset` / `amount` / `units`，以及 **`action:"set-selector"`**
  —— 可以改已有动画器的范围选择器（animator 用名字或序号定位）。
- **`ae_project_ops` 新增 `fonts` / `replace-font` / `autofix`**：
  - `fonts`：扫描所有合成的文字图层，列出工程实际用到的字体与使用层数；
  - `replace-font`：工程级批量换字体（写之前用 `dshAssertFont` 校验目标字体已安装）；
  - `autofix`：调 `project.autoFixExpressions(find, replace)` 修属性名漂移。

### 修复

- **`ae_quit` 对"从未保存过的脏工程"会卡住**：原来的分支只在 `app.project.file` 存在时丢弃未保存改动，
  临时工程（file 为 null 但 modified 为 true）会弹出保存确认框，45 s 后被宿主强杀，
  下次启动就留一个崩溃修复框。现在只要 `app.project.modified` 就 `close(DO_NOT_SAVE_CHANGES)`。
  本机 0.25.0 收尾时正好踩中（进程被 kill）。**已复验**：重启 DSH → 冷启动 AE →
  建一个从未保存的脏工程 → `ae_quit {"save":false}` 返回 `quit:true, killed:false`，进程正常退出。

### 实测（真机，AE 2026）

- `ae_path`：create 3 点 → `get` 读到 3 点且 closed → `set` 成 4 点 → 再 `get` 得到 4 点。
- `ae_mask_path get`：椭圆蒙版读到 4 个顶点、closed=true。
- `ae_text_animator set-selector`：改 offset 与 endPct，返回 `changed:["percentEnd","offset"]`。
- `ae_project_ops`：`fonts` 报 `SimSun`（2 层）；`replace-font` 同名字体替换计数 2；`autofix` 返回 `applied:true`。
- 离线新增守卫：`ae_path get` 缺 layer、`set` 缺 points、`create` 点数不足、`replace-font` 缺 find/replace。

## 0.24.0 — 2026-12-12

工具面借鉴 [aemcp](https://github.com/Tuanzi010/aemcp) 的清单，API 用法全部按本机实测重写（58 → 65）。
**没有复制它的任何源码**：它是非商用授权，我们只借鉴「该有哪些工具」和 AE 的 API 行为。

### 新增

- **`ae_time`**：CTI 读写（`get` / `set`）、工作区（`workarea`，越界会拒绝）。
- **`ae_markers`**：`list` / `add` / `remove` / `nearest` / `snap`，comp 级与图层级（`layer:`）都支持；
  之前只有 `ae_beat_map` 会造标记，没有工具看和清。
- **`ae_layer_ops`**：复制图层、**12 类图层开关**（guide / shy / solo / locked / enabled / 3D /
  adjustment / motionBlur / frameBlending / collapse / preserveTransparency / quality / timeRemap）、
  分离与合并位置维度、排序、删除。
- **`ae_effect_ops`**：按层列出效果与每个参数、改参数、删、重命名、排序、**跨层复制（带参数值）**。
- **`ae_comp_ops`**：运动模糊（采样、自适应上限、快门角度/相位）、背景色、像素比。
- **`ae_mogrt`**：Essential Graphics 控制器 `controllers` / `add`；`export` 保留但标注实验性（见下）。
- **`ae_batch`**：一次串行多个工具，失败即停，结果逐步回报。
- `ae_project_ops` 扩展：`consolidate`、`remove-unused`、`settings`（位深/表达式引擎/线性混合/GPU 加速）。

### 实测踩到的坑（都写进代码了）

- `canAddToMotionGraphicsTemplate` / `addToMotionGraphicsTemplateAs` 是**属性对象**的方法，
  参数是 **comp**：`prop.canAddToMotionGraphicsTemplate(comp)`、`prop.addToMotionGraphicsTemplateAs(comp, name)`。
  在 layer 上调用会报「[object Property] 不是正确的类型」。
- **没有控制器就导出会弹 AE 模态框**（「您必须在导出动态图形模板前，添加至少一个属性控制器」），
  直接把桥卡死。`ae_mogrt` 现在先看 `motionGraphicsTemplateControllerCount`，为 0 时自己报错，绝不触发该框。
- `setMotionGraphicsControllerName` 在 26.5x89 上会弹「此 mogrt 控制器索引无效」，暂不暴露；改名请在面板做。
- 26.5x89 上即使有控制器，`comp.exportAsMotionGraphicsTemplate(file)` 仍返回 `false`（约 19 s 后），
  文件不生成 → MOGRT 最后一步走 `Window > Essential Graphics` 手动导出。
- 合成运动模糊的字段是 `motionBlurSamplesPerFrame` / `motionBlurAdaptiveSampleLimit`
  （`motionBlurSamples` 不存在，读出来是 null）。
- 位置分离维度用 `position.dimensionsSeparated = true/false`，没有 `separateDimensions()` 方法。

### 实测

- `test/live-extras.mjs` 在 AE 2026 上**全绿**：`LIVE EXTRAS OK: time, markers, layer switches, effects, comp switches, mogrt controllers, batch`。
- 离线套件新增守卫：batch 不能自调用、`switch` 缺 `switches`、`effect set` 缺 param、`mogrt export` 缺 path。
- 又两个只有真机才暴露的坑：
  - **Layer 没有 `moveTo(index)`**（只有 moveBefore/moveAfter/moveToBeginning/moveToEnd），
    按序号排序要按方向借用相邻层做参照；`Property.moveTo` 在效果队列里是可用的。
  - `layer.typeName` 在 26.5x89 上返回 null；图层类型改用 `dshLayerKind()`，并附带 `matchName`。
  - `comp.time` 与工作区都会吸附到帧网格（25 fps 下 1.5 s → 1.52 s），测试按一帧容差断言。

## 0.23.0 — 2026-12-12

拆层结果可定位、可命名；归档上第二块盘（工具数不变，58）。

### 新增

- **`ae_status.plugin.version`**：返回值里带上当前加载的插件版本。Host 侧代码在加载时固化，
  改了文件但没重启时版本不会变——有了这个字段就不用靠猜。
- **`objects`（类型 + 画板内包围盒）**：每个提升出来的对象返回 `{name, type, box:{x,y,width,height}}`。
  Illustrator 的 `geometricBounds` 是 y 向上、相对文档原点的，这里换算成**相对画板、y 向下**，
  与 AE 合成像素一一对应，所以“右上角那个灯笼”“画面里最大的那个组”可以按坐标直接定位，不用逐层试。
  同时返回 `artboard` 尺寸便于核对。
- **`names` 覆盖**：按自下而上顺序给对象命名，一次调用就能让副本带着语义图层名进 AE；
  长度与实际对象数不符时仍按位覆盖，并在 `warnings` 里说明。

### 归档

- `scripts/archive.ps1` 增 `-Mirror`（指向一个裸仓库，例如另一块盘上的 `dsh-ae-studio.git`）：维护一个
  **bare git 仓库**并 `push --all --tags`，比单纯拷贝 bundle 更适合长期做远端；
  原来的本机 bundle + zip 仍然保留。

### 实测

- `春节素材 (19).ai` depth 3：213 个对象，`outOfFrame=0`（全部包围盒落在 500×500 画板内）；
  坐标抽查与画面一致：`Object 43` = (351.7, 208) 86.3×197.8（右侧女孩），
  `Object 46` = (86.8, 333.1) 117.9×132.2（左下男孩），`Object 3` = (427.3, 140.7)（灯笼挂绳附近）。
- `names: ["背景层","主视觉"]` 在 depth 1 上生效并写入副本。

## 0.22.1 — 2026-12-12

`outline_text` 对深层文字无效的修复（工具数不变，58）。

### 修复

- **转曲与拆层深度解耦**：`outline_text: true` 之前只处理「已提升为对象」的 TextFrame，因此文字只要
  还藏在组里（depth 之外）就不会被转曲，而 `textOutlined: 0` 看起来像“文件里没有文字”。
  实测 `春节素材 (19).ai`（Montserrat-SemiBold 标题）：depth 3 时 0 个转曲、副本仍是活文字。
  现在先**全文深度遍历**所有 TextFrame 转曲，再按 depth 提升对象；同一素材返回 `textOutlined: 3`，
  副本 `ae_check_outlines` 为 `outlined-or-no-text`，原文件不变。
- 返回值补 `textFound`（全文文字对象数）与 `warnings`（未装文字却要求转曲、部分文字无法转曲、
  对象数超 `max_layers` 等），不再用 `textOutlined: 0` 暗示“没有文字”。

### 实测（真机，DSH 工具直连）

- `ae_split_layers` 冷启 Illustrator 10.4 s，`春节素材 (19).ai` depth 3 → **213 对象 / 213 层**，
  `textOutlined: 3`；副本无字体资源。
- 拆层前后逐像素一致性：`ArtOrig`（2 层）与 `ArtSplit`（213 层）同帧 diff **169 / 250000 像素
  = 0.068%**，均值差 0.073（转曲导致的字形边缘抗锯齿差异），画面目视一致。
- 单对象可控性：同一 70 px 位移，未拆层时改动 **73.4%** 画面（bbox 满帧），拆层后只改动
  **0.03%**（75 像素，bbox 7×81）。

## 0.22.0 — 2026-12-11

对象级拆层 + 技能文档修复（57 → 58 工具）。

### 新增

- **`ae_split_layers`**：把 `.ai` / `.eps` 里每个对象提升为独立顶层图层，保存副本供 AE 分层导入。
  经 COM 调用本机 Illustrator（`Illustrator.Application.DoJavaScript`），
  `depth` 控制打开组的层数（1–5），`"leaves"` 表示每个绘制路径一层；`outline_text:true` 顺手转曲；
  `max_layers`（默认 200）防止一口气建出几百层；`into_project:true` 可直接把副本导入当前工程。
  原文件永不写入（`output == path` 直接报错），工具本身不碰 AE，所以是 owner-free 的。
- **`scripts/archive.ps1`**：`git bundle` + zip 归档到 `<归档目录>`，防「升级后插件目录消失」重演（0.4.0 那次就是这么丢的）。

### 修复

- **`skills/ae-studio/SKILL.md` 的 op 表被换行破坏**：`newComp` / `solid` / `text` / `shape` /
  `import` / `effect` 六行断成 `ewComp`、`ame` 碎片，表格整段渲染错位。已重写并补全到
  **23 种 kind**（原来只写了 14 种，漏掉 `null` / `mask` / `precomp` / `textAnimator` /
  `trackMatte` / `camera` / `light` / `audio` / `delete` 及其必填项）。
- `README.md` 自测段两条命令粘连成一行；`ae_backup` 备份路径写成旧的 `AE/.state/backups/`（实际是 `%USERPROFILE%\.dsh-ae\backups`）；
  `PROVENANCE.md` 引用已不存在的 `ae-bootstrap.0.3.0.jsx.bak`。
- 技能里“当前版本尚未提供自动对象级拆层器”的限制说明改为实际流程（先拆层再导入）。

### 实测

- `cny-1.ai`：原始 2 个顶层图层、所有图形埋在一个多层嵌套组里；`depth:"leaves"` 拆出 **181 个对象 / 181 层**，
  耗时 927 ms（Illustrator 已启动）；`depth:1` 为 1 个对象。原文件字节不变，副本 `ae_check_outlines` 为
  `outlined-or-no-text`。
- Canary：Illustrator 30.8.1（AI 2026）的 COM 只接受 `DoJavaScript(script)` 单参形式，
  `(script, [], 1)` 会报 `Illegal argument - argument 2`——已按实测写法实现。

## 0.21.0 — 2026-12-11

防“模态框卡死”的两道保险（工具数不变，57）。

### 新增 / 修复

- **字体先校验再赋值**：`ae_apply text` 与 `ae_subtitles` 在写字体前查 `app.fonts`，
  未安装时直接返回 `font not installed: <name> — try one of: …`，不再触发 AE 的
  「解析字体」模态框（该框会停掉轮询器、让整座桥失效）。
- **桥自愈**：命令等待期间若心跳丢失但 AE 进程仍活着，超过 6 秒会**自动重注入 bootstrap**
  （20 秒节流），模态框消失后无需重启 AE；`ae_status` 仍会如实报告心跳时间。

### 实测

真机 57 工具全绿；`ae_apply` 传 `NoSuchFont-Regular` 时 op 失败且给出候选字体，
AE 不弹窗、后续命令继续可用。

## 0.20.2 — 2026-12-11

低风险一致性补丁（工具数不变，57）。

### 修复

- `ae_render` / `ae_render_batch` / `ae_export_formats` / `ae_backup` / `ae_undo`
  改为备份/渲染前向 AE 查询**实时工程路径**（与 `ae_apply` 一致），
  在 AE 里手动换工程后不会渲染或备份错文件。
- `ae_collect` 的 `manifest.json` 与返回值新增 **`collectedAs`**：
  记录每个素材的源路径 → `footage/` 内实际文件名（重名会加 `_` 前缀），
  换机重链时不用再猜。
- `ae_3d` 材质写入增加真机断言：`changed` 每项必须 `ok:true`（Accepts Lights / Casts Shadows / Diffuse）。

### 实测

真机 57 工具全绿；V13 交付包 `ae_collect` 复制 60 个素材、`missing:[]`、`collectedAs` 有映射。

## 0.20.1 — 2026-12-11

备份与工程状态的一致性（工具数不变，57）。

### 修复

- **备份前读实时工程状态**：`ae_apply` 不再信任 `session.json` 里的缓存路径，
  每次备份前向 AE 查一次 `status`，用户在 AE 里手动换工程后不会备份错文件。
- **脏工程备份有标记**：AE 2026 的 ExtendScript 里 `app.project.modified` 是 `undefined`，
  改由桥自己跟踪“上次保存后是否有写操作”。未保存状态下备份会带 `-dirty` 后缀，
  返回 `dirty: true` 并提示“未保存改动不在备份里，需先 ae_save 才是精确快照”。
- `status` 的 `project.modified` 现在反映桥跟踪的真实脏状态。

### 实测

真机 57 工具全绿：连续两次 `ae_apply`，第二次的 `backup.dirty` 为 `true`（首次编辑后未保存）。

## 0.20.0 — 2026-12-11

P3：渲染队列、素材维护、项目面板（54 → 57 工具）。

### 新增

- **`ae_render_queue`**：列出队列项（合成/状态/输出路径/输出模块模板），
  添加合成、设置输出文件与模板、删除队列项。真正的渲染仍交给 `ae_render`。
- **`ae_footage_ops`**：列出缺文件素材（自动排除纯色层）、替换素材源、从磁盘重载、
  设置解释（fps / 像素比 / alpha）、挂载或清除代理。
- **`ae_project_ops`**：项目面板列表、激活（打开）素材/合成、重命名、删除、复制合成。

### 实测

真机 57 工具全绿：合成复制/重命名/激活/删除；队列添加 + 设置输出路径 + 列表 + 删除；
缺素材列表 0（纯色层不再误报）；PNG 素材替换成功。

## 0.19.0 — 2026-12-11

评审第 1 批：可靠性（工具数不变，54）。

### 修复

- **Undo 粒度**：`ae_apply` 现在把整批 op 包进一个 undo 组（`dsh: apply (N ops)`），
  一次 Ctrl+Z 撤回整批，而不是只撤最后一条。
- **`ae_dry_run` 与 `ae_apply` 共用路径解析**：相对路径（`AE/xxx.wav`）在预检里不再误报，
  越界路径也会在预检阶段被拦。
- **dry_run 支持同批链式 op**：同一批里的 `newComp` / 新建图层会被记入虚拟集合，
  后续 `text` / `set` 引用它不再报 composition not found；同时校验 effect matchName 是否真的存在。
- **长命令不再被心跳误杀**：只要 AE 进程还活着，`contact` / `preflight` / 大批量 `apply` / `import`
  等超过 3 秒的任务会等到自己的 timeout，而不是报 “stopped answering”。
- **`audio` 失败不再留脏层**：非音频文件被加进合成后会先移除，再报错。
- **`ae_duck` 用相对电平**：先读当前基准（如 -12 dB），闪避到 base+db（-18 dB），
  结束后回到 base，而不是硬设 0 dB 造成爆音。
- **`\u2028`/`\u2029` 转义**：写命令前把这两个行分隔符转成 JSON 转义，文案里含它们不再让命令静默消失；
  解析失败时桥会回写一条 `ok:false` 结果，Host 立即报错而不是干等 120 秒。
- **忙等改 `$.sleep`**：导入 PNG 时的空转自旋改为 `$.sleep(50)`（无 `$` 时回退）。
- **只读工具不再抢 owner**：`inspect` / `fonts` / `effects` / `verify` / `check_text` /
  `comp_check` / `expression_check` 可在其他会话持有桥时直接读取。
- **`ae_export_formats` 文件名清洗**：合成名里的 `/`、`:` 等不再产生意外子目录。

### 实测

- dry_run 同批 `newComp + text`：0 失败；伪造 effect matchName：1 失败。
- 含 U+2028 的文字：`ae_apply` 成功。
- 用 `.ai` 当音频：op 失败且合成图层数不变（无脏层）。
- `ae_duck`：音乐基准 -12 dB，人声段实测 -18 dB，结束后回到 -12 dB。

## 0.18.0 — 2026-12-11

P2：3D、文字动画器、路径与形状算子（50 → 54 工具）。

### 新增

- **`ae_3d`**：摄像机（位置/兴趣点/变焦/景深/对焦距/光圈/模糊级别）、
  灯光（类型/强度/颜色/锥角/锥羽）、图层材质（接受灯光/投影/环境/漫射/高光/金属/反射）、
  合成渲染器切换与 3D 图层列表。
- **`ae_text_animator`**：文本动画器 + 范围选择器；支持位置/缩放/透明度/旋转/字距/填充色，
  并可按 duration 把范围 0→100 打成逐字入场关键帧。
- **`ae_path`**：用贝塞尔点创建形状层，可选填充与描边（线宽/颜色/端点/连接/虚线）——
  有描边时 `ae_trim_paths` 才是真正的写线效果。
- **`ae_shape_operator`**：Trim / Repeater / Round Corners / Pucker，trim 可带 0→100 关键帧。

### 修复

- `ae_apply` 的 `shape` op 现在支持 `fill:false` 与描边参数
  （`stroke`、`strokeWidth`、`strokeColor`、`dash`、`gap`、`lineCap`、`lineJoin`、`opacity`）。

### 实测

真机 54 工具全绿：摄像机+聚光灯+材质设置、文本动画器加/列/删、
三角形描边路径 + Trim（2 个关键帧）、算子列表。

## 0.17.0 — 2026-12-11

补上 aemcp 评审指出的四类低层能力（46 → 50 工具）。

### 新增

- **`ae_mask_path`**：蒙版增删/列表，矩形 / 椭圆 / 自定义点路径，
  羽化、不透明度、扩展（`ADBE Mask Offset`）、反转、模式；`keyframe` 动作可在指定时间给路径打帧。
- **`ae_keyframe_ops`**：关键帧列表 / 复制（可按目标维度收敛值）/ 整体偏移 /
  时间缩放（绕锚点）/ 反转 / 空间切线（auto、linear）。
- **`ae_expression_check`**：扫描单合成或全工程的表达式错误，返回合成/图层/属性/错误文本。
- **`ae_comp_check`**：合成体检——离线素材图层、零长图层、表达式错误。

### 修复 / 清理

- 蒙版模式与反转改用 `mask.maskMode` / `mask.inverted`（AE 2026 的 mask 组里
  没有 `ADBE Mask Mode`/`ADBE Mask Invert` 属性）。
- 文档数字统一：README/DETAIL/INSTALL/工作区说明全部改为 0.17.0 / 50 工具，
  清掉 README 里的 `0.5.0`、`27 个工具`、`31 工具` 和 `` `n `` 残留。

### 实测

真机 50 工具全绿：椭圆蒙版加/列/打帧/删、两条位置关键帧做偏移/缩放/反转/切线/跨层复制、
坏表达式被 `ae_expression_check` 抓到、`ae_comp_check` 报 12 层 / 0 离线 / 0 零长。

## 0.16.0 — 2026-12-07

补上做片时暴露的三个工具层缺口（44 → 46）。

### 新增

- **`ae_explode`**：把分层源合成（AI/PSD 导入为 comp）的每一层拆进目标合成，
  用 `sourceRectAtTime` + 锚点/缩放换算做**锚点补偿**，解决“拆层后错位”；
  `clear:true` 可先清空目标。拆出来的层叫 `EX_<原层名>`，可逐层加关键帧。
- **`ae_beat_map`**：读 WAV 估算 **BPM 与节拍网格**（过滤 0.3–2.5s 的节奏间隔，
  避开鼓点细分），并在指定合成上逐拍打标记；`bpm` 可强制覆盖。

### 修复

- `ae_apply` 的 `path` 字段现在会**解析工作区相对路径**（audio / footage / import 都能用
  `AE/xxx.wav` 这种写法，不必再传绝对路径）。

### 实测

真机 46 工具全绿：相对路径放音频成功；`cny-1` 拆出 2 层；`cny_music_24s.wav`
识别 **75 BPM / 25 拍**并落下 25 个标记。

## 0.15.2 — 2026-12-06

### 新增：专业创作工作流（技能层）

- 强制先做创意简报、素材审计和镜头表，再开始 AE 工程搭建。
- 增加 AI/PSD 素材角色表、对象拆分粒度检查与 Illustrator 顶层图层限制说明。
- 增加动画多样性规则：禁止全片机械套用整体缩放，按元素语义设计动作。
- 增加预览、联系表、帧差、二次修改的审片闭环与交付验收标准。
- 保留原有 44 个工具与桥接实现，不改动 AE 执行代码。

### 已知边界

- 本版本改进 DSH 的创作流程与工具调用纪律；尚未增加 Illustrator 内部组/路径自动拆层器。
- `.ai` 以 `as: "comp"` 导入只能保证顶层 Illustrator 图层成为 AE 图层；对象级拆分仍需 Illustrator 侧处理或人工整理。

# Changelog

## 0.15.1 — 2026-12-06

做春节 MG 片时暴露的 4 个问题，全部修掉。

### 修复

- **`footage` op 忽略 `name`**：加进合成的图层名仍是文件名，后续按名字设属性会 “layer not found”。
  现在按 `name` 重命名。
- **`ae_parallax` 覆盖原有缩放**：原实现把 Scale 写成 `100+zoom`，把已经设好的 64% / 287% 素材
  覆盖成 100%，画面被裁或被缩小。现在以**当前 Scale 为基准**乘 zoom 系数。
- **`ae_grade` 的 warm / punch 重复加滤镜**：`Brightness & Contrast` 被加了两份（对比度翻倍）。
  现在只加一次。
- **`ae_fonts` 在 AE 2026 上全是 `undefined`**：`app.fonts.allFonts` 元素的 `postScriptName` 等属性
  取不到，但 `String(font)` 是字体名。现在退回用字符串名做显示与过滤（实测能查到
  `MicrosoftYaHei-Bold`）。

### 实测

- 用春节素材做了一条 15 秒 1920×1080 / 25fps 的片子：横版 23.5 MB、竖版 17.0 MB 均渲染成功，
  字体清单含 `MicrosoftYaHei-Bold`。

## 0.15.0 — 2026-12-06

### 新增工具（40 → 44）

- **`ae_text_box`**：给文字层加自适应底框——尺寸与位置都用 `sourceRectAtTime` 表达式驱动，
  改文案后底框自动跟随。
- **`ae_trim_paths`**：给形状层第一个矢量组加 Trim Paths，End 从 `from` 动画到 `to`，
  做描边/写线揭示。
- **`ae_speed_ramp`**：把速度曲线（`{t, speed}`）积分成时间重映射关键帧。只对
  **footage / 预合成**层有效——实测文字层与形状层的 `canSetTimeRemapEnabled` 为 false，
  工具会直接报错而不是静默失败。
- **`ae_organize`**：项目面板归类（合成 / 素材 / 音频三个 bin），可顺带删空合成。

### 实测

真机 44 工具全绿：底框层生成并被 `ae_inspect` 找到；Trim Paths 产生关键帧；
速度斜坡 3 个点 → 4 个关键帧、3 秒源时长；项目整理移动 27 个条目。

### 仍未做（附理由）

- **形状 morph（两个任意路径间变形）**：需要路径点重采样与插值，属于另一个量级；
  现有 `ae_transition` 的 zoom/wipe 已覆盖大部分转场需求。
- **多实例 / 任务队列**：与“一个 AE、一座共享桥、单一 owner”的设计冲突，刻意不做。
- **Essential Graphics / .mogrt**：ExtendScript 无接口（已验证）。

## 0.14.0 — 2026-12-06

参考社区 AE 自动化实现（after-effects-mcp 的 `list_effects` / `apply_expression_template`、
`layer.applyPreset(.ffx)` 的通用做法），补了 3 个高频能力（37 → 40）。

### 新增

- **`ae_effects`**：列出本机真实安装的滤镜（displayName / matchName / category），可过滤。
  以后设 `effect` op 的 matchName 不用猜（例如 `ADBE Glo2` 与显示名「发光」）。
- **`ae_apply_preset`**：把 `.ffx` 动画预设应用到一层或多层（`layer.applyPreset`）。
  工作区围栏内先放好预设文件即可。
- **`ae_expression_preset`**：7 个常用表达式预设——wiggle / loop / pulse / flicker / spin /
  bounce / fade，参数走 `params`，避免每次手写 ES3 表达式。

### 实测

- 真机 40 工具全绿：`ae_effects "glow"` 找到 Glow；`wiggle(2, 8)` 挂到 Title 旋转；
  AE 自带「淡入」预设成功应用到 Sub_1 / Sub_2 两层。

### 社区有、我们还没做（候选）

文字自动描边/自适应底框（sourceRectAtTime）、Trim Paths 写线、项目整理/批量重命名、
多实例管理、任务队列读取。

## 0.13.0 — 2026-12-06

### 新增工具（34 → 37）

- **`ae_grade`**：6 个调色预设（warm / cool / cinematic / vintage / mono / punch），
  用调整层叠 Tint / Brightness & Contrast / Vibrance / Black & White，`strength` 整体缩放。
- **`ae_duck`**：音乐自动闪避——取 voice 层的 in/out 区间（重叠合并），把音乐 Audio Levels
  在区间内降 `db`，带 attack/release 坡度。
- **`ae_sfx`**：按时间把 WAV 落到时间轴（可带增益、可命名），配合 `ae_audio_markers` 用节拍点。

### 实测

- 真机 37 工具全绿；`ae_grade` 前后抽帧 diff 改动 > 0（证明真的改了画面）；
  两条音效 `placed=2`；`ae_duck` 生成 Audio Levels 关键帧。
- 效果名与参数索引是在 AE 2026 zh_CN 上现场探到的（`ADBE Tint` 1/2/3、
  `ADBE Brightness & Contrast` 1/2、`ADBE Vibrance` 1、`ADBE Black&White`）。

### 说明

- 调色是**用原生滤镜近似**，不是 Lumetri / LUT（ExtendScript 没有 Lumetri 程序化接口）；
  想要精确 LUT 需要手放 `.cube`。

## 0.12.0 — 2026-12-06

### 新增工具（32 → 34）

- **`ae_transition`**：`push`（双层位移）、`wipe`（Linear Wipe + Transition Completion 关键帧）、
  `zoom`（入场 60%→100%）、`flash`（白色闪光层），全部带缓动。
- **`ae_parallax`**：按 `depth/maxDepth` 给每层不同的位移和缩放，平面素材也能做出推进的层次感。

### 实测

- 真机 34 工具全绿：三种转场 + 两层视差（`factor` 0.33 / 1.0）都在 `LiveTest` 上跑通。

### 说明

- 音效/音乐闪避、调色预设没有做（这轮只按你点的“转场 + 视差”）。

## 0.11.1 — 2026-12-06

### 修复

- `ae_backup` 描述里的路径被 JS 字符串吃掉了反斜杠（显示成 `%USERPROFILE%.dsh-ae\backups`）；
  改成引用 `ae_status.backups.folder`，不再硬编码路径。

## 0.11.0 — 2026-12-06

### 新增

- **结构化事件日志**：每次工具调用往 `<stateRoot>/logs/events.jsonl` 追加一行
  `{ts, tool, session, ok, ms, code?, message?}`，排障不用再翻自由文本的桥日志。
- **错误码**：异常按类型归类（`NOT_OWNER` / `PATH_OUTSIDE_WORKSPACE` / `NOT_FOUND` /
  `MODAL_BLOCKED` / `TIMEOUT` / `BRIDGE_DOWN` / `BAD_INPUT` / `UNSUPPORTED` /
  `ALREADY_EXISTS` / `TOOL_ERROR`），消息前缀带 `[CODE]`，模型和脚本都能直接判断。
- **`ae_logs`**（第 32 个工具）：读最近事件，可按 `tool` / `failures_only` 过滤。
- `pnpm pack` 产出可发布的 `发布/dsh-ae-studio-0.11.0.tgz`；发布步骤写进 `INSTALL.md`。

### 结论（不是遗漏）

- **Essential Graphics 做不了**：实测 AE 2026 的 ExtendScript 里
  `app.project.addToEssentialGraphics`、`comp.essentialGraphics` 全是 `undefined`，
  `.mogrt` 需要 UXP/AEGP，超出 ES3 插件范围。已在 README/INSTALL 标注。

## 0.10.1 — 2026-12-06

### 文档

- 工具描述里的备份路径统一改成“共享备份目录”（0.9 起已不在 `AE/.state`），避免模型按旧路径找文件。

## 0.10.0 — 2026-12-06

### 新增工具（27 → 31）

- **`ae_template`**：内置 `title` / `lower_third` / `end_card` 三套模板，一次调用建出背景、文字、
  强调条和带缓动的入场关键帧。
- **`ae_check_text`**：文字可读性体检——字号占画高比例 + 填充色与背景色的 WCAG 对比度，
  低于 3:1 或字号 < 2% 画高时告警（对面“看不清”的问题）。
- **`ae_export_formats`**：一条命令派生多种画幅并逐条用 aerender 出片（9:16 / 1:1 …）。
- **`ae_audio_markers`**：读 WAV、在宿主侧做瞬态峰值检测，然后把节拍点打成时间轴 Marker。

### 新增能力

- `ae_apply` 的关键帧支持 **`ease`**：`in` / `out` / `both` / `0–100` 数值，内部转成
  `KeyframeEase` + 贝塞尔插值。
- 桥启动时**清扫** `inbox/` `outbox/` `contact/` 的过期文件（inbox 1h、outbox 15min、contact 1h），
  60 秒节流。
- `ae_status` 的工程数据里带 **capabilities**（`importAsType` / `keyframeEase` /
  `essentialGraphics`），换 AE 版本时能先看能力再决定用哪条路。

### 修复

- `ae_rescue` 在结果文件“刚创建、还没写完”时会误报 “rescue did not save the project”；
  现在等 `saved=` 行出现再判断。

### 测试

- 真机套件扩到 **31 工具**，并补上此前缺失的用例：
  `ae_undo` 只回退当前工程、12 秒长脚本顶住心跳中断、`ae_rescue` 真机保存、
  模板 + 缓动、文字体检、音频打点、多画幅导出。
- 离线套件新增：邮箱清扫、WAV 峰值检测、PNG 往返/diff、转曲启发式、备份轮转、所有权文件。

## 0.9.0 — 2026-12-06

### 变更（一个 AE，一座桥）

- **桥改为用户级全局单例**：`stateDir` 默认空 → `%USERPROFILE%\.dsh-ae\{bridge,backups}`。
  所有 workspace、所有会话共用一套信箱，不会再出现“两个 poller 注进同一个 AE”。
  `stateDir` 仍可填绝对路径钉死，或填相对路径回到旧的按 workspace 布局。
- **会话所有权**：每次工具调用都会带上调用方 DSH session id；桥被某个会话占用时，其它会话
  的写操作会被拒绝并提示。`ae_launch { "takeover": true }` 可显式接管；
  超过 10 分钟没有命令的 owner 视为过期，自动让位。
- **备份目录共享**：`ae_undo` 现在只挑**当前工程**的备份（按文件名后缀匹配），
  不会再误开另一个项目的 `.aep`。
- `ae_status` 增加 `stateRoot`、`owner`（是否是你、多久前）和 `backups`（数量/体积）。
- 迁移：旧 `AE\.state\backups\` 的 20 份备份已复制到 `%USERPROFILE%\.dsh-ae\backups\`，
  旧的按 workspace 状态目录已删除。

### 实测

- 真机 27 工具全绿；`bridgeDir` = `%USERPROFILE%\.dsh-ae\bridge`。
- 所有权：外部 session 调用 `ae_apply` 被拒；`ae_launch takeover` 成功接管且**复用**运行中的 AE；
  原会话随后被拒，再次 takeover 取回。

## 0.8.1 — 2026-12-06

### 修复

- `folder` 模式整体不可用：`resolveWorkspacePath({ mustExist: true })` 会断言目标必须是**普通文件**，
  目录直接被拒绝（`folder must be a regular file`）。受影响的是 `ae_import`、`ae_probe_media`、
  `ae_check_outlines` 的目录模式。改成先解析路径、再自己断言是目录。
  实测：`ae_import {folder: "AE/test-material", as: "comp"}` → 导入 1 个、2 层。

## 0.8.0 — 2026-12-06

把上一轮列出的四个“待优化”全部做完（工具面 24 → 27）。

### 新增

- **`ae_probe_media`**：素材体检。把文件以 footage 临时导入 AE 读取真实 `width/height/duration/fps`，
  读完立即删除，不污染工程；按目标画幅算 `fitScalePercent`，并标记“放大超过 120% 会糊”“竖构图”
  “静帧”。目录模式一次体检整个素材夹。
- **`ae_check_outlines`**：`.ai / .eps / .pdf` 的“文字是否转曲”启发式检查。解析 PDF 结构，
  解压 Flate 内容流，找 `/BaseFont` 与 `BT / Tj / TJ / Tf`；不需要打开 AE。
  结论分 `live-text-likely` / `font-resource-only` / `outlined-or-no-text`，并列出字体名。
- **`ae_diff_frames`**：两帧 PNG 像素级对比（纯 JS，自带 PNG 编解码，无外部依赖）。
  输出改动像素数/百分比、平均与最大通道差、改动包围盒，并写一张红色高亮图。

### 修复

- 快速“退出→立刻启动”时，`-r` 会被转发给正在关闭的旧实例：新实例报 ready 后随旧实例一起退出。
  `launchBridge` 现在会先等最多 10 秒，让正在退出的实例彻底消失（或等桥自己回来），再冷启动/注入。

### 实测

真机 27 个工具全绿：

| 新增能力 | 实测结果 |
|---|---|
| `ae_probe_media` | `.ai` 素材 750×500，按 1920×1080 目标算出 fit 216%（并提示“放大超过 120% 会糊”） |
| `ae_check_outlines` | 该 `.ai` 判定 `outlined-or-no-text`（无活文字） |
| `ae_diff_frames` | 同一帧两次渲染 = 0 改动；换字幕时机 = 改动像素 > 0，高亮正落在字幕区 |

## 0.7.0 — 2026-12-06

针对一次春节 MG 动画实作暴露的问题做的完善。

### 新增

- **`ae_import`**：导入素材。分层 `.ai` / `.psd` / `.eps` 可用 `as: "comp"` 作为**合成**导入，
  每个源图层变成可动画的 AE 图层；也支持整个文件夹批量导入、`sequence`、`force_alphabetical`、
  放进指定 bin。默认仍是 `footage`（扁平素材）。
- **`ae_fonts`**：列出/过滤已安装字体（`postScriptName` / family / style），设文字前先查，
  避免字体静默回退。
- **`ae_run_jsx` 支持 `file`**：执行工作区里的 `.jsx`（`$.evalFile`），脚本用 `$dshResult` 发布结果。
  长脚本不必再塞进一行 JSON。

### 修复

- `ae_contact_sheet` 内部导入刚写的单帧 PNG 偶发 `cannot import … (file not flushed)`：
  等待窗口 2 s → 10 s；默认输出名从“秒”改成“毫秒”，同一秒内连续两次调用不再撞名。
- `ae_preview` 返回 `bytes: null`：预览同样在 PNG 落盘前就返回，现在等文件真正出现再收尾。
- 长脚本（两百多行）会让 `eval` 心跳中断，3 秒后被误报 `AE stopped answering`；
  现在 `eval` 只要 AE 进程还活着就继续等结果，直到超时。

### 实测

- 春节素材 `.ai`：默认导入 = 扁平素材；`as: "comp"` = 合成，`OBJECTS` / `BACKGROUND` 两层。
- 真机套件 24 个工具全绿；连续两次默认路径联系表都落盘且路径不同。

## 0.6.1 — 2026-12-06

### 新增

- **备份轮转**：`backupKeep`（默认 30）。每次 `ae_apply` / `ae_backup` 写备份、以及 `ae_rescue`
  落盘之后，自动删掉最旧的备份，按文件名里的 `YYYYMMDD-HHmmss` 排序（mtime 会被复制保留，不可靠）。
  `0` 或负数保留全部。

### 实测

- 离线单测：5 份备份 + `keep=3` → 删 2 份、留下最新 3 份；`keep=0` 不删。
- 真实目录：`AE\.state\backups\` 现有 16 份 + `keep=30` → 删除 0 份（不误伤）。

### 修复

- 首次安装报 `Schema.integer is not a function`：真实的 `@deepseek-ai/schemastery` 没有 `integer()`，
  只有 `number()`。改用 `Schema.number().default(30)` 并在 `pruneBackups()` 里取整；
  同时把测试桩里的 `integer()` 删掉——正是它让离线测试漏过了这个错误。

## 0.6.0 — 2026-12-06

### 变更（运行时目录换位置）

- 桥与备份从工作区根目录（`.ae-bridge` / `.ae-backups`）移进 **`<workspace>/AE/.state/`**：
  `bridge/` 放信箱与 bootstrap，`backups/` 放 `ae_undo` 的恢复源。
- 新增配置 `stateDir`（默认 `AE/.state`）；设为空串则回到旧的扁平布局。`cordis.patch.yml` 已写入默认值。
- 删除工作区根目录的 `.ae-studio.json`：这份 12-05 遗留配置**从未被代码读取**，状态目录现在只由
  `stateDir` 决定，避免“改了没生效”的误解。

### 修复

- `test/offline.mjs` 的临时目录改用系统 temp，不再在工作区留下空的 `work/`（每跑一次测试就冒出来一个）。

## 0.5.0 — 2026-12-06

### 新增工具（补齐 AE 侧已有、Host 侧没接的 op）

- `ae_dry_run`（op `dryrun`）：只校验 comp / layer / property / 字体 / 文件，不改工程。
- `ae_preflight`（op `preflight`）：缺失字体、缺失素材、表达式错误、是否已存盘。
- `ae_verify`（op `verify`）：读回属性并与 `expect` 比对，返回 `matched`。
- `ae_subtitles`（op `subtitles`）：按 cues 批量铺字幕层。
- `ae_reformat`（op `reformat`）：派生竖版/方版（fit / crop + 可选底色）。
- `ae_contact_sheet`（op `contact`）：多时间点拼一张联系表 PNG。
- `ae_templates`（op `templates`）：探测本机真实可用的输出模块模板。
- `ae_render_batch`：Host 侧循环 aerender，逐条报退出码/耗时/字节。

工具面 14 → 22。

### 修复

- `ae_quit` 只等 16.5 s 就强杀 AE，留下崩溃标记，下次启动停在「崩溃修复选项」框且脚本被挡住。
  现在最多等 45 s，并在强杀时提示“下次启动点继续”。
- `ae_contact_sheet` 偶尔返回一个不存在的 PNG：`saveFrameToPng` 在落盘前就返回，紧接着的
  `finally` 删掉临时合成把写盘取消了。现在 AE 侧等文件真正出现（最多 10 s）再清理，
  Host 侧再兜底轮询 3 s，拿不到就报错而不是返回 `bytes: null`。
- `ae_templates` 在中文版 AE 上把所有模板都报成 missing：原来按英文名逐个 `applyTemplate()` 探测。
  现在直接读 `om.outputModule(1).templates`（本地化名单），实测返回 18 个可用模板；
  只有读不到时才退回探测。

### 交付物

- `locale/en.json` / `locale/zh.json`：插件在 Plugins 面板的标题、描述与详情页指向。
- `icon.svg`：36×36 原创图标（金色播放三角 + 时间轴底线）。
- `docs/DETAIL.md`：功能、安装、用法、已知限制。
- `scripts/backup-profile.ps1`：升级前备份 profile 的 `package.json` / `cordis.patch.yml` /
  `pnpm-lock.yaml`，保留最近 20 份（默认写到 `<归档目录>\profile-<时间>/`）。
- `test/live-tools.mjs` 扩到覆盖全部 22 个工具（含联系人像、竖版、批量渲染）。

### 实测

真机 22 工具全绿：预检、自证、联系表 4 格、竖版 1080×1920、批量渲染 2 条、保存 352 KB。

## 0.4.2 — 2026-12-06

### 修复

- `ae_undo` 的“最近备份”判断错了：备份是按 `.aep` 复制出来的，NTFS 会保留原文件的
  修改时间，所以同一天所有备份 mtime 相同，排序退化成按文件名升序，`steps=1` 反而回退到最旧那份。
  现在改为解析文件名里的 `YYYYMMDD-HHmmss` 前缀排序（`backupStamp()`），mtime 只作兜底。

## 0.4.1 — 2026-12-06

### 修复（回收时丢掉的引用与逻辑，真机套件抓出来的）

- `ae_render` / `ae_backup` / `ae_apply` 备份 / `ae_run_jsx` 备份调用了未定义的 `currentProjectPath()`；
  统一改用既有的 `resolveProjectFile()`，并补回 `updateSession` 的 import（两处都是重放时漏掉的那次 edit）。
- `resolveProjectFile()` 读错 bridge `status` 的嵌套层级（应为 `data.project.project.file`），
  表现为“明明打开了工程却说没有已保存的 .aep”。
- `ae_open` 成功后把工程路径写回 session 缓存；原来不写，紧接着的 `ae_render` 找不到工程。
- `ae_collect` 把纯色层（`kind: "solid"`，没有源文件）当成缺失素材写进 manifest；现在跳过。

### 新增

- `test/live-tools.mjs`：工具级真机套件 `status → open → inspect → preview → render → backup → collect`。
  首次跑通：渲染 25 帧 6.6 s、345 KB；备份 149 KB；收集 1 个素材。

## 0.4.0-recovered — 2026-12-06

### 回收（不是新功能版本）

升级 DSH 2.0.24 后插件目录与 profile 引用一起丢失。本版从两份残存证据重建：

- **Host 侧**（`index.js` / `lib/ae-bridge.js`）：由一次早期 DSH 开发会话的 `write` + 84 次 `edit`
  调用按序重放得到；`node --check`、`test/offline.mjs`、`test/preflight.mjs` 均通过。
- **AE 侧**（`lib/ae-bootstrap.jsx`）：直接取自当时运行的 `<工作区>\AE\.state\bridge\bootstrap.jsx`，
  即 2026-12-05 21:27 实际运行的最终版（71 个函数 / 18 个 op），只把 4 个注入常量还原成模板占位符。

### 已补

- `test/offline.mjs`：不需要 AE 的离线套件（工具面 14 个、bootstrap 占位符与 op 是否齐全、
  无 AE 时 `ae_status` 不抛错、workspace 围栏生效）。
- `test/stubs/`：离线测试用的 `@deepseek-ai/*` 解析桩（只在测试进程里生效，插件目录保持干净）。

### 已知缺口（见 PROVENANCE.md）

- 0.3.0 之后新增的 Host 工具未重放出来：`ae_render_batch`（`writes.jsonl` 有调用证据）。
- 运行时 bootstrap 已支持、Host 侧尚未重新暴露：`dryrun` / `subtitles` / `reformat` /
  `preflight` / `verify` / `contact` / `templates`。
- 原始工程里 `package.json` 版本停在 `0.1.0`、`CHANGELOG` 写到 `0.3.0`；本版统一为 `0.4.0-recovered`。

## 0.3.0 — 2026-12-05

### 新增

- **`ae_undo`**：撤销/重做（走应用菜单命令，兼容中英文菜单名）。`ae_apply` 每次调用是一个 undo 组，
  所以一次 `ae_undo` 正好回退一次 apply。
- **`ae_collect`**：交付打包。把当前 `.aep`、所有链接素材、字体清单和 `manifest.json` 收进一个文件夹；
  缺失素材单独列出。素材平铺到 `footage/`，换机器按文件名重链即可。
- **`ae_render` 扩展**：`frame_start` / `frame_end`（`-s` / `-e`）、`om_template`（`-OMtemplate`）、
  `rs_template`（`-RStemplate`）。
- 桥新增 `assets`（素材/字体清单）与 `undo` 两个 op。

### 修复（延续 0.2.x）

- `ae_launch` 误用 `session.json` 里的旧 pid 判断存活，导致「AE 已退出」误报；现在以本次启动的 pid 为准，且先落盘再等待。

## 0.2.0 — 2026-12-05

### 新增

- **`ae_rescue`**：卡死救援。模态对话框挡住轮询时，用一次性 `-r` 注入执行「保存工程（可选退出 AE）」，
  结果写回文件。实测：poller 失效状态下仍能保存成功。
- **模态感知**：命令报「模式对话框正在等待回应」后，60 秒内不再自动重注入
  （往阻塞的 AE 里注入只会再叠一个错误框），并给出明确处置提示。
- 版本号与文档补齐。

### 修复

- `ae_run_jsx` 返回普通对象时被序列化成 `[object Object]`：`dshSafeValue` 现在枚举可枚举字段。
- `ae_inspect` 的 Marker 属性值不再输出 `[object Object]`。
- `ae_inspect` 属性树过噪：默认跳过 Layer Styles / Material / Audio / 3D 几何组，节点上限 250，`include_styles=true` 可展开。
- 文字排版默认左对齐导致整体偏右：`text` op 支持 `justification: "center" | "right" | "left" | "full"`。
- `aerender` 输出中文乱码：按 UTF-8 失败后回落 GBK 解码；stdout 取尾部而非头部。

## 0.1.0 — 2026-12-05

首个可用版本。11 个工具 + 文件信箱桥，全部在本机 AE 26.5x89 (zh_CN) 实测。

### 工具

`ae_status` `ae_launch` `ae_inspect` `ae_apply` `ae_run_jsx` `ae_save` `ae_open`
`ae_preview` `ae_render` `ae_backup` `ae_quit`

`ae_render` 支持 `reuse: true`（`aerender -reuse`）：复用已开的 AE，少起一个实例、
少一次授权校验，代价是渲染期间 AE 与桥都被占住，且 AE 里打开的工程会被换成被渲染的那个。
默认 `false`。

### 实测结论

- 冷启动 `AfterFX.exe -r bootstrap.jsx` 不会自动退出（脚本需设 `app.exitAfterLaunchAndEval = false`）；
  早期观察到的「跑完就退」是脚本抛错导致的，不是 `-r` 的语义。
- 对已运行的 AE，用 `afterfx -noui -r script.jsx` 注入；不加 `-noui` 时转发进程会弹
  「无法执行脚本。未安装脚本增效工具。」
- `app.scheduleTask` 轮询可用，AE UI 不冻结；脚本异常会弹模态框并挡住整个脚本引擎。
- 强杀 AE 会留下崩溃标记，下次启动进崩溃修复/安全模式，脚本引擎不加载。
- ExtendScript 是 ES3：没有 `JSON`；`app.fonts.getFonts` 不存在，字体在 `app.fonts.allFonts`。
- `aerender` 默认输出模块在 zh_CN 上是 H.264。

### 桥

- 文件信箱（`inbox/cmd-*.json` → `outbox/res-*.json`），一次一条命令，原子写（写 `.tmp` 再 rename）。
- 心跳每 ~1.5s 落盘；`generation.txt` 让旧 poller 在新注入后自动失效，避免双 poller 抢命令。
- `session.txt` 使注入的 poller 能接管后续 DSH 会话（UUID 校验，预检值不会覆盖）。
- 工具层自愈：心跳失效但进程还在时，自动重新注入一次再发命令。

### 已知限制

- 同步 ExtendScript 无法从外部硬中断：超时只代表「结果没等到」，AE 可能仍在执行。
- 任何模态框（授权、崩溃修复、保存确认）都会让桥停摆，需人工处理或 `ae_rescue`。
- 若 AE 内部已经卡着**隐藏的「正在执行脚本」对话框**，连一次性注入也会被阻塞——这种状态只能人工关闭 AE；
  `ae_rescue` 会在 45 秒后明确报告该情况，不会无声挂起。
- `.aep` 是 AE 26.x 格式，旧版 AE 打不开。
- 素材是链接而非嵌入，交付换机器需一并复制素材。
