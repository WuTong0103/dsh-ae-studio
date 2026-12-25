# 安装与升级

> 面向普通用户的逐步教程（不需要 Git、Node.js 或命令行）：**[中文安装教程](docs/INSTALL-GUIDE.zh.md)** · [English install guide](docs/INSTALL-GUIDE.en.md)。本文是技术参考摘要，安装步骤与教程一致。

## 前置条件

- Adobe After Effects **2026（26.5x89 zh_CN）**实测；更早的 2024/2025 版本未在本版重测。
- **（可选）Adobe Illustrator 2026（30.8.1）**实测：只有 `ae_split_layers`（对象级拆层）需要，其余 71 个工具不依赖。
- AE 里勾选 **首选项 → 脚本和表达式 → 允许脚本写入文件和访问网络**（不勾的话所有结果文件会静默失败）。
- DSH：`engines.dsh` = `^0.2.0-rc.2 || ^0.3.0-rc.1`；本版在 **0.3.0-rc.1** 实测，0.2.x 未重测。
- Node.js >= 22.12（仅从仓库运行离线测试时需要）。
- 宿主依赖：`peerDependencies` 里的 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/schemastery` 由 DSH 安装提供，不随插件包分发；声明范围与实测版本见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 安装

普通用户推荐 **Plugins → Add plugin**：选择**解压后第一层就包含 `package.json` 的文件夹**（例如 `dsh-ae-studio-0.38.1`，不要选它的上一层或内部子文件夹）。图形界面的完整步骤见 [中文安装教程](docs/INSTALL-GUIDE.zh.md)。

也可以让 DSH 代理调用 `plugin_manager` 工具，参数 `action: "install_bundle"`、`target: "<插件文件夹的绝对路径>"`。

也可以下载 Releases 里的 `dsh-ae-studio-<版本>.tgz`（v0.38.1 的 SHA-256 校验值见 Release 页与安装教程）：先校验 SHA-256、解包，然后对解出的 `package` 目录执行上面任一安装方式。

安装后**新开一个会话**，应能看到 72 个 `ae_*` 工具和 `ae-studio` 技能。

## 首次验证

```
ae_status      # 应返回 runtime.version、stateRoot、owner
ae_launch      # 冷启动 AE + 注入 bootstrap（首次可能 30–90 秒）
ae_status      # bridge.alive = true
```

如果启动后停在「崩溃修复选项」：点 **继续**（不要选安全模式——安全模式不加载脚本，桥起不来）。

## 配置

profile 的 `cordis.patch.yml` 里覆盖默认值：

```yaml
- id: ae-studio
  name: dsh-ae-studio
  config:
    aeExecutable: '<Adobe 安装目录>\Adobe After Effects 2026\Support Files\AfterFX.exe'  # 留空 = 按实际盘符 + Program Files 动态探测
    stateDir: ''            # 空 = 所有会话共用 %USERPROFILE%\.dsh-ae
    pollMs: 100
    timeoutMs: 120000
    launchTimeoutMs: 240000
    renderTimeoutMs: 1800000
    restrictToWorkspace: true
    registerSkill: true
    backupOnApply: true
    backupKeep: 30
```

### 环境变量（全部可选）

| 变量 | 作用 |
|---|---|
| `DSH_WORKSPACE` | 辅助脚本（check / archive / backup-profile / fetch-*）的默认工作区；未设时取脚本上三级的目录（`<workspace>/插件/dsh-ae-studio/scripts`） |
| `DSH_AE_ROOT` | 追加的 After Effects 安装根目录（多个用 `;` 分隔）；默认按本机实际盘符动态探测 |
| `DSH_AI_ROOT` | 追加的 Illustrator 安装根目录（多个用 `;` 分隔） |
| `DSH_ARCHIVE_MIRROR` | `scripts/archive.ps1` 的 git 裸仓库镜像路径；未设则只做本地 bundle + zip，不推镜像 |
| `DSH_PROFILE_DIR` | 由 DSH 注入；`scripts/backup-profile.ps1` 需要 |

## 升级

普通用户请按 [中文安装教程的「卸载、备份、升级与回退」](docs/INSTALL-GUIDE.zh.md) 操作；下面是技术要点：

1. 备份：关闭 DSH / AE，复制 `%USERPROFILE%\.dsh-ae\`，并保存你改过的配置；开发者也可以运行 `scripts/backup-profile.ps1` 备份 profile。
2. `plugin_manager remove_bundle dsh-ae-studio` → 再 `install_bundle` 指向新目录（同一个 `link:` 路径时，版本变了也需要 remove + install）。
3. 打开 AE 的话，升级后第一次 `ae_launch` 会重新生成 bootstrap；旧 poller 由 `generation.txt` 作废。
4. 备份不会被清空：`%USERPROFILE%\.dsh-ae\backups` 里按 `backupKeep` 轮转。

## 卸载

在 DSH → **Plugins** 里找到 **After Effects 工作室 / dsh-ae-studio** → **Remove / Uninstall**；或让代理调用 `plugin_manager` 工具，`action: "remove_bundle"`、`target: "dsh-ae-studio"`。卸载后请新开一个会话。

你下载的插件文件夹与 `%USERPROFILE%\.dsh-ae`（日志、备份）不会自动删除：不再需要可手动删插件文件夹；`%USERPROFILE%\.dsh-ae` 里有 `.aep` 备份，确认不要了再删。完整说明见 [中文安装教程](docs/INSTALL-GUIDE.zh.md)。

## 自检

```powershell
pwsh scripts/check.ps1                             # 离线套件（无需 AE）
pwsh scripts/check.ps1 -Live -Workspace <工作区>     # 真机 72 工具全链路（会启动 AE）
pwsh scripts/archive.ps1                           # 本地归档 git bundle + zip（归档目录/镜像可在脚本参数里配置）
```

## 打包（可选）

插件不依赖 npm 也能用（zip / 目录都能装）。要发给别人或私有 registry：

```powershell
pnpm pack --pack-destination ..\..\发布     # 产出 dsh-ae-studio-<ver>.tgz
npm publish ..\..\发布\dsh-ae-studio-<ver>.tgz --registry <你的 registry>   # 需要 npm 登录/OTP
```

发布后别人用 `plugin_manager install_bundle` 指向解包目录即可（`npm pack` 的 `files` 已包含运行所需的全部文件）。
