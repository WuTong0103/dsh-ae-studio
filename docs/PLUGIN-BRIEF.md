# dsh-ae-studio 插件简报（给外部模型看）

> 用途：让另一个模型（如 Gemini）知道这个 AE 插件**能做什么、怎么做、不能碰什么**，
> 从而写出可执行、准确的提示词。版本 0.38.0，**72 个工具**。
> 这是只给 DeepSeek Harness 的插件：工具 schema、技能目录、会话工作区都属于 DSH；被驱动的对象是 Adobe After Effects 2026（DSH 0.3.0-rc.1 上实测）。

## 1. 环境与边界

- AE 2026（zh_CN），1920×1080 / 25fps 默认；工程格式 AE 26.x。
- 所有操作走 `ae_*` 工具；**不要手写 CEP/ZXP**，不需要安装面板。
- 工程内命名与归类按通用做法即可（见第 4 节）；交付前有检查。

## 2. 素材来源（网络）

| 源 | 能力 | 入口 |
|---|---|---|
| **Freesound** | 音效/环境声，按许可（CC0 / CC-BY，NC 排除）与时长过滤 | `ae_find_audio` 工具；`scripts/fetch-audio.ps1` |
| **Mixkit** | BGM（标签）+ 音效 | `scripts/fetch-music.ps1`；`scripts/fetch-sfx.ps1` |
| **Pixabay** | 图片 / 短视频（免费商用、免署名） | `ae_find_image` 工具 |

- 密钥：`~/.dsh-ae/freesound.token`、`~/.dsh-ae/pixabay.token`（工作区外，不进 git）。
- 下载都落到 `AE\素材库\音频\_候选` 或 `AE\素材库\图片\_候选`，并写来源 CSV；**不会自动进工程**。
- 许可：Mixkit 免署名；Pixabay 内容许可；Freesound 单条 CC（CC-BY 需署名，NC 不用）。

## 3. 工具面（按类）

**桥与工程**：`ae_status` `ae_launch` `ae_logs` `ae_open` `ae_save` `ae_backup` `ae_undo` `ae_checkpoint` `ae_quit` `ae_rescue`

**读与改**：`ae_inspect` `ae_apply` `ae_dry_run` `ae_verify` `ae_expression_check` `ae_comp_check` `ae_preflight` `ae_find_file`

**对象识别**：`ae_layer_map`（拆层后 `Object 1..N` 排成带编号网格渲染一张图，返回编号→图层映射）

**合成/图层**：`ae_project_ops` `ae_layer_ops` `ae_comp_ops` `ae_markers` `ae_time` `ae_keyframe_ops` `ae_mask_path` `ae_path` `ae_shape_operator` `ae_text_style` `ae_text_animator` `ae_text_box` `ae_effect_ops` `ae_effects` `ae_footage_ops`

**场景/模板**：`ae_template`（title/lower_third/end_card/logo_reveal，仅脚手架）`ae_templates` `ae_transition` `ae_parallax` `ae_explode` `ae_split_layers` `ae_grade`

**素材/音频**：`ae_import` `ae_probe_media` `ae_find_audio` `ae_find_image` `ae_audio_wav` `ae_beat_map` `ae_audio_markers` `ae_sfx` `ae_duck`

**预览/渲染/交付**：`ae_preview` `ae_contact_sheet` `ae_diff_frames` `ae_render` `ae_render_batch` `ae_render_queue` `ae_export_formats` `ae_collect` `ae_reformat` `ae_subtitles`

**其他**：`ae_fonts` `ae_check_text` `ae_check_outlines` `ae_organize` `ae_batch` `ae_mogrt` `ae_run_jsx`（ES3，`kit:true` 加载场景工具库）

**场景工具库（`ae_run_jsx {kit:true}`）**：`kitEnsureComp` `kitBin` `kitSolid` `kitText` `kitKey` `kitEase`（soft/ease/snap/hold）`kitStagger` `kitParent` `kitFit` `kitNest` `kitMaskRect` `kitCleanup`

## 4. 命名与归类（通用做法）

- **合成**：主合成用项目/片子名（`春节_26s`）；镜头 `Shot01_xxx` 或 `第一幕`；预合成按内容命名（`灯笼1`）。
- **图层**：描述性名字；前缀式（`背景_红纸`、`文字_标题`）或直接式（`红纸`、`标题`、`礼花1`）都常见；同类多个加编号；文字层可用画面文字命名。
- **避免默认名**：`Solid 1`、`Text 3` 这类改成有意义的名称。
- **归类**：按类型分 bin（`合成`、`预合成`、`素材`、`音频`、`纯色`）或按镜头/场次分（`Shot01`、`第一幕`）都行，项目内保持一致；至少区分合成、素材、音频。
- **源文件不改名**：`02_素材`、`素材库` 及外部素材的文件名一律不动；工程里的 footage 项保留源文件名。
- **组合**：主合成放各镜头预合成；音效/字幕/全局叠加可放主合成，也可收进子合成。
- **文件**：工程、成片、预览、交付包用 `主题_版本` 这类清楚的名字。

## 5. 音频流程

- 先 `ae_audio_wav` 把 MP3 转 WAV；`ae_beat_map` 测 BPM 并打标记。
- 剪辑点落在拍点；转场音效与画面切点误差 ≤2 帧。
- 三层音效：环境（铺底）/ 动作（同步）/ 强调（转场、落版，同一时刻最多 1 个）。
- 混音：BGM 比峰值低 18–20 dB（有人声再降 6 dB）；整体峰值 ≤ -1 dBTP；网络投放约 -14 LUFS；BGM 淡入 0.3s、淡出 1.0–1.5s。
- 结尾与音乐同收；不要硬切静音。

## 6. 交付流程

1. `ae_preflight`（缺字体/素材、空 bin、表达式错误）
2. `ae_contact_sheet` 看画面
3. `ae_save` → `ae_collect`（包内 `.aep` + `footage\` + `manifest.json`）
4. 自包含：`ae_open` 包内 `.aep` → `ae_footage_ops {"action":"relink-folder","path":"…/footage"}` → `ae_save`

## 7. 写提示词时请这样写

- 用**可验收的量**：秒、帧、度、dB、百分比、层数上限。
- 用**结构约束**代替形容词：不要"高级感/电影感/大气/炫酷"，改成"低饱和、单光源、2 种转场、一处竖排"。
- 明确**素材边界**：只用哪个包、每幕用几个元素、补几个网络素材、什么风格不要。
- 明确**命名与归类**：想要中文还是英文名、按类型还是按镜头分 bin，写进提示词；不指定就用第 4 节的通用做法。
- 明确**声音节点**：哪一秒要什么音效、BGM 从哪进、哪里留白、结尾怎么收。

## 8. 常见错误（写提示词时避开）

- "把整张插画做成缩放平移"——必须拆对象/分层。
- `Create Shapes from Vector Layer`——会丢渐变/描边，不要要求。
- 每幕都 flash/whoosh 转场——全片最多 2 种。
- 用发光、粒子、暗角、颗粒"堆质感"。
- 归类风格前后不一致（一半按类型、一半按镜头）——同一项目统一一种。
