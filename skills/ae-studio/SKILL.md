---
name: ae-studio
description: Drive Adobe After Effects from DSH through the dsh-ae-studio bridge — inspect comps/layers, apply structured edits (comps, solids, text, shapes, keyframes, expressions, effects), split layered .ai artwork into per-object layers through Illustrator, run delivery preflight, verify edits, capture preview frames and contact sheets, save editable .aep projects and render with aerender (single or batch). Use whenever the user asks to build or edit motion graphics in After Effects, or to deliver an editable AE project.
---

# AE Studio — drive After Effects from DSH

AE 跑在一个由插件启动的常驻进程里，靠 `%USERPROFILE%\.dsh-ae\bridge\` 下的文件信箱通信（所有会话共用一座桥）：
你写 `cmd-*.json`，AE 里的 bootstrap 轮询执行，写回 `res-*.json`。
**AE 是单线程的**：脚本一跑起来就掐不断，出错会弹模态框把 AE 卡死。
所以：**先读再写、小步修改、每步验证**。

## 硬规则速查（先看这段）

- **只改工程内部**：磁盘上的源文件、素材文件名、footage 项一律不改；改合成名、图层名、bin。
- **命名**：见名知意、项目内风格统一；同类多个用编号（`礼花1`、`礼花2`）；文字层可用画面上的字命名；组合件可预合成成整体（`灯笼1`）。
- **归类**：常见做法是按类型分 bin（`合成`、`预合成`、`素材`、`音频`、`纯色`），或按镜头/场次分（`Shot01`、`第一幕`）；选一种保持一致。
- **组合**：主合成里放各镜头预合成；音效、字幕、全局叠加可以放主合成，也可以收进子合成。
- **避免默认名**：`Solid 1`、`Text 3` 这类改成有意义的名称；源素材 footage 项保留原文件名。
- **拆层后层名是 `Object 1..N`**：用 `ae_layer_map` 渲染编号对照图认对象，别自己写索引图 JSX。
- **音频**：网络免费源为主（`ae_find_audio` / `fetch-music.ps1` / `fetch-sfx.ps1` / `ae_find_image`）；MP3 先 `ae_audio_wav` 再 `ae_beat_map`；合成音乐只作备选。
- **交付**：`ae_organize`（清松散 bin）→ `ae_preflight`（`looseBins`/`emptyBins` 应为空）→ `ae_collect` → 包内重链 `ae_footage_ops relink-folder` → 联系表自查。
- **`ae_run_jsx` 只在结构化 op 不够时用**；需要先读 SKILL 与 `ae_run_jsx {"kit": true}` 里的 scene-kit helper。

## 工具面（72 个）

| 工具 | 用途 |
|---|---|
| `ae_status` | 桥/版本/当前工程/合成清单/所有权/备份/能力，先调它 |
| `ae_logs` | 最近工具事件（JSONL），排障用 |
| `ae_launch` | 没桥就起一个；已在运行的 AE 走注入，不重启。`takeover: true` 可从别的会话接管 |
| `ae_open` | 打开已有 `.aep`，返回合成清单 |
| `ae_import` | 导入素材；分层 `.ai` / `.psd` / `.eps` 用 `as: "comp"` 导入成合成（每层可动画），也可整目录批量 |
| `ae_split_layers` | 对象级拆层：把 `.ai`/`.eps` 里每个对象提升成独立顶层图层并存副本（原文件不动），之后 `ae_import as:"comp"` 就能逐对象动 |
| `ae_fonts` | 列出/过滤已安装字体，设文字前先查，避免字体静默回退 |
| `ae_check_text` | 文字可读性：字号占画高 + WCAG 对比度，太小/太淡会告警 |
| `ae_template` | 内置 `title` / `lower_third` / `end_card` 模板，一次建出带缓动的场景 |
| `ae_transition` | 转场：push / wipe / zoom / flash，自带缓动 |
| `ae_parallax` | 视差推拉：按 depth 给图层不同位移/缩放 |
| `ae_grade` | 调色预设：warm / cool / cinematic / vintage / mono / punch |
| `ae_duck` | 音乐自动闪避（人声在场时降 dB） |
| `ae_sfx` | 音效按时间/节拍落点 |
| `ae_find_audio` | 按主题搜 Freesound 免费音效/音乐（CC0/CC-BY，排除 NC），下载到 素材库\音频\_候选 并记来源 |
| `ae_audio_wav` | 把 MP3/M4A 经 AE 渲染成 WAV，供 `ae_beat_map` 测 BPM |
| `ae_find_image` | 按主题搜 Pixabay 图片/视频，下载到 素材库\图片\_候选 并记来源与许可 |
| `ae_layer_map` | 把合成的所有图层排成带编号的网格并渲一张图，返回编号→图层映射（认出 `Object 1..N` 用） |
| `ae_find_file` | 按文件名在工作区里搜（大小写不敏感），返回路径/大小/时间 |
| `ae_effects` | 列本机滤镜（displayName / matchName），设 effect 前先查 |
| `ae_apply_preset` | 应用 `.ffx` 动画预设到一层或多层 |
| `ae_expression_preset` | wiggle / loop / pulse / flicker / spin / bounce / fade |
| `ae_text_box` | 文字自适应底框（改字自动跟随） |
| `ae_trim_paths` | Trim Paths 写线/揭示 |
| `ae_speed_ramp` | 速度曲线 → 时间重映射（仅 footage/预合成） |
| `ae_organize` | 项目面板归类 |
| `ae_explode` | 分层源合成逐层拆进目标合成（锚点补偿） |
| `ae_beat_map` | WAV 的 BPM/节拍网格 + 逐拍标记 |
| `ae_mask_path` | 蒙版路径/羽化/扩展/关键帧；`action=get` 读真实顶点 |
| `ae_keyframe_ops` | 关键帧复制/偏移/缩放/反转/切线；clear 清空、remove 删单个 |
| `ae_expression_check` | 全工程表达式错误扫描 |
| `ae_comp_check` | 合成体检（离线/零长/表达式） |
| `ae_3d` | 摄像机/灯光/材质/渲染器 |
| `ae_text_animator` | 文本动画器 + 范围选择器（含 offset/amount/units、改已有选择器） |
| `ae_path` | 贝塞尔路径 + 描边；`action=get/set` 读写已有形状路径 |
| `ae_shape_operator` | 加/改/删 Trim/Repeater/Round/Pucker |
| `ae_render_queue` | 渲染队列项/输出/模板 |
| `ae_footage_ops` | 缺素材/替换/解释/代理 |
| `ae_project_ops` | 项目面板；consolidate / remove-unused / settings / fonts / replace-font / autofix |
| `ae_text_style` | 改已有文字层样式，不重建图层 |
| `ae_checkpoint` | 命名检查点：save / list / restore |
| `ae_time` | CTI 读写、工作区（`action=get/set/workarea`） |
| `ae_markers` | 标记列表/添加/删除/最近/吸附（comp 或图层） |
| `ae_layer_ops` | 图层复制、全部图层开关、分离/合并位置维度、排序、删除 |
| `ae_effect_ops` | 按层列效果、改参数、删、重命名、排序、复制到别层 |
| `ae_comp_ops` | 运动模糊、快门、背景色、像素比 |
| `ae_mogrt` | Essential Graphics 控制器列表 / 添加；（实验性）导出 MOGRT |
| `ae_batch` | 串行跑多个工具，失败即停 |
| `ae_probe_media` | 素材体检：真实宽高/时长/帧率 + 按目标画幅的 fit 比例，标记放大过度/竖构图/静帧 |
| `ae_check_outlines` | 检查 `.ai/.eps/.pdf` 是否还有活文字（不用开 AE） |
| `ae_diff_frames` | 两帧 PNG 像素 diff：改动比例/包围盒 + 高亮图 |
| `ae_inspect` | 读结构：`project` / `comp` / `layer`（属性树、关键帧、表达式） |
| `ae_dry_run` | 只校验 ops 的 comp/layer/property/font/文件，不改工程 |
| `ae_apply` | 结构化改，一次一组 op，自成 undo 组，自动备份 `.aep` |
| `ae_verify` | 读回属性并与 `expect` 比对，证明改动真的落上了 |
| `ae_run_jsx` | 跑任意 ES3 脚本（`$dshArgs` 传参），兜底用；也可传 `file` 跑工作区里的 `.jsx`；`kit: true` 先加载 `lib/scene-kit.jsx`（kitText/kitSolid/kitKey 等） |
| `ae_preview` | 出单帧 PNG，配 `read_image` 看画面 |
| `ae_contact_sheet` | 多个时间点拼一张联系表 PNG；`labels:true` 每格烧时间码 |
| `ae_subtitles` | 按 cues 批量铺字幕层（省掉一条条 text op） |
| `ae_reformat` | 由主合成派生竖版/方版（fit / crop，可加底色） |
| `ae_save` | 存 `.aep`（可编辑交付物） |
| `ae_render` | `aerender` 出片，支持 `frame_start/frame_end`、输出模块模板 |
| `ae_render_batch` | 一次渲染多条（多合成或多帧段），逐条报退出码/字节 |
| `ae_export_formats` | 派生多种画幅并逐条出片 |
| `ae_audio_markers` | 读 WAV、检测峰值、把节拍打成时间轴 Marker |
| `ae_templates` | 探测本机真正可用的输出模块模板名 |
| `ae_backup` | 手动备份当前 `.aep` 到 `%USERPROFILE%\.dsh-ae\backups\` |
| `ae_undo` | 回退到最近一次自动备份（`steps=2` 再往前一份） |
| `ae_collect` | 打包工程 + 链接素材 + 字体清单 + `manifest.json` |
| `ae_preflight` | 交付闸门：缺失字体/缺失素材/表达式错误/未存盘 |
| `ae_rescue` | 桥被模态框卡死时的一次性注入：保存工程并退出 |
| `ae_quit` | 正常退出（最多等 45 s，避免强杀留崩溃标记） |

## 专业创作模式（强制；禁止“图片放大缩小式交付”）

当用户要求制作视频、MG、片头、宣传片、动态海报或 AE 工程时，默认进入专业创作模式。不得把“调用了多个 AE 工具”当成创作质量，也不得把静态素材整体缩放当成主体动画。

### A. 先做创意简报，不要立即搭工程

先从用户需求和素材中确定：
- 传播目的、受众、平台、时长、画幅、帧率、风格关键词；未提供的参数可采用合理默认值，但要明确记录。
- 视觉层级：主视觉、次主体、信息文字、装饰元素、背景、品牌资产。
- 节奏结构：开场钩子、信息展开、视觉高潮、收束/品牌落版。
- 设计约束：必须保留的文字/Logo/颜色、不可变形的元素、素材清晰度限制。

若素材本身不支持某种动作（例如单张人物插画没有独立肢体），不得假装能做真实角色动画；应采用可实现的遮罩、分层视差、局部强调或建议补充素材。

### A2. 音频先落地（网络源为主，合成为辅）

技术方案之前先把声音定下来，不要等到最后才补 BGM：

1. **音效**：`ae_find_audio {"query":"chinese gong","kind":"音效","license":"cc0","count":2}`（也可用 `scripts/fetch-audio.ps1`）；候选落在 `AE\素材库\音频\_候选`，`来源记录.csv` 自动追加。
2. **BGM**：`pwsh 插件\dsh-ae-studio\scripts\fetch-music.ps1 -Tag chinese -Count 2`（Mixkit BGM），`scripts/fetch-sfx.ps1 -Tag gong -Count 3`（Mixkit 音效），或人工试听后选定。
3. 选定后移入项目 `02_素材\`（建议命名 `音乐_<主题>.mp3` / `音效_<动作>.mp3`，不强制）；**不要**默认写合成脚本。
4. 只有找不到合适曲目、离线或需要极短提示音时才用程序合成，并在 `00_说明.md` 标注“合成音频”。
5. 交付前确认：项目里每个 `.mp3` 都能在 `素材库\音频\来源记录.csv` 找到对应行（检查器会拦）。
### B. 对 AI / PSD 做素材审计

收到 `.ai` / `.psd` 时：
1. `ae_probe_media` 检查尺寸与放大风险；对 AI 使用 `ae_import {as:"comp"}`，绝不能默认 `footage` 扁平导入。
2. `ae_inspect target=project` 与 `target=comp` 读取导入结果、图层名、顺序和数量；按语义重命名图层并归类。
3. 评估拆分粒度：背景、前景、主体、标题、装饰、独立图标/物件是否各自可控；识别一个图层里可能合并的多个对象。
4. **拆分粒度**：拆层后对象名常是 `Object 1..N`（EPS 没有名字）：用返回的 `objects[].box` 判断哪个对象在哪，不要靠名字猜。

AE 的分层导入只保证 Illustrator 顶层图层成为 AE 图层，不保证图层内部的组/路径/文字对象自动拆开。若只有 `OBJECTS` / `BACKGROUND` 等少数图层，先跑 `ae_split_layers`（见下）把它拆成对象级图层，再 `ae_import {as:"comp"}`；不要声称完成了对象级拆分却拿不出对应图层，也不要给所有内容套统一缩放。
   - `ae_split_layers {"path":"AE/素材/x.ai","depth":2}`：`depth` 是打开组的层数（1 = 顶层对象原样，2 = 再开一层组，最大 5），`"leaves"` = 每个绘制路径一层（适合单个大组里画满整幅插画的素材）。
   - 产物是**副本** `<name>_split.ai`，原文件不动；`outline_text: true` 顺手把文字转曲，避免换机缺字体。
   - 对象多的素材先看返回的 `units`：超过 `max_layers`（默认 200）会拒绝执行，这时要么降 `depth`，要么显式抬高上限确认自己真的要几百个图层。
5. 为每个可动元素建立“素材角色表”：元素名、画面作用、入场方式、主体动作、退场方式、可否循环、风险/限制。

### C. 先写镜头表，再执行 AE

在第一次 `ae_apply` 前，先输出简短分镜表，至少包含：镜头编号、时间范围、画面内容、主次元素、动画方式、镜头/摄像机运动、转场、声音落点。每个镜头必须有明确视觉目的，不能只是同一画面的不同缩放值。

### D. 动画设计规则

- 每个主要元素至少设计一个与其语义相关的动作；背景、标题、主体、装饰不可全部使用同一套 Scale 动画。
- 组合使用位置/旋转/透明度/遮罩/路径/描边/父子关系/预合成/3D 深度/摄像机/景深/效果/表达式；只使用对设计有帮助的技术，不为复杂而复杂。
- 文字优先考虑逐级信息揭示、字词分组、遮罩揭示、路径/描边、排版重组；保证可读时间与安全边距。
- 图形/Logo 优先考虑路径描绘、分组组装、形态/遮罩揭示、光效强调；不得随意扭曲品牌标志。
- 插画场景优先考虑前中后景拆分、视差、局部元素运动、环境动效；素材不支持的肢体动作不虚构。
- 镜头运动必须有节奏和动机；连续推拉要有变化，避免全片持续无意义漂移。
- 动画必须使用合理缓动与节奏变化；避免所有关键帧线性、同时开始、同时结束。
- 转场要服务于内容关联或节拍，不要每个镜头都机械套同一种转场。
- 需要粒子/光效/烟雾等时，先 `ae_effects` 查询本机实际效果与 matchName；不要猜效果名。若依赖第三方插件，先确认本机已安装，否则提供原生 AE 替代方案。

### E. 分阶段执行与可视化验收

1. 先建立工程结构和素材层级；小批量操作，避免一次提交巨型 JSX。
2. `ae_dry_run` 后再 `ae_apply`；每一阶段结束用 `ae_inspect` / `ae_verify` 确认属性真的写入。
3. 关键镜头至少检查入场、中间状态、结束状态；全片用 `ae_contact_sheet` 查看时间分布，不能只看第一帧。
4. 必须用 `ae_preview` 导出真实画面并进行视觉判断。若预览画面没有体现预期动作，或两帧 `ae_diff_frames` 显示没有有效变化，必须修正，不得仅凭工具返回 `ok` 就宣布完成。
5. 审查：是否只有整体缩放/平移；主体是否有独立动作；文字是否清晰；画面是否有层次；节奏是否有起伏；转场是否合理；是否存在穿帮、遮挡、裁切、闪烁、过度特效。
6. 发现问题后明确指出问题并进行第二轮修改，再次预览。至少完成一次“制作→审片→修改→复查”的闭环；复杂项目按镜头逐段迭代。
7. 最终保存 `.aep`，执行 `ae_preflight`，并用 `ae_collect` 收集工程与素材；如用户需要成片再渲染。交付时说明工程文件、视频文件、素材依赖和未解决限制。

### F. 禁止的低质量交付

以下情况不得作为完成品交付：
- 整个 AI 文件被扁平化后只做放大/缩小/平移。
- 所有图层都使用相同的入场、缓动和时长。
- 只有开头和结尾两帧有变化，中间没有有效设计。
- 没有检查实际预览，只凭 JSON 的 `ok:true` 判断成功。
- 声称完成了对象级拆分、角色绑定或高级特效，但工程中没有对应图层/属性/效果证据。

若用户只要求简单动效或明确要求极简风格，可以降低复杂度，但仍需根据素材设计，不可机械套模板。

---

## 标准工作流

1. `ae_status` — 桥活着吗？AE 版本？当前工程和合成清单？
2. `ae_launch` — 没桥就启一个（复用已在运行的 AE 实例，注入 bootstrap，不重启 AE）
3. `ae_inspect` — **先读**：`target=project` 拿合成清单，`target=comp` 拿图层，`target=layer` 拿属性树和关键帧
4. `ae_dry_run` — 名字/路径不确定时先空跑一遍 ops，拿到逐条错误
5. `ae_apply` — 结构化改：一次一组 op，自带 undo 组和 `.aep` 备份
6. `ae_verify` — 读回关键属性，确认改动落地（别只看 `ok: true`）
7. `ae_preview` / `ae_contact_sheet` — 出图，用 `read_image` 看画面（**不要只信 JSON**）
8. `ae_save` — 存成 `.aep`（这就是「可编辑工程」交付物）
9. `ae_preflight` → `ae_collect` — 交付前体检 + 打包
10. `ae_render` / `ae_render_batch` — 需要成片时用 `aerender.exe` 独立进程出片

不确定的事一律先 `ae_inspect`，不要凭记忆写属性名。

## 硬约束（写 JSX 前必读）

- **ExtendScript 是 ES3**：没有 `JSON`、`let`/`const`、箭头函数、模板字符串、`Array.map/filter/forEach`。用 `var` 和 `for`。
- 没有 `JSON.stringify` 就**不要**试图序列化对象；`ae_run_jsx` 会自动把返回值转成 JSON 安全结构（数组/数字/字符串/布尔/纯对象）。
- 脚本抛出的异常**不会**中断 AE，但会写进结果里的 `error`（含行号）；语法错误则整段不执行。
- 时间单位是**秒**（不是帧）；颜色是 **0–1 的数组** `[r,g,b]`。
- 属性路径用 `/` 拼显示名或 matchName：`Transform/Position`、`ADBE Transform Group/ADBE Position`、`Effects/ADBE Glo2`。
- `comp.time` 是当前时间；`layer.property("ADBE Transform Group").property("ADBE Position")`。
- **每次 `ae_run_jsx` 都是独立作用域**：这次 `var findComp = ...` 定义的东西，下次调用里不存在。
  要复用就写进一个 `.jsx` 文件，用 `ae_run_jsx { "file": "..." }` 跑；脚本把结果赋给 `$dshResult`。
- 混合模式是 `layer.blendingMode = BlendingMode.ADD`（枚举叫 **BlendingMode**，没有 `BlendMode`）。
- `toWorld()` / `toComp()` 是 **Layer 的方法**；对属性或字符串调用会报“函数未定义”。
- 对**隐藏属性**（父级被折叠/隐藏、或 3D 未开启时的某些属性）`setValue` 会报
  “无法将 set value 与此属性一起使用…被隐藏”：先 `ae_inspect` 确认路径，或改用 `keyframes` op 打关键帧。
- 几百行的大脚本容易让心跳中断、报“AE stopped answering”：拆成多次 `ae_apply`，或写成 `.jsx` 用
  `file` 模式跑（`eval` 在 AE 存活时会一直等到结果）。

## ae_apply 的 op 清单

一共 23 种 kind。一次调用里的 op 共用**一个 undo 组**，失败项单独报错（默认继续执行后面的 op）；
名字/路径不确定时先 `ae_dry_run` 空跑同一批 ops。

| kind | 必填 | 说明 |
|---|---|---|
| `newComp` | name | `width` `height` `duration` `fps` `bgColor` |
| `solid` | comp | `name` `color` `width` `height` `position` |
| `text` | comp, text | `name` `font` `size` `color` `position` `justification` |
| `shape` | comp | `name` `width` `height` `color` `roundness` `position`；`fill:false` 只留描边；`stroke` `strokeWidth` `strokeColor` `lineCap` `lineJoin` `dash` `gap` `opacity` |
| `import` | path | 导入素材进工程；`as`（`footage` / `comp` / `comp_cropped`）`name` `folder` `sequence` `forceAlphabetical` |
| `footage` | comp, path | 把素材放进合成；`start` 起始时间、`name` |
| `set` | comp, layer, property, value | 改任意属性 |
| `keyframes` | comp, layer, property, keys | `keys: [{t, v, hold?, ease?}]`；`ease` = `in`/`out`/`both`/0–100 |
| `expression` | comp, layer, property, code | 写表达式并启用 |
| `effect` | comp, layer, matchName | `name`、`params: [{name, value}]`（先 `ae_effects` 查 matchName） |
| `rename` | name | 带 `layer` 改图层；只有 `comp` 时改合成名 |
| `parent` | comp, layer, parent | `parent: null` 断开父子 |
| `compSettings` | comp | `width` `height` `duration` `fps` |
| `marker` | comp, time | `comment` |
| `null` | comp | 空对象层；`name` `position` `duration` |
| `mask` | comp, layer | 椭圆蒙版；`name` `width` `height` `center` `feather` `expansion` `inverted` `opacity` |
| `precomp` | comp, layers | 把 `layers` 数组收进预合成；`name` |
| `textAnimator` | comp, layer | **仅文字层**；`property`（`opacity`/`position`/`scale`）`name` `from` `to` `duration` |
| `trackMatte` | comp, layer, matte | `type`: `alpha` / `alphaInverted` / `luma` / `lumaInverted`；会自动把 matte 移到目标层上面 |
| `camera` | comp | `name` `center` `position` `zoom` |
| `light` | comp | `name` `center` `position` `intensity` |
| `audio` | comp, path | `name` `start` `gain`(dB) `fadeIn` `fadeOut`；文件没有音轨会报错并自动删掉那层 |
| `delete` | — | `{comp, layer}` 删图层、`{item}` 删项目项、`{purgeEmptyComps: true}` 清空合成 |

`comp` 可以写合成名、id 或 `"active"`；`layer` 可以写图层名或 id。
文字默认**左对齐**（锚点在左边缘），要居中排版就传 `"justification": "center"`
（可选 `left` / `right` / `full`），否则 `position` 会把整段字推到右边。
`textAnimator`、`audio`、`trackMatte`、`precomp` 对图层类型有要求，报错信息会直接说明是哪一条不满足。

## 时间线、图层开关与效果（0.24.0）

```
ae_time     {"comp":"Main","action":"get"}                     # CTI / 帧 / 帧率 / 时长 / 工作区
ae_time     {"comp":"Main","action":"set","time":1.5}
ae_time     {"comp":"Main","action":"workarea","start":0.5,"duration":2}

ae_markers  {"comp":"Main","action":"list"}
ae_markers  {"comp":"Main","action":"add","time":1.2,"comment":"beat"}
ae_markers  {"comp":"Main","action":"snap","time":0.9}          # CTI 吸到最近标记

ae_layer_ops {"comp":"Main","layer":"Title","action":"switch",
              "switches":{"guide":true,"quality":"draft","preserveTransparency":true}}
ae_layer_ops {"comp":"Main","layer":"Title","action":"separate-dimensions"}   # 位置分轴

ae_effect_ops {"comp":"Main","layer":"Title","action":"list"}
ae_effect_ops {"comp":"Main","layer":"Title","action":"set","effect":"ADBE Glo2",
               "param":"Glow Threshold","value":60}
ae_effect_ops {"comp":"Main","layer":"Title","action":"copy","effect":"ADBE Glo2",
               "targetLayer":"Sub","name":"GlowCopy"}

ae_comp_ops {"comp":"Main","motionBlur":true,"shutterAngle":270}
ae_batch    {"steps":[{"tool":"ae_inspect","args":{"target":"comp","comp":"Main"}},
                      {"tool":"ae_verify","args":{"checks":[{"comp":"Main","layer":"Title","property":"Transform/Opacity"}]}}]}
```

### 读写已有路径、挂件与字体（0.25.0）

```
ae_path      {"comp":"Main","action":"get","layer":"PathProbe"}          # 读形状图层第一条路径
ae_path      {"comp":"Main","action":"set","layer":"PathProbe",
              "points":[[0,0],[200,0],[200,200]],"closed":true}          # 重写（可加 atTime 打帧）
ae_mask_path {"comp":"Main","layer":"BG","action":"get","index":1}       # 读蒙版真实顶点/切线
ae_text_animator {"comp":"Main","layer":"Title","action":"set-selector",
                  "animator":"Anim1","offset":-20,"endPct":80}
ae_project_ops {"action":"fonts"}                                        # 工程用到哪些字体、几层
ae_project_ops {"action":"replace-font","find":"SimSun","replace":"SourceHanSansSC-Regular"}
ae_project_ops {"action":"autofix","find":"旧属性名","replace":"新属性名"}
```

- 路径读写是**图层空间**坐标；`ae_path` 新建时会把图层位置归零，所以两者一致。
- `replace-font` 先校验目标字体已安装（`app.fonts`），没装会直接报错，不会让 AE 弹框。
- `autofix` 只修"属性名漂移"这类表达式错误，改完建议 `ae_expression_check` 复查。

### 就地改样式、清关键帧、检查点（0.26.0）

```
ae_text_style {"comp":"Main","layer":"Title","size":72,"color":[1,0.85,0.2],"tracking":20}
ae_keyframe_ops {"comp":"Main","layer":"Title","property":"Transform/Opacity","action":"clear"}
ae_keyframe_ops {"comp":"Main","layer":"Title","property":"Transform/Opacity","action":"remove","time":1.2}
ae_apply {"ops":[{"kind":"expression","comp":"Main","layer":"Title",
                  "property":"Transform/Opacity","clear":true}]}
ae_shape_operator {"comp":"Main","layer":"Line","action":"set","index":1,"to":40}
ae_template {"template":"logo_reveal","title":"LOGO","subtitle":"tagline"}
ae_checkpoint {"action":"save","name":"before-rewrite"}
ae_checkpoint {"action":"restore","name":"<列表里的文件名>"}
```

- `ae_text_style` **不重建图层**，所以关键帧、文字动画器、父子关系都保留；改字体前会先查 `app.fonts`。
- 清关键帧后属性回到静态值；只想删某一个点就传 `index` 或 `time`（取最近的关键帧）。
- `expression` op 传 `clear:true`（或空 `code`）是**移除**表达式，不是留一个空表达式。
- `ae_checkpoint` 的存在意义：`ae_undo` 只在自动备份环里回退，检查点是"给这次状态起个名字"，
  `restore` 会**丢弃当前未保存改动**再打开检查点——这正是试错要的效果。
- `logo_reveal` 模板：圆标缩放 + 字标上浮 + 标语淡入 + 2.2 s 处 `hold` 标记。

- `quality` 用 `"best"` / `"draft"`；`timeRemap` 只对能重映射的层有效（footage/预合成）。
- 效果参数用 `name` 或 `matchName` 都可以；`list` 会连参数一起返回，不用猜。
- **MOGRT**：`ae_mogrt {"comp":"Main"}` 看已有控制器；`action:"add"` 加一个
  （`property` 要模板安全，比如 `Transform/Opacity`）；**没有控制器时导出会让 AE 弹模态框**，
  所以 `action:"export"` 会先自己拦住。26.5x89 上脚本导出返回 false，最后一步请走
  `Window > Essential Graphics` 手动导出。
- `ae_batch` 用于固定顺序的链路（inspect → apply → verify → preview），失败即停；不能调用自己。

## 常见配方

**淡入 + 上移（标题入场）**
```json
{"ops":[
  {"kind":"text","comp":"Main","text":"标题","size":96,"position":[960,560]},
  {"kind":"keyframes","comp":"Main","layer":"标题","property":"Transform/Opacity","keys":[{"t":0,"v":0},{"t":1,"v":100}]},
  {"kind":"keyframes","comp":"Main","layer":"标题","property":"Transform/Position","keys":[{"t":0,"v":[960,620]},{"t":1,"v":[960,540]}]}
]}
```

**循环摆动（表达式）**
```json
{"kind":"expression","comp":"Main","layer":"Logo","property":"Transform/Rotation","code":"Math.sin(time*2)*3"}
```

**发光效果**：`{"kind":"effect","comp":"Main","layer":"标题","matchName":"ADBE Glo2","params":[{"name":"Glow Threshold","value":60}]}`

**检查某图层关键帧**：先 `ae_inspect target=layer comp=Main layer=标题 depth=2`，看 `properties[].children[].keyframes`。

**改完自证**：
```json
{"checks":[
  {"comp":"Main","layer":"标题","property":"Transform/Opacity","expect":100},
  {"comp":"Main","layer":"标题","property":"Transform/Position"}
]}
```
第二条不带 `expect` 就只回读当前值；带 `expect` 时返回 `matched`。

**审片联系表**：`{"comp":"Main","times":[0,0.5,1,2,3],"columns":3,"downscale":360}` →
出一张 PNG，一次 `read_image` 看完整条动画。

**批量出片**：`{"items":[{"comp":"Main","output":"out/main.mp4","frame_end":120},
{"comp":"Main_Vertical","output":"out/main-vertical.mp4"}]}`

## 图片 / 视频素材

- 需要真实照片/纹理时用 `ae_find_image {"query":"red paper texture","kind":"图片","count":2}`（Pixabay，免署名），落到 `AE\素材库\图片\_候选`，来源写 `来源记录_图片.csv`。

## 素材导入（.ai / .eps / .psd）

- 分层素材一定要 `as: "comp"`：默认 `footage` 会把整张 `.ai` 压成一张扁平图，之后想单独动某个元素就没辙。
  实测：`{"path": "AE/素材/cny.ai", "as": "comp"}` → 合成，两个图层 `OBJECTS` / `BACKGROUND`。
- 整目录：`{"folder": "AE/素材", "as": "comp"}`（默认不递归，`recursive: true` 才进子目录），
  返回每个文件的导入结果与失败原因。
- 序列：`{"path": ".../f_0001.png", "sequence": true, "force_alphabetical": true}`。
- 导入后先 `ae_inspect target=comp comp=<名字>` 看图层名，再决定用哪层、怎么缩放。
- 位图放大超过 ~120% 会糊；矢量素材（ai/eps）作为合成导入后缩放基本无损。

### 对象级拆层（素材只有少数顶层图层时）

```
ae_split_layers {"path": "AE/素材/cny-1.ai", "depth": "leaves", "outline_text": true}
# → 副本 AE/素材/cny-1_split.ai（原文件不动）
ae_import {"path": "AE/素材/cny-1_split.ai", "as": "comp"}
```

`depth` 是打开组的层数：`1` 顶层对象原样（默认）、`2..5` 逐级打开、`"leaves"` 每个绘制路径一层。
返回的 `units` 就是会得到的 AE 图层数；超过 `max_layers`（默认 200）会拒绝执行，
避免误建几百层——这时把 `depth` 调小，或显式抬高 `max_layers` 表示你确实要那么多层。
`into_project: true` 可以直接把副本导入当前工程，省一次调用。
`outline_text: true` 会**全文深度转曲**，不受 `depth` 限制：返回的 `textFound` 是全文文字对象数，
`textOutlined` 是成功转曲数，两者不等或 `warnings` 非空就说明还有文字依赖字体。

**定位对象**：返回的 `objects` 每项是 `{name, type, box:{x,y,width,height}}`，
`box` 是**相对画板左上角**、以 AE 的 y 向下方向给出的包围盒（和 AE 合成像素直接对应），
所以想动“右上角那个灯笼”这类需求可以直接按坐标挑层，不用逐层试。
素材超出画板时坐标会是负数——那是正常现象（画板只是取景框），别当成 bug。
`names: ["背景","主视觉"]` 可以按自上而下顺序给对象命名（长度不够时只改前面的，并回一条 warning）。
拆出来的图层名来自 Illustrator 里的对象名，未命名的会是 `Object N`；**在 AI 里先给物件命名**最省事。

### 先体检，再导入

```
ae_probe_media {"folder": "AE/素材", "target_width": 1920, "target_height": 1080}
```

一次拿到整目录的真实宽高/时长/帧率，`fitScalePercent` 直接告诉你该缩放多少；
`warnings` 里的 “upscales past 120%” 就是会糊的素材。比逐个 import 再 inspect 快得多，也不污染工程。

### 改完自检（diff）

```
ae_preview {"comp": "Main", "time": 2, "path": "临时/a.png"}
# …改图层…
ae_preview {"comp": "Main", "time": 2, "path": "临时/b.png"}
ae_diff_frames {"a": "临时/a.png", "b": "临时/b.png"}
```

`changedPixels: 0` 说明这一改**根本没影响画面**；改动的包围盒能告诉你是哪块区域动了。
同一帧两次渲染应当为 0；不为 0 说明有随机/时间相关因素（粒子、表达式里的 `random`）。

### 交付前转曲检查

```
ae_check_outlines {"folder": "AE/素材"}
```

`live-text-likely` 的文件换机器可能缺字体、字被替换；能转曲就转曲，或把用到的字体一起交付。

### 模板与节拍

```
ae_template {"template": "title", "title": "春节快乐", "subtitle": "2026", "duration": 6}
ae_audio_markers {"path": "AE/素材/bgm.wav", "comp": "Main", "threshold": 0.4}
ae_check_text {"comp": "Main"}          # 字号/对比度体检
ae_export_formats {"comp": "Main", "formats": [{"width":1080,"height":1920}]}
```

模板自带缓动入场；`ae_apply` 的 `keyframes` 也支持 `ease: "in" | "out" | "both" | 0–100`。

### 转场与视差

```
ae_transition {"comp":"Main","type":"push","from":"ShotA","to":"ShotB","start":3,"duration":0.5}
ae_transition {"comp":"Main","type":"wipe","to":"ShotB","start":6,"direction":"left"}
ae_parallax  {"comp":"Main","layers":[{"name":"BG","depth":1},{"name":"Far","depth":2},{"name":"Near","depth":4}],"travel":80,"zoom":12}
```

`push` 需要 `from` 与 `to` 两层；`wipe` 给 `to` 层加 Linear Wipe 并关键帧 Transition Completion；
`zoom` 让 `to` 层从 60% 放大；`flash` 叠一层白色闪光。视差按 `depth/maxDepth` 分配位移与缩放。

### 声音与调色

```
ae_sfx   {"comp":"Main","items":[{"path":"AE/sfx/whoosh.wav","time":3.2,"gain":-4}]}
ae_duck  {"comp":"Main","music":"BGM","voice":["VO_1"],"db":-8}
ae_grade {"comp":"Main","preset":"cinematic","strength":1}
```

`ae_duck` 取 voice 层的 in/out 区间接闪避（重叠会合并）；`ae_grade` 建一个调整层，
叠 Tint / Brightness & Contrast / Vibrance，`strength` 整体缩放。

### 滤镜与预设

```
ae_effects {"filter":"glow"}                 # 拿 matchName，再用于 apply effect op
ae_apply_preset {"comp":"Main","layers":["Title"],"path":"AE/presets/fade.ffx"}
ae_expression_preset {"comp":"Main","layer":"Logo","property":"Transform/Rotation","preset":"spin","params":{"speed":90}}
```

`.ffx` 必须在工作区内（先从 AE 的 Presets 目录复制进来）；表达式预设会直接写入属性表达式。

### 底框 / 写线 / 变速 / 项目整理

```
ae_text_box {"comp":"Main","layer":"Title","padding":20,"color":[0,0,0],"radius":10}
ae_trim_paths {"comp":"Main","layer":"Line","from":0,"to":100,"duration":0.8}
ae_speed_ramp {"comp":"Main","layer":"Precomp","points":[{"t":0,"speed":1},{"t":1,"speed":2},{"t":2,"speed":0.5}]}
ae_organize {"removeEmpty":true}
```

`ae_text_box` 用表达式跟随文字尺寸；`ae_speed_ramp` 只接受 footage/预合成层
（文字/形状层的 `canSetTimeRemapEnabled` 为 false，会报错）。

## 交付可编辑工程

- 存 `.aep` 前确认：图层有语义名、动画是**原生关键帧**（不是预渲染）、文字是**真文字层**、效果是**真效果**。
- 交付前先 `ae_organize {"removeEmptyBins": true}`：折叠 `<x> 个图层` 文件夹、删空 bin；`ae_preflight` 的 `looseBins` 应为空。
- `ae_preflight` 会列出缺失字体/素材、空 bin 和表达式错误；`ae_collect` 把素材平铺进 `footage/` 并写 `manifest.json`。
- **自包含交付**：`ae_collect` 之后 `ae_open` 包内 `.aep` → `ae_footage_ops {"action":"relink-folder","path":"…/footage"}` → `ae_save`；这样包内工程才指向 `footage\`，不再依赖原路径。
- 素材默认是**链接**：交付时把素材放同目录或子目录，并在说明里写清楚；工程换机器会丢素材。
- 字体只记名字：目标机器没装该字体会被替换，交付时说明用了哪些字体。
- `.aep` 是 **AE 26.x 格式**，旧版 AE 打不开。

## 故障处理

| 现象 | 处理 |
|---|---|
| `bridge is not running` | `ae_launch`；若 AE 已开着但无桥，插件会用 `-noui -r` 注入，不重启 AE |
| 启动后停在「崩溃修复选项」框 | **点「继续」**（不要选安全模式 / 重置首选项：安全模式不加载脚本，桥永远起不来） |
| `owned by another DSH session` | 另一个会话占着这座共享桥：回到那个会话，或 `ae_launch {"takeover": true}` |
| 心跳失效但 AE 进程还在 | 工具会自动重注入一次；仍失败就 `ae_rescue` 保存工程后重启 AE |
| `模式对话框正在等待回应` | AE 里有模态框（授权/崩溃修复/保存确认）。**先去点掉**；不要反复调工具，每次注入都会再叠一个错误框 |
| `ae_save` 超时 / 框点不掉 | `ae_rescue`：一次性注入保存工程并退出 AE（轮询被卡时它仍可用） |
| AE 弹「无法执行脚本。未安装脚本增效工具」 | 崩溃修复/安全模式框挡着，或注入打在未初始化完的实例上：点掉框，再 `ae_launch` |
| `ae_templates` 全部 missing | 升级到 0.5.0+ 后 `available` 直接来自 `om.templates`（本地化名单）；仍为空时把 `current` 里的名字直接传给 `ae_render` 的 `om_template` |
| `"JSON" 未定义` | ES3 没有 JSON，改用 ae_apply 或字符串拼接 |
| `property not found` | `ae_inspect target=layer` 看真实属性名，再用 `Transform/Position` 这种路径（中文版 AE 返回的属性名是「位置」「不透明度」这类本地化名称，不影响按英文/匹配名查找） |
| `timed out` | AE 可能弹了模态框或在跑长脚本：看 `ae_status` 的 logTail，人工处理后重试 |
| `ae_import` 导入的 .ai 只有一个素材、没有图层 | `as` 用了默认 `footage`；改 `as: "comp"` |
| 文字看不清 / 字体被替换 | `ae_fonts` 查真实字体名；中文标题优先用系统中文字体并加粗/描边/提高对比；交付前 `ae_preflight` 看 `missingFonts` |
| 预览图和预期不符 | 先 `ae_inspect` 核对关键帧时间/数值，再 `ae_preview` 换时间点复查 |
| 导入报「文件似乎不是 PNG」/ AE 弹 PNGIO 模态框 | 扩展名和文件字节不符（如 jpg 改名成 .png）。0.28 起宿主先校验签名并报 `not PNG`；按真实格式命名，别硬导 |
| MP3 测不了 BPM | `ae_beat_map` 只吃 WAV：先 `ae_audio_wav {"path":"音乐_x.mp3"}` 转 WAV（AE 缺 WAV 模板时自动 AIFF→WAV），再测 |
| 面板里一堆空的「… 个图层」文件夹 | `ae_organize`（默认 `removeEmptyBins: true`）把它们并回素材 bin 并删空 bin；`ae_preflight` 的 `emptyBins` 可核对 |

**不要强杀 AE**：下次启动会进崩溃修复，脚本引擎在点掉对话框前不工作。
退出统一用 `ae_quit`（内部走 `app.quit()`，最多等 45 s）。

## 目录纪律（强制，交付前必查）

AE 工作区只允许这一棵树：

```
AE\
├─ _模板\        新项目模板
├─ 项目\         在制项目，一次制作一个文件夹
├─ 素材库\       共享源素材 + README.md 索引
├─ 归档\         跨项目 / 跨版本历史
└─ README.md
```

单个项目必须是 `00_说明.md`（非空）+ `01_工程` `02_素材` `03_预览` `04_成片` `05_交付` `06_脚本与文档` `07_归档`。

- **禁止**把文件写到 `AE\` 根；项目根只允许 `00_说明.md`；
- 同一制作的后续版本放 `01_工程\`；本项目旧成片、废稿进 `07_归档\`；
- 跨项目/跨版本历史进 `AE\归档\`，不要留在 `项目\` 下；
- 通用素材放 `素材库\`（新增素材补一行索引）；项目独有素材才放 `02_素材\`；
- `05_交付\<包名>\` 必须自包含：成片 + `.aep` + `footage\` + `manifest.json`（用 `ae_collect` 生成）；
- 测试夹具在插件 `test/fixtures\`，回归报告在 `docs\回归\`，都不许进 AE；
- 交付前运行：

```powershell
pwsh <插件目录>\scripts\check-ae-layout.ps1 -Workspace <你的工作区>
```

输出 `AE LAYOUT OK` 才算完成。检查器会校验：根目录白名单、七目录齐全、`00_说明.md` 非空、
`05_交付` 每个包都有 `manifest.json`、`素材库` 有索引。
## 命名与归类（通用做法）

没有唯一标准，目标是**接手的人能看懂**。以下是常见做法，选一种项目内保持一致：

- **合成**：主合成用项目/片子名（`春节_26s`、`主合成`）；镜头用 `Shot01_xxx` / `SC01_xxx` 或 `第一幕`、`开场`；预合成按内容命名（`灯笼1`、`标题动画`）。
- **图层**：描述性名字即可：`背景_红纸`、`文字_标题` 这种前缀式，或 `红纸`、`标题`、`礼花1` 这种直接式都行；同类多个加编号；文字层可用画面文字命名；避免 `Solid 1`、`Text 3` 这类默认名。
- **组合件**：元素多时预合成成整体（`灯笼1`）方便移动复用；也可以用父子链接组织。
- **项目面板**：常见按类型分（`合成`、`预合成`、`素材`、`音频`、`纯色`），或按镜头/场次分（`Shot01`、`第一幕`）；至少区分合成、素材、音频。
- **不改源文件**：`02_素材`、`素材库` 及外部素材的**文件名不改**；工程里 footage 项保留源文件名。
- **组合**：主合成里放镜头预合成；音效/字幕/全局叠加放主合成或收进子合成都可以。
- **文件级**：工程 `.aep`、成片、预览、交付包用 `主题_版本` 这类清楚的名字，避免 `final`、`新建`。
- 完整参考见工作区的 `AE\命名规范.md`；`check-ae-layout.ps1` 只查目录结构与交付包完整性，不卡命名风格。

## 音频来源（政策）

- **测拍**：MP3 先用 `ae_audio_wav` 转 WAV，再 `ae_beat_map` 测 BPM / 打标记。
- **首选网络免费素材**：默认从 Mixkit（首选）/ Pixabay（次选）下载 BGM 与音效；
  Freesound 仅取 CC0，CC-BY 必须记录署名。先找现成曲目，不要一上来就写合成脚本。
- **合成音乐为辅**：找不到合适曲目、无法联网，或需要极短提示音时，才用程序合成
  （五声音阶拨弦、鼓点、噪声明灭）；合成 BGM 无版权风险，但不作为首选。
- 下载后放 `AE\素材库\音频\`（可命名 `音乐_<主题>.wav` / `音效_<动作>.wav`），
  并在 `素材库\README.md`（或 `音频\README.md`）记录：曲名、URL、许可证、时长、用在哪个项目。
- 换已交付工程的音轨要重链素材并同步 `manifest.json` / 交付包，不能只替换 `02_素材` 里的文件。
### 音频寻源（自动化）

- 音效/环境声：`pwsh 插件\dsh-ae-studio\scripts\fetch-audio.ps1 -Query "gong" -Kind 音效 -Count 2 -License cc0 -MaxDuration 60`
  —— Freesound API，token 在 `%USERPROFILE%\.dsh-ae\freesound.token`，下载记录进 `素材库\音频\来源记录.csv`。
- BGM：Mixkit（免许可、免署名），按主题标签抓取后人工/模型试听挑选。
- 只收 CC0 / CC-BY（CC-BY 必须把作者写进交付说明）；NC 一律不用。