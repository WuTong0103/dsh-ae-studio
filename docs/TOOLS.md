# dsh-ae-studio — 工具清单（72 个）

| 工具 | 作用 |
|---|---|
| `ae_status` | 桥心跳、AE 版本、当前工程与合成清单、所有权、备份统计、能力探测 |
| `ae_logs` | 读最近工具事件（结构化 JSONL），可按工具/失败过滤 |
| `ae_launch` | 复用/启动 AE 并注入 bootstrap（AE 保持打开） |
| `ae_open` | 打开已有 `.aep`，返回合成清单 |
| `ae_import` | 导入素材；分层 `.ai` / `.psd` / `.eps` 可 `as: "comp"` 作为合成导入（每层可动画），也支持整目录批量 |
| `ae_split_layers` | 对象级拆层：把 `.ai` / `.eps` 每个对象提升为独立顶层图层并存副本（原文件不动），再 `ae_import as:"comp"` 即逐对象可动 |
| `ae_probe_media` | 素材体检：真实宽高/时长/帧率，按目标画幅给 fit 比例，标记放大过度/竖构图/静帧 |
| `ae_check_outlines` | 检查 `.ai/.eps/.pdf` 是否还有活文字（字体资源 + 文本绘制指令），不用开 AE |
| `ae_diff_frames` | 两帧 PNG 像素级 diff：改动像素数/百分比/包围盒 + 高亮图，纯 JS 无依赖 |
| `ae_fonts` | 列出/过滤已安装字体（postScriptName / family / style），设文字前先查，避免静默回退 |
| `ae_check_text` | 文字可读性：字号占画高 + WCAG 对比度，低于阈值告警 |
| `ae_template` | 内置 title / lower_third / end_card / **logo_reveal** 模板，一次建出带缓动的场景 |
| `ae_transition` | 转场预设：push / wipe / zoom / flash，关键帧自带缓动 |
| `ae_parallax` | 视差推拉：按 depth 给图层不同位移与缩放，平面素材也有层次 |
| `ae_grade` | 调色预设：warm / cool / cinematic / vintage / mono / punch，调整层实现 |
| `ae_duck` | 音乐自动闪避：人声在场时把音乐电平降 dB，带 attack/release |
| `ae_sfx` | 音效落点：按时间/节拍把 WAV 放到时间轴，可带增益 |
| `ae_effects` | 列出本机真实滤镜（displayName / matchName / category），可过滤 |
| `ae_apply_preset` | 把 `.ffx` 动画预设应用到一层或多层 |
| `ae_expression_preset` | wiggle / loop / pulse / flicker / spin / bounce / fade 表达式预设 |
| `ae_text_box` | 文字自适应底框（sourceRectAtTime 驱动，改字自动跟随） |
| `ae_trim_paths` | Trim Paths 写线/揭示动画 |
| `ae_speed_ramp` | 速度曲线 → 时间重映射（仅 footage / 预合成层） |
| `ae_organize` | 项目面板归类（合成 / 素材 / 音频），可删空合成 |
| `ae_explode` | 把分层源合成的每一层拆进目标合成（锚点补偿），用于逐层动效 |
| `ae_beat_map` | 检测 WAV 的 BPM 与节拍网格，并在合成上逐拍打标记 |
| `ae_mask_path` | 蒙版增删/列表/**读顶点**、矩形/椭圆/自定义点路径、羽化/扩展/反转、按时间打帧 |
| `ae_keyframe_ops` | 关键帧列表/复制/整体偏移/时间缩放/反转/空间切线/**清空与删除单个关键帧** |
| `ae_expression_check` | 全工程或单合成扫描表达式错误 |
| `ae_comp_check` | 合成体检：离线素材、零长图层、表达式错误 |
| `ae_3d` | 摄像机（变焦/景深/对焦距）、灯光、材质、渲染器 |
| `ae_text_animator` | 文本动画器 + 范围选择器（逐字入场/位移/透明度），含 offset/amount/units 与改已有选择器 |
| `ae_path` | 自定义贝塞尔路径 + 描边；**已有形状路径的读取与重写**（action=get/set） |
| `ae_shape_operator` | Trim / Repeater / Round Corners / Pucker，可**改参数与删除**已有算子 |
| `ae_render_queue` | 渲染队列列表 / 添加 / 设置输出与模板 / 删除 |
| `ae_footage_ops` | 缺素材列表、替换、重载、解释（fps/像素比/alpha）、代理 |
| `ae_project_ops` | 项目面板：列表 / 激活 / 重命名 / 删除 / 复制合成；另有 consolidate、remove-unused、settings、**fonts / replace-font / autofix** |
| `ae_text_style` | 改**已有**文字层样式（字体/字号/填充/描边/字距/行距/基线/仿粗斜体/对齐/文字内容），动画不丢 |
| `ae_checkpoint` | 命名检查点：存档 / 列表 / 精确回滚（关闭当前工程不保存，再打开检查点） |
| `ae_time` | 读/设 CTI（当前时间点）、设工作区 |
| `ae_markers` | 标记：列表 / 添加 / 删除 / 找最近 / 吸附 CTI |
| `ae_layer_ops` | 图层：复制 / 全部开关（guide、solo、锁、3D、调整层、运动模糊、帧混合、质量、折叠、保留透明、时间重映射）/ 分离位置维度 / 排序 / 删除 |
| `ae_effect_ops` | 按层列效果与参数 / 改参数 / 删除 / 重命名 / 排序 / 复制到另一层 |
| `ae_comp_ops` | 合成开关：运动模糊（采样、自适应上限、快门角度/相位）、背景色、像素比 |
| `ae_mogrt` | Essential Graphics：列属性控制器、加控制器、（实验性）导出 .mogrt |
| `ae_batch` | 一次串行跑多个工具，失败即停 |
| `ae_find_audio` | 按主题搜 Freesound 免费音效/音乐（CC0/CC-BY），下载并记录来源与许可 |
| `ae_audio_wav` | 经 AE 把 MP3/M4A 转 WAV，供 `ae_beat_map` 使用 |
| `ae_find_image` | 按主题搜 Pixabay 图片/视频，下载并记录来源与许可 |
| `ae_layer_map` | 图层排成带编号网格渲染一张图，返回编号→图层映射 |
| `ae_find_file` | 工作区内按文件名搜索，返回路径/大小/时间 |
| `ae_inspect` | 读工程 / 合成 / 图层属性树（含关键帧、表达式；默认跳过图层样式等噪声子树） |
| `ae_dry_run` | 只校验 ops 的 comp/layer/property/字体/文件，不改工程 |
| `ae_apply` | 结构化编辑：合成、实体、文字、形状、属性、关键帧、表达式、效果、父子、标记 |
| `ae_verify` | 读回属性并与 `expect` 比对，证明改动真的落上了 |
| `ae_run_jsx` | 跑任意 ExtendScript（ES3），返回 JSON 安全结果；可传 `file` 执行工作区里的 `.jsx` |
| `ae_preview` | 合成单帧导出 PNG（配 `read_image` 做视觉自检） |
| `ae_contact_sheet` | 多时间点拼一张联系表 PNG（AE 内部拼，临时合成自清理） |
| `ae_subtitles` | 按 cues 批量铺字幕层（自动 in/out 点、居中） |
| `ae_reformat` | 由主合成派生竖版/方版（fit / crop + 可选底色） |
| `ae_save` | 另存为 `.aep`（可编辑交付物） |
| `ae_render` | `aerender.exe` 独立进程出片；支持帧范围、输出模板、`reuse: true` |
| `ae_render_batch` | 一次渲染多条（多合成/多帧段），逐条报退出码、耗时、字节 |
| `ae_export_formats` | 派生多种画幅并逐条出片 |
| `ae_audio_markers` | WAV 峰值 → 时间轴 Marker |
| `ae_templates` | 列出本机真实可用的输出模块模板名（读 `om.templates`，中文版返回本地化名） |
| `ae_undo` | 回退到最近一次自动备份（`steps` 往前数） |
| `ae_collect` | 交付打包：`.aep` + 素材 + 字体清单 + `manifest.json` 收进一个文件夹 |
| `ae_preflight` | 交付体检：缺失字体、缺失素材、表达式错误、是否已存盘 |
| `ae_backup` | 把当前 `.aep` 复制到 `<workspace>/AE/.state/backups/` |
| `ae_rescue` | **卡死救援**：模态框挡住轮询时，用一次性注入保存工程（可选退出 AE） |
| `ae_quit` | 退出 AE（最多等 45 s，避免强杀留崩溃标记） |

技能：`ae-studio`（ES3 配方、属性路径、op 清单、故障处理）。
