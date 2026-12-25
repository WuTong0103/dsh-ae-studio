# 来源与可信度

`dsh-ae-studio` 起源于 2026-12-05 的一次 DSH 会话内开发（AI 辅助开发：主要由 DSH 会话中的
`write` / `edit` 工具调用产出，并配合本机 Adobe After Effects 2026 (26.5x89 zh_CN) 真机实测）。
2026-12-06 一次 DSH 升级后插件目录与 profile 引用丢失，随后从两份残存证据重建（“回收件”，0.4.0-recovered），
再继续开发到当前版本（0.38.1，72 个工具）。原始会话记录、运行时快照与重放脚本保存在私有归档，**未包含在本仓库**；
本文件只保留可公开的来源事实，不收录会话 ID、本机路径等内部信息。

## 回收件（0.4.0-recovered）每个文件的来源

| 文件 | 来源 | 可信度 |
|---|---|---|
| `index.js` | 由一次早期 DSH 开发会话的 `write` + 84 次 `edit` 工具调用按顺序重放重建 | 高：重放零冲突（唯一一次"未命中"是重复添加 import，最终文件已包含） |
| `lib/ae-bridge.js` | 同上 | 高 |
| `lib/ae-bootstrap.jsx` | 取自 2026-12-05 运行时落盘的 bridge bootstrap，把 4 个注入常量还原为 `@@BRIDGE_DIR@@` / `@@SESSION@@` / `@@GENERATION@@` / `@@POLL_MS@@` | 最高：这是当天实际在 AE 里运行的最终版（当时 71 个函数 / 18 个 op） |
| `package.json` / `cordis.patch.yml` | 会话 write 内容 | 高 |
| `skills/ae-studio/SKILL.md` / `README.md` / `CHANGELOG.md` | 会话 write + edit 重放 | 高 |
| `test/preflight.mjs` / `test/bridge-smoke.mjs` | 会话 write 内容 | 高 |

回收当时已验证：`node --check index.js`、`node --check lib/ae-bridge.js` 通过；`node test/preflight.mjs` 通过
（cscript/JScript 做 ES3 语法门禁）；离线套件通过（当时 14 个工具）；bootstrap 的 4 个 `@@` 占位符齐全。

回收件只是起点：0.4.0-recovered 当时只有 14 个工具；之后的版本（见 `CHANGELOG.md`）逐步补齐到 72 个工具。
0.5.0 之后的大量修改来自后续 DSH 会话迭代，**逐文件、逐次修改的完整追溯记录未保存在本仓库**（git 提交历史自回收提交起完整保留）。

## 第三方代码与依赖

- 本仓库没有 vendored 的 npm 依赖；运行时只用 Node 内置模块与 DSH 提供的 peer 包（由 DSH 安装解析，不随本仓库分发）。
  2026-12-25 在本机 DSH 0.3.0-rc.1 的安装内核对：`@deepseek-ai/dsh-tools` 0.3.0-rc.3（MIT）、
  `@deepseek-ai/schemastery` 3.20.1（MIT）；其传递依赖 `@deepseek-ai/dsh-util-values` 0.3.0-rc.3（MIT）、
  `@standard-schema/spec` 1.1.0（MIT）、`@deepseek-ai/cosmokit` 1.10.1（MIT）。这些包都不在本仓库内。
- 部分工具清单的边界参考了 [Tuanzi010/aemcp](https://github.com/Tuanzi010/aemcp) 的工具列表（其 README 自述 143 个工具）。
  2026-12-25 核对该仓库：LICENSE 为自定义非商用许可（Copyright (c) 2026 次元；GitHub 标为 Other / NOASSERTION），
  不是标准开源许可。我们只参考了工具清单，没有复制其代码：与 aemcp master 源码做逐行比对，重合的 50 字符以上代码行
  仅 4 行，均为 Adobe 通用 API 样板（`animators.addProperty("ADBE Text Animator")`、`layer.property("ADBE Effect Parade")`），
  未发现实质性的代码复用；本仓库的架构（`-r` 注入 + 文件信箱）也不相同。
  AE API 行为均在本机 26.5x89 上重新实测（开发记录）。
- 第三方依赖的逐包版本、LICENSE 原文、哈希与分发方式见根目录 `THIRD-PARTY-NOTICES.md`（2026-12-25 最终核验）。
- 外部素材服务：Freesound、Mixkit、Pixabay。插件只在运行时按用户配置检索/下载素材并记录来源与许可；
  这些服务各有自己的条款与内容许可，本仓库不包含其素材内容，也不对其条款作担保。
- `scripts/fetch-audio.ps1` / `fetch-music.ps1` / `fetch-sfx.ps1` 会访问上述公开站点。

## 测试资源与图标（2026-12-25 起为自制）

此前的 `test/fixtures/cny-1.ai`、`test/fixtures/fade-in.ffx` 与 `icon.svg` 来源不明、没有授权记录，
已从公开快照中撤下（原始副本留在内部归档，未公开），并替换为以下**本项目自制**资源（与代码同为 MIT）：

| 文件 | 制作方式 | 证据 |
|---|---|---|
| `test/fixtures/cny-1.ai` | `test/fixtures/make-artwork.jsx` 在 Adobe Illustrator 2026 (30.8.1) 里用原生形状绘制并保存 | 生成脚本随仓库；750×500，两层 `Background` / `Motif`，无文字、无置入图片 |
| `test/fixtures/fade-in.ffx` | `test/fixtures/make-preset.jsx` 在 Adobe After Effects 2026 (26.5x89) 里用 `Layer.savePreset()` 导出 | 生成脚本随仓库；透明度 0→100 + 位置滑入 40px，0–0.6s |
| `icon.svg` | 手写的原创 SVG | 64×64，深色圆角底 + 渐变播放三角与曲线 + 时间轴条与圆点 |

哈希与细节见 `test/fixtures/README.md`。

## 仍需注意

| 项 | 状态 | 说明 |
|---|---|---|
| 0.5.0 之后的代码来源 | 由后续 DSH 会话迭代产生，缺少逐文件来源记录 | AI 辅助开发在本文开头已说明；如需逐文件审计需补充会话导出并人工复核 |
| 第三方服务条款 | 未逐条审阅 | Freesound / Mixkit / Pixabay 的许可以各自站点为准；仓库不含其内容 |

## 回收复现材料

回收所用的会话文本、重放脚本（按 `write` 建基线、`edit` 顺序替换）与运行时快照保存在私有归档，不随仓库发布。
原开发仓库的历史中仍能看到早期未脱敏的文档；**对外发布只使用单独的干净快照（单提交）**，不要再把原仓库历史推上去。
