# Third-Party Notices — dsh-ae-studio v0.38.1

最终核验日期：2026-12-25 · 适用对象：dsh-ae-studio **v0.38.1**（依赖与 v0.38.0 相同；v0.38.1 未增删依赖）。

本文件记录本插件**实际使用的第三方依赖**：名称、实际安装版本、许可证、版权声明、来源与分发方式。
所有版本与许可证证据来自核验机器上**已安装的 DSH 宿主**（DSH 0.3.0-rc.1 桌面版，
`resources/app.asar/node_modules/`），不是从其它版本复制，也不是凭记忆填写的。

## 1. 依赖声明核对（package.json）

| 字段 | 内容 |
|---|---|
| `dependencies` | **不存在**（无运行时普通依赖） |
| `devDependencies` | **不存在**（无开发依赖） |
| `optionalDependencies` | **不存在** |
| `bundledDependencies` / `bundleDependencies` | **不存在**（不随包分发任何依赖） |
| `peerDependencies` | `@deepseek-ai/dsh-tools`: `^0.1.0-rc.6 \|\| ^0.2.0-rc.2 \|\| ^0.2.1-alpha.1 \|\| ^0.3.0-rc.1`<br>`@deepseek-ai/schemastery`: `^3.18.1 \|\| ^3.18.5-alpha.1` |
| `peerDependenciesMeta` | 两者均 `optional: true`（由 DSH 宿主注入，不由 npm 自动安装） |
| `package-lock.json` / `npm-shrinkwrap.json` / `yarn.lock` / `pnpm-lock.yaml` | **均不存在**（无 lockfile；实际版本以宿主安装为准） |

实际安装的两个直接 peer 满足声明范围：`@deepseek-ai/dsh-tools` 0.3.0-rc.3 满足 `^0.3.0-rc.1`；
`@deepseek-ai/schemastery` 3.20.1 满足 `^3.18.1`。

## 2. 实际安装版本总表（均 MIT，均由 DSH 宿主提供）

| 包 | 实际版本 | 许可证 | 在本插件中的关系 | 分发方式 |
|---|---|---|---|---|
| `@deepseek-ai/dsh-tools` | 0.3.0-rc.3 | MIT | 直接 peerDependency（optional） | DSH 宿主提供，不随插件 npm 包分发 |
| `@deepseek-ai/dsh-util-values` | 0.3.0-rc.3 | MIT | 传递依赖（dsh-tools 的 dependencies） | DSH 宿主提供，不随插件分发 |
| `@deepseek-ai/schemastery` | 3.20.1 | MIT | 直接 peerDependency（optional）+ dsh-tools 的 dependencies | DSH 宿主提供，不随插件分发 |
| `@standard-schema/spec` | 1.1.0 | MIT | 传递依赖（schemastery 的 dependencies） | DSH 宿主提供，不随插件分发 |
| `@deepseek-ai/cosmokit` | 1.10.1 | MIT | 传递依赖（schemastery 的 dependencies） | DSH 宿主提供，不随插件分发 |

合计 5 个包：2 个直接 peerDependency + 3 个传递依赖（`dsh-util-values`、`@standard-schema/spec`、`cosmokit`）。
它们都没有被复制进插件目录或 npm 包——`npm pack` 生成的 tarball 里没有 `node_modules`。

## 3. 每个依赖的详细来源、用途与证据

### @deepseek-ai/dsh-tools — 0.3.0-rc.3

- 许可证：**MIT**
- 版权行（取自已安装的 LICENSE）：`Copyright (c) 2026 DeepSeek`
- 来源（package.json repository）：git+https://github.com/deepseek-ai/deepseek-harness.git
- 安装位置：DSH 宿主 `resources/app.asar/node_modules/@deepseek-ai/dsh-tools/`（由 DSH 0.3.0-rc.1 提供）
- 关系：直接 peerDependency（optional）（本插件 index.js import { defineTool }）
- 用途：定义 72 个 DSH 工具（defineTool）
- 分发：DSH 宿主提供，不随插件 npm 包分发
- 证据：`LICENSE` SHA-256 `ebb4f09972aee8608be255debaf78451a68e95c290f55c240dec2ecfa16ea6be`；`package.json` SHA-256 `cf1ff7b744c65c1b692555c017a855aef4e74e8ba203e129b25efdc070d136e5`

### @deepseek-ai/dsh-util-values — 0.3.0-rc.3

- 许可证：**MIT**
- 版权行（取自已安装的 LICENSE）：`Copyright (c) 2026 DeepSeek`
- 来源（package.json repository）：git+https://github.com/deepseek-ai/deepseek-harness.git
- 安装位置：DSH 宿主 `resources/app.asar/node_modules/@deepseek-ai/dsh-util-values/`（由 DSH 0.3.0-rc.1 提供）
- 关系：传递依赖（dsh-tools 的 dependencies）（dsh-tools → dsh-util-values）
- 用途：本插件不直接 import
- 分发：DSH 宿主提供，不随插件分发
- 证据：`LICENSE` SHA-256 `ebb4f09972aee8608be255debaf78451a68e95c290f55c240dec2ecfa16ea6be`；`package.json` SHA-256 `8f21116964f5671d742edef680df0b51cdd364bce2d9798ece967f24057221ff`

### @deepseek-ai/schemastery — 3.20.1

- 许可证：**MIT**
- 版权行（取自已安装的 LICENSE）：`Copyright (c) 2021-present Shigma`
- 来源（package.json repository）：git+https://github.com/deepseek-ai/deepseek-harness.git
- 安装位置：DSH 宿主 `resources/app.asar/node_modules/@deepseek-ai/schemastery/`（由 DSH 0.3.0-rc.1 提供）
- 关系：直接 peerDependency（optional）+ dsh-tools 的 dependencies（本插件 index.js import Schema；dsh-tools → schemastery）
- 用途：Config schema（Schema.object）
- 分发：DSH 宿主提供，不随插件分发
- 证据：`LICENSE` SHA-256 `034fb52b1d57360ecbae6cb1632a88f86fd7c3d3f5631a5f082710203dda0be7`；`package.json` SHA-256 `df8856e84329d6d69347d206a15082f31f5a575515e6ab42563c4a270700ff9b`

### @standard-schema/spec — 1.1.0

- 许可证：**MIT**
- 版权行（取自已安装的 LICENSE）：`Copyright (c) 2024 Colin McDonnell`
- 来源（package.json repository）：https://github.com/standard-schema/standard-schema
- 安装位置：DSH 宿主 `resources/app.asar/node_modules/@standard-schema/spec/`（由 DSH 0.3.0-rc.1 提供）
- 关系：传递依赖（schemastery 的 dependencies）（schemastery → @standard-schema/spec）
- 用途：本插件不直接 import
- 分发：DSH 宿主提供，不随插件分发
- 证据：`LICENSE` SHA-256 `653b779005a3a4d64a7288c940f7b9a0e8f0b1e0375f6aa6af9473caf131e564`；`package.json` SHA-256 `1b3bca6631e586e395e2d4a1e9bb9a3b83e971cb9686b332e149919e367e7271`

### @deepseek-ai/cosmokit — 1.10.1

- 许可证：**MIT**
- 版权行（取自已安装的 LICENSE）：`Copyright (c) 2021-present Shigma`
- 来源（package.json repository）：git+https://github.com/deepseek-ai/deepseek-harness.git
- 安装位置：DSH 宿主 `resources/app.asar/node_modules/@deepseek-ai/cosmokit/`（由 DSH 0.3.0-rc.1 提供）
- 关系：传递依赖（schemastery 的 dependencies）（schemastery → cosmokit）
- 用途：本插件不直接 import
- 分发：DSH 宿主提供，不随插件分发
- 证据：`LICENSE` SHA-256 `034fb52b1d57360ecbae6cb1632a88f86fd7c3d3f5631a5f082710203dda0be7`；`package.json` SHA-256 `38919f2005f231c91886c00906a9889be70c4a14d5d6f56de13275f1454f056c`

## 4. 每个依赖对应版本的 LICENSE 原文

下面逐字取自上面实际安装版本的 `LICENSE` 文件（不是其它版本的许可证）。

### @deepseek-ai/dsh-tools 0.3.0-rc.3

```text
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### @deepseek-ai/dsh-util-values 0.3.0-rc.3

```text
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### @deepseek-ai/schemastery 3.20.1

```text
MIT License

Copyright (c) 2021-present Shigma

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### @standard-schema/spec 1.1.0

```text
MIT License

Copyright (c) 2024 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### @deepseek-ai/cosmokit 1.10.1

```text
MIT License

Copyright (c) 2021-present Shigma

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 5. 随插件分发的内容（npm pack 实测）

- `npm pack` 产物：`dsh-ae-studio-0.38.1.tgz`（本版 41 个文件；v0.38.0 为 38 个）。解包后顶层只有：`index.js`、`lib/`、`skills/`、`locale/`、`scripts/`、`docs/`、
  `cordis.patch.yml`、`icon.svg`、`README.md`、`README.en.md`、`INSTALL.md`、`CHANGELOG.md`、`PROVENANCE.md`、`THIRD-PARTY-NOTICES.md`、`LICENSE`、`package.json`。
- **没有** `node_modules`、没有 `test/`、没有任何第三方文件；`THIRD-PARTY-NOTICES.md` 已加入 `files` 列表随包发布，`LICENSE` 由 npm 自动包含。
- 5 个依赖的代码全部由 **DSH 宿主安装**提供（DSH 的安装目录内）；从 GitHub 克隆本仓库或让 DSH 以本目录安装插件时，
  宿主已经提供这两个 peer；插件不下载、不内嵌、不重新分发它们。
- `engines.node >=22.12.0`、Adobe After Effects / Illustrator 是运行环境，不是 npm 依赖，也没有随包分发。
- 测试夹具（`test/fixtures/`）与 `icon.svg` 为本项目自制（见 `test/fixtures/README.md`），不是第三方资源。

## 6. MIT 义务与 NOTICE 检查

- 5 个依赖的实际许可证文件均为标准 MIT：包含版权行 + 许可声明 + 免责声明（原文见 §4）。
- 逐包检查已安装目录：只有 `LICENSE`，**没有 `NOTICE` / `COPYING` 文件**；MIT 本身也不要求 NOTICE 机制。
- MIT 要求"版权声明与许可声明须包含在软件的所有副本或实质性部分中"。由于本插件**没有分发**这 5 个包的副本
  （npm 包里无 node_modules，源码里不复制其代码），该义务由分发 DSH 宿主的主体承担，本仓库不分发它们的代码。
- 为透明起见，本文件主动完整转录 5 个依赖的 LICENSE 与版权行；如果以后把其中任一个包 vendor 进本仓库或 tarball，
  必须同时保留该包的 LICENSE（含版权行），并在变更时按 MIT 标注。
- 本仓库自身代码的许可证是根目录 `LICENSE` 的 MIT（`Copyright (c) 2026 dsh-ae-studio contributors`），
  必须在仓库与 npm 包中保留；本项目不要求、也没有 NOTICE 文件。
- `@deepseek-ai/dsh-tools` 的 package.json 另外声明了 8 个 host peer（`@deepseek-ai/cordis` 4.2.1、`dsh-agent`、`dsh-error`、
  `dsh-llm`、`dsh-scope`、`dsh-session`、`dsh-system-prompt`、`dsh-user-approval` 0.3.0-rc.3）。已核对它们在宿主中存在且
  package.json `license: MIT`、均有 `LICENSE`。它们**不是本插件的依赖**（本插件不 import），仅供理解宿主上下文。

## 7. 非依赖的第三方参考（不随包分发）

- [Tuanzi010/aemcp](https://github.com/Tuanzi010/aemcp) 只作工具清单边界的参考，**不是依赖**，未复制其代码，
  也未在 npm 包里出现。其许可为自定义非商用许可（Copyright (c) 2026 次元；GitHub 标 Other/NOASSERTION）；详见 `PROVENANCE.md`。
- 外部素材服务（Freesound / Mixkit / Pixabay）只在运行时由脚本访问，仓库与 npm 包不含其内容；其服务条款未在此审阅。

## 8. 仅用于 CI 的 GitHub Actions（不是插件依赖）

| Action | 用途 | 许可证（来源仓） | 分发方式 |
|---|---|---|---|
| `actions/checkout@v4` | CI 检出仓库 | MIT（`github.com/actions/checkout`） | 由 GitHub Actions 调用，不随 npm 包分发 |
| `actions/setup-node@v4` | CI 安装 Node.js | MIT（`github.com/actions/setup-node`） | 由 GitHub Actions 调用，不随 npm 包分发 |
| `actions/upload-artifact@v4` | CI 上传 npm 打包产物 | MIT（`github.com/actions/upload-artifact`） | 由 GitHub Actions 调用，不随 npm 包分发 |

这三项只在 GitHub 托管的 CI 工作流中使用，不是运行时依赖，也不在 `package.json` / `node_modules` / npm 安装包中。
2026-12-25 通过 GitHub API 读取三者仓库元数据均为 MIT。

## 9. 核验局限

- 版本与许可证证据来自本机安装的 DSH 0.3.0-rc.1（Windows 桌面版）的 `app.asar`。换一个 DSH 版本/平台，
  peer 解析到的版本可能不同（仍应在声明范围内）；发布其它版本前请重新运行核验。
- 没有向 npm registry 查询这 5 个包：核验对象是**本机实际安装的文件**（比 registry 最新版更能代表实际运行时的版本）。
- 5 个依赖均无 lockfile 可锁定（插件本身不安装它们，由 DSH 提供）；该点属 DSH bundle 插件的常态，不阻断发布。
