# dsh-ae-studio v0.38.1 安装指南（中文）

适用对象：**第一次安装 DSH 插件、没有开发经验的 Windows 用户**。

整个安装过程只需要浏览器、DSH 和 After Effects（可选 Illustrator）。**不需要安装 Git、Node.js、Python，也不需要写代码或使用命令行**；文中出现的 PowerShell 命令只是复制粘贴用来校验下载文件，按步骤做即可。

- 项目主页：<https://github.com/WuTong0103/dsh-ae-studio>
- 本指南对应的版本：**v0.38.1**（Release 资产 `dsh-ae-studio-0.38.1.tgz`）
- Release 页面：<https://github.com/WuTong0103/dsh-ae-studio/releases/tag/v0.38.1>
- 英文版：[INSTALL-GUIDE.en.md](INSTALL-GUIDE.en.md)
- 在线最新版（GitHub）：<https://github.com/WuTong0103/dsh-ae-studio/blob/main/docs/INSTALL-GUIDE.zh.md>

> **重要**：v0.38.1 的 Release 安装包早于本教程写成，**不包含** `docs/INSTALL-GUIDE.zh.md` / `docs/INSTALL-GUIDE.en.md` 这两份文件。这份教程随 GitHub 仓库 `main` 分支的文档更新提供；下载旧安装包后，请以 GitHub 网页上的这一页为准（打开项目主页也能看到最新 README 里的教程入口）。安装包里只要直接能看到 `package.json` 和 `index.js`，就能按第 3 节安装，不需要教程文件在包内。

> DSH 的界面文字可能是中文或英文，本文会尽量同时写出两种名称。不同 DSH 版本的按钮位置可能稍有不同，找同名按钮即可。

---

## 1. 安装前准备

### 1.1 检查清单

| 项目 | 要求 | 说明 |
|---|---|---|
| 操作系统 | Windows 10 或 Windows 11（64 位） | 插件通过 `AfterFX.exe` 和 Windows 自带脚本组件工作；**不支持 macOS** |
| DSH | **0.3.0-rc.1** 是 v0.38.1 的实测版本 | `package.json` 的 `engines.dsh` 允许 `^0.2.0-rc.2 \|\| ^0.3.0-rc.1`；0.2.x 属于声明范围，但本版没有重测 |
| Adobe After Effects | **2026（26.5x89 zh_CN）** 是实测版本 | 更早的 2024 / 2025 版本没有在本版重测，请优先使用 2026 |
| Adobe Illustrator | **可选**，2026（30.8.1）实测 | 只有“对象级拆层”工具 `ae_split_layers` 需要它；其余 71 个工具不依赖 Illustrator |
| 网络 | 下载安装包时需要 | 插件启动和运行 AE 本地功能不需要联网 |

**不需要单独安装的东西**：Node.js、npm、Git、Python。插件的宿主依赖（`@deepseek-ai/dsh-tools` 和 `@deepseek-ai/schemastery`）由 **DSH 自带**，不会也不能另外下载；安装包中不包含这些依赖。

> 关于 Node.js：`package.json` 写了 `engines.node >= 22.12.0`，这是给**从源码运行测试的开发者**用的。普通用户按本教程安装不需要安装 Node.js。

### 1.2 确认 DSH 版本

1. 正常启动 DSH，打开一个会话。
2. 在输入框里问：`你现在运行的 DSH 运行时版本是多少？`
3. 本版在 **0.3.0-rc.1** 上实测。可接受的声明范围是 `^0.2.0-rc.2 || ^0.3.0-rc.1`：
   - 低于 `0.2.0-rc.2` 或达到 `0.4.0` 及以上的 DSH：插件会被版本检查拒绝加载，请先升级或换成受支持的 DSH；
   - `0.2.x` 虽然在声明范围内，但 v0.38.1 没有重新测试，遇到问题请换 0.3.0-rc.1 对照排查。
4. 不要通过修改插件 `package.json` 的版本范围来“绕过”检查——那样出的问题无法保证能修。

### 1.3 确认 After Effects 版本

1. 从“开始”菜单或桌面打开 Adobe After Effects。
2. 打开菜单 **帮助 → 关于 After Effects**（英文：Help → About After Effects），确认版本是 **2026**（我们实测的是 26.5x89 zh_CN）。
3. 确认 AE 能正常进入编辑界面，没有一直停在登录、授权或序列号提示上。如果有这类提示，请先在 AE 中处理掉。
4. 如果电脑里同时装了多个 AE，插件会优先使用版本号最高的那个；安装前最好只保留 2026。

### 1.4 Illustrator（可选，仅拆层时需要）

- 不做对象级拆层：**不用装 Illustrator**，装好 DSH 和 AE 就能用其余 71 个工具。
- 要做“把一个 AI 文件里的每个图形对象拆成独立图层”的对象级拆层：需要安装 **Adobe Illustrator 2026（实测 30.8.1）**，并至少能手动启动一次。
- Illustrator 第一次被调用可能要冷启动 30–60 秒；期间的“没有反应”可能是正常的。

### 1.5 打开 AE 的脚本权限

不设置这一项，很多工具会看起来执行了但文件没有生成。

1. 打开 After Effects。
2. 打开菜单 **编辑 → 首选项 → 脚本和表达式**（英文：Edit → Preferences → Scripting & Expressions）。
3. 勾选 **允许脚本写入文件和访问网络**（英文：Allow Scripts to Write Files and Access Network）。
4. 点 **确定**（OK）。
5. 如果 AE 已经开着，**关闭 AE 再重新打开一次**，让设置生效。

### 1.6 运行环境与依赖由谁提供

- 你不需要安装 Git / Node.js / Python；下面这些存在就可以开始：
  - DSH 本身；
  - AE 2026（或你愿意自行尝试的较旧版本）；
  - 可选的 Illustrator 2026。
- 插件声明了两个 **peerDependencies**（对等依赖）：
  - `@deepseek-ai/dsh-tools`（范围 `^0.1.0-rc.6 || ^0.2.0-rc.2 || ^0.2.1-alpha.1 || ^0.3.0-rc.1`）
  - `@deepseek-ai/schemastery`（范围 `^3.18.1 || ^3.18.5-alpha.1`）
  两者都标记为 optional，**由 DSH 安装内置提供，不随插件安装包分发**。实测的 DSH 0.3.0-rc.1 提供的是 `dsh-tools` 0.3.0-rc.3 和 `schemastery` 3.20.1；详见仓库里的 [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)。
- 插件会把连接状态、日志和 `.aep` 备份放在 `%USERPROFILE%\.dsh-ae\`（例如 `C:\Users\你的用户名\.dsh-ae\`）。你不用提前创建它，第一次启动插件时会自动建立。

---

## 2. 下载插件

### 2.1 推荐方式：从 GitHub Release 下载 v0.38.1 安装包

1. 打开浏览器，进入项目主页：<https://github.com/WuTong0103/dsh-ae-studio>。
2. 在页面右侧（或页面顶部附近的版本区）点击 **Releases**，再点 **v0.38.1**。
   也可以直接打开：<https://github.com/WuTong0103/dsh-ae-studio/releases/tag/v0.38.1>。
3. 向下滚动到 **Assets**（资产）区域，下载下面两个文件到同一个文件夹（例如“下载” / `Downloads`）：
   - **`dsh-ae-studio-0.38.1.tgz`** —— 插件安装包，大小 **213,394 字节**；
   - **`dsh-ae-studio-0.38.1.tgz.sha256`** —— 校验值文件，内容应包含上表里那串哈希。
4. 不要把 “Source code (zip)” / “Source code (tar.gz)” 当成安装包——那只是源码备份（见 2.4）。

### 2.2 校验 SHA-256（推荐做，用的是 Windows 自带功能）

SHA-256 可以理解为文件的“指纹”：内容只要变了一个字节，指纹就会完全不同。比对一致说明下载完整、没被替换。

**用 Windows 自带的 PowerShell：**

1. 按 **Win** 键，输入 `PowerShell`，打开 **Windows PowerShell**（不需要管理员权限）。
2. 复制下面两行，粘贴到窗口中，按回车（如果你的文件在别的文件夹，把第一行改成你的文件夹路径）：

   ```powershell
   cd "$env:USERPROFILE\Downloads"
   Get-FileHash .\dsh-ae-studio-0.38.1.tgz -Algorithm SHA256
   ```

3. 输出里 **Hash / 哈希** 后面那串字符应该与下面完全一致（大小写不影响）：

   ```text
   E486B3DA4D3C1DC3D0BD0E36F161BDE9A76FF99349BA14CBFEC81EF1F85910CD
   ```

4. 也可以打开下载下来的 `.sha256` 文件（用记事本），里面是同一串哈希和文件名。
5. **对不上时不要安装**：删掉下载的文件，重新从 Release 页面下载一次；仍对不上就停下来，在 GitHub Issues 里问。

> 如果你已经装了 7-Zip：右键 `dsh-ae-studio-0.38.1.tgz` → **7-Zip → CRC SHA → SHA-256**，也可以看到同样的哈希。

### 2.3 解压 `.tgz` 安装包

Windows 的文件管理器通常不能直接打开 `.tgz`。任选一种方式：

**方式 A：7-Zip（图形界面，推荐）**

1. 从 7-Zip 官网 <https://www.7-zip.org/> 下载安装（如果已安装可跳过）。
2. 右键 `dsh-ae-studio-0.38.1.tgz` → **7-Zip → 解压到当前文件夹（Extract Here）**。这一步得到一个 `.tar` 文件（例如 `dsh-ae-studio-0.38.1.tar`）。
3. 右键这个 `.tar` 文件 → **7-Zip → 解压到当前文件夹（Extract Here）**。这次会得到一个名为 **`package`** 的文件夹。
4. 把 `package` 重命名为 **`dsh-ae-studio-0.38.1`**（方便以后认版本，名字本身不影响功能）。

**方式 B：Windows 自带的 `tar` 命令**

在 PowerShell 里（文件夹按实际路径替换）：

```powershell
cd "$env:USERPROFILE\Downloads"
tar -xf .\dsh-ae-studio-0.38.1.tgz
```

执行后会多出一个 `package` 文件夹，同样建议重命名为 `dsh-ae-studio-0.38.1`。

解压完成后应该能看到（见第 3 节的完整目录结构）：

```text
dsh-ae-studio-0.38.1\package.json
dsh-ae-studio-0.38.1\index.js
```

### 2.4 备选方式：从 GitHub 下载源码 ZIP

如果实在无法解压 `.tgz`，可以用源码 ZIP：

1. 在项目主页点击绿色的 **Code** 按钮 → **Download ZIP**，得到 `dsh-ae-studio-main.zip`。
   - 或者：在 v0.38.1 Release 页面的 Assets 下方点 **Source code (zip)**，那是 v0.38.1 标签对应的源码。
2. 右键 ZIP → **全部解压缩 / Extract All**，得到顶层文件夹（主页下载的通常叫 `dsh-ae-studio-main`，Release 的源码 ZIP 名字里带版本号）。
3. 打开这个文件夹，确认里面直接看到 `package.json`、`index.js`、`lib` 等——然后和 2.1 的安装包一样，在 DSH 里添加这个文件夹。

**注意**：主页 Code → Download ZIP 跟随的是 `main` 最新代码（可能比 v0.38.1 更新），没有 Release 的 SHA-256 校验；要精确安装 v0.38.1 并核对哈希，请用 2.1 的 Release 安装包。

### 2.5 普通用户应该选哪一种？

| 方式 | 适合 | 有 SHA-256 | 说明 |
|---|---|---|---|
| **Release 的 `dsh-ae-studio-0.38.1.tgz`**（推荐） | 所有人 | 有 | 官方发布版本，教程按它编写 |
| Release 页的 Source code (zip) | 解压 `.tgz` 有困难时 | 无 | 对应 v0.38.1 标签的源码 |
| 主页 Code → Download ZIP | 想试用最新代码的进阶用户 | 无 | 可能是比 v0.38.1 更新的 main 代码 |

---

## 3. 安装插件到 DSH

### 3.1 正确的目录结构

在 DSH 里选择的文件夹必须**直接包含** `package.json`。解压后的结构应类似：

```text
dsh-ae-studio-0.38.1\              ← 在“选择文件夹”窗口里选中这一层
├─ package.json                     ← 关键：它在第一层
├─ index.js
├─ cordis.patch.yml
├─ lib\
├─ skills\
├─ locale\
├─ docs\
│  ├─ DETAIL.md
│  ├─ TOOLS.md
│  ├─ PLUGIN-BRIEF.md
│  ├─ releases\                     （v0.38.0 / v0.38.1 的发布说明）
│  ├─ release-audit\                （发布审计报告）
│  └─ ...
├─ scripts\
├─ README.md
├─ README.en.md
├─ INSTALL.md
├─ CHANGELOG.md
├─ PROVENANCE.md
├─ THIRD-PARTY-NOTICES.md
├─ LICENSE
└─ icon.svg
```

也就是说：打开你选中的文件夹，第一眼就应该看到 `package.json` 和 `index.js`，以及 `lib`、`skills` 等子文件夹。**v0.38.1 的 Release 安装包里没有 `INSTALL-GUIDE.zh.md` / `INSTALL-GUIDE.en.md`**——它们是发布后在 GitHub 上新增的文档，这不影响安装；只要 `package.json` 在第一层即可。

### 3.2 操作步骤

1. 打开 **DSH**。
2. 点击 **Plugins**（插件）。
3. 点击 **Add plugin**（添加插件）。
4. 在弹出的文件夹选择窗口中，找到你解压的位置（例如“下载”文件夹），**单击选中 `dsh-ae-studio-0.38.1` 这个文件夹**（或者源码 ZIP 解压出的 `dsh-ae-studio-main`），让它成为被选中的目录。
   - 先确认选择框里显示的是那个文件夹本身，而不是它里面的 `lib`、`docs`，也不是只包含 `package` 的上一层。
5. 确认/选择该文件夹，等待 DSH 完成安装。
6. 插件列表里可能显示它的中文名 **After Effects 工作室**（英文界面可能显示 **After Effects studio**）；它的包名是 `dsh-ae-studio`。这属于同一个插件。
7. **新开一个 DSH 会话**（旧会话不会自动获得新工具）。多数情况下安装后第一次验证就能看到工具；没有的话关掉旧会话、重新打开 DSH 再新建会话。

> 进阶用户也可以让 DSH 代理帮你调用 `plugin_manager` 工具：`action` 填 `install_bundle`，`target` 填上面那个文件夹的完整路径。普通用户用 Plugins → Add plugin 即可。

### 3.3 选错目录时的常见表现

| 常见错误目录 | 为什么不对 |
|---|---|
| `Downloads\dsh-ae-studio-0.38.1\`（里面只有一个 `package` 文件夹） | `package.json` 还在下一层。应该选里面的 `package`（或重命名后的 `dsh-ae-studio-0.38.1`） |
| `...\package\lib`、`...\package\docs`、`...\package\skills` | 选了子文件夹，`package.json` 不在里面 |
| `dsh-ae-studio-0.38.1.tgz` 本身 | 那是一个压缩文件，必须先解压成文件夹 |
| `Downloads\`、桌面、`C:\` | 选了插件外面的普通目录 |
| `...\dsh-ae-studio-main\dsh-ae-studio-main\` | 解压工具多套了一层同名文件夹——要往下走一层，直到看到 `package.json` |

如果选错了，通常 DSH 会提示找不到包清单/不是插件。回到 Plugins 列表，移除刚才添加失败或错误的那一项，再 **Add plugin** 重新选正确的那一层即可。

---

## 4. AE 配置与连接检查

如果第 1.5 节已经设置过脚本权限，可以直接看 4.2。

### 4.1 允许 AE 脚本写文件和访问网络

1. 打开 After Effects。
2. **编辑 → 首选项 → 脚本和表达式**（英文：Edit → Preferences → Scripting & Expressions）。
3. 勾选 **允许脚本写入文件和访问网络**（Allow Scripts to Write Files and Access Network），点 **确定**。
4. 关闭并重新打开 AE。这个设置没开的话，预览图、工程备份等文件可能看起来“成功”却没有生成。

### 4.2 检查 AE 能否正常启动

1. 先从桌面或开始菜单手动打开一次 After Effects。
2. 能正常看到欢迎页或新工程窗口，就说明安装本身没问题。
3. 如果已经打开了正在编辑的工程，**先保存你的工作**；接下来插件可能会在你当前的 AE 上操作。
4. 此时 AE 可以开着，也可以关着——两种都可以让插件启动或连接 AE。

### 4.3 检查 Bridge 是否连上

“Bridge（桥）”是 DSH 插件与 AE 之间的文件通信通道，状态可以从工具返回里看出来：

- 新装好插件、还没让 AE 启动时，`ae_status` 里 `available` 为 `false`、`bridge.alive` 为 `false` 是正常的；
- 调用 `ae_launch`（见第 5 节）之后再看 `ae_status`，应该看到 **`available: true`** 和 **`bridge.alive: true`**；
- 第一次 `ae_launch` 可能花 30–90 秒，因为要等 AE 启动并注入脚本。

---

## 5. 首次启动与验证

以下操作全部是在 **DSH 的对话框里输入一句话**，让 DSH 去调用对应工具，不需要你自己敲命令。

### 5.1 新开一个 DSH 会话

安装完成后请点击 **New session / 新会话**。旧会话的工具清单是打开会话时就定下的，不会自动更新。

### 5.2 检查 72 个 `ae_*` 工具

在输入框发送类似这样的一句话：

> 请列出你当前可调用的 `ae_*` 工具，并告诉我一共有多少个。

正常应该有 **72 个**。如果是旧数字（例如 70 个）或不到 72 个，见第 6 节。

### 5.3 检查 `ae-studio` 技能

发送：

> 请列出当前可用的技能，确认里面有没有 `ae-studio`。

应有 `ae-studio` 技能；它会告诉 DSH 如何拆层、处理音频和验证交付。

### 5.4 执行 `ae_status`

发送：

> 请调用 `ae_status` 工具，把结果里和版本、桥状态有关的字段告诉我。

重点看：

- `plugin.version` 应为 **`0.38.1`**；
- `runtime.version` 是找到的 After Effects 版本（应为 2026 / 26.5x89）；
- 还没启动时 `available: false`、`bridge.alive: false` 正常。

### 5.5 执行 `ae_launch`

发送：

> 请调用 `ae_launch` 工具启动 After Effects 并连接桥。只调用一次，等它返回结果。

第一次可能要等 **30–90 秒**。如果 AE 已经开着但没有连接，插件会注入到当前 AE，不会重启它。期间不要再手动改 AE 窗口里的内容。

如果你看到 AE 弹出 **“崩溃修复选项 / Crash Recovery”** 对话框，请点 **继续 / Continue**，**不要选“安全模式 / Safe Mode”**——安全模式不加载脚本，桥会起不来。

### 5.6 确认 `bridge.alive = true`

`ae_launch` 返回后，再发送一次：

> 请再调用 `ae_status`，确认 `available` 和 `bridge.alive` 的值。

期望看到 `available: true`、`bridge.alive: true`（可能还有 pid、bridgeDir 等字段）；`plugin.version` 仍是 `0.38.1`。出现这两个 `true` 就说明插件已经成功接管 AE。

### 5.7 做一次安全的基础测试

先**保存好你正在编辑的工程**，然后发送下面这段（可整段复制）：

```text
请用 `ae-studio` 做一次最小冒烟测试，只在临时合成里完成：
1）新建一个名为 `AEStudioTest` 的合成，640×360、2 秒、25 fps；
2）在里面加一个纯色层和一行文字；
3）用 `ae_preview` 导出一帧到 `临时\ae-studio-test.png`，告诉我返回结果和文件路径；
4）完成后删除这个临时合成，不要保存，不要修改我现有的工程。
```

成功的标志是：DSH 报告预览已生成，并且你能在 DSH 工作区的 `临时\ae-studio-test.png` 看到一张带文字的图片（也可以在对话框里请 DSH 显示预览）。如果这里报错，把报错原文发在对话里让 DSH 帮忙看，或看第 6 节。

测试完如果不再使用 AE，可以对 DSH 说：

> 请调用 `ae_quit`，`save` 设为 `false`，关闭测试用的 AE。

---

## 6. 常见故障排查

遇到问题先把**完整报错原文**和 `ae_status` 的返回留在对话里。多数问题都是下面几种。

### 6.1 插件没有出现在 Plugins 列表

- 插件在 DSH 里显示的名字可能是 **After Effects 工作室**（英文：After Effects studio），不是 `dsh-ae-studio`。先按这个名字找。
- 确认你在 **Plugins → Add plugin** 完成了安装，并且目录里有 `package.json`（见 3.1）。
- 退出 DSH 再打开（或至少新开一个会话）看看列表。
- 如果 DSH 版本不在支持范围（见 1.2），插件会被拒绝加载；升级 DSH 后再试。
- 仍然没有：把 DSH 启动时的提示或报错截图/原文留好，到项目 Issues 提问。

### 6.2 工具数量不对（不是 72 个）

- **必须新开会话**。旧会话的工具清单在开会话时就固定了，升级/重装后也要新会话。
- 看 `ae_status` 的 `plugin.version` 是否为 0.38.1；不是的话说明加载的仍是旧版本或旧目录。
- 检查 Plugins 列表里是否有两份 `dsh-ae-studio`（例如之前装过又装一次）——移除多余的，只保留一个，然后开新会话。
- 如果只有 70 个左右，确认 DSH 版本是否在 `engines.dsh` 范围里、DSH 是否完整加载了插件（可让 DSH 检查插件状态）。

### 6.3 AE 无法启动

- 先手动打开 AE 2026，确认它本身能启动。如果 AE 提示登录、许可或序列号，请先在 AE 里处理。
- 确认 AE 已安装完整；如果安装在非默认位置，DSH 自动探测可能找不到。让 DSH 助手调用 `ae_status` 看 `runtime` 是否为 null；如果是，告诉助手你的 `AfterFX.exe` 完整路径，让它设置 `aeExecutable` 配置。
- 如果上次 AE 是崩溃/被强杀的，重启时点 **继续 / Continue**，不要点安全模式。
- 不要连续多次点 `ae_launch`；第一次启动可能要 30–90 秒，等它返回。

### 6.4 Bridge 连接失败（`bridge.alive` 始终是 false）

- 刚安装、还没 `ae_launch` 时 `available: false` 是正常的，不是故障。
- 调用 `ae_launch` 后等它返回，再调用一次 `ae_status`；第一次启动较慢。
- 看 AE 窗口是不是停在一个对话框上（脚本报错、登录、崩溃修复、保存确认）。这些都会让桥停摆，需要人工点掉。可用 `ae_rescue` 抢救工程，而不是强杀 AE。
- 重新启动：先在 DSH 对话里调用 `ae_quit`（`save:false` 或先保存），再 `ae_launch`。
- 有多个 DSH 窗口同时操作 AE 时，只有持有桥的会话能操作；关掉多余窗口，或让 DSH 用 `ae_launch` 的 `takeover: true` 接管。
- 仍失败：让 DSH 调用 `ae_logs`（只看最近几条）把错误原文发出来。

### 6.5 权限设置看起来没有生效

- 重新打开 **编辑 → 首选项 → 脚本和表达式**，确认 **允许脚本写入文件和访问网络** 已勾选，点确定后**重启 AE**。
- 典型现象：`ae_preview` 或 `ae_save` 返回成功，但文件没有出现。
- 修改设置后连接还是老状态的话：先 `ae_quit`，再 `ae_launch`，最后 `ae_status`。

### 6.6 插件目录选错

- 报错通常是“找不到 package.json”“不是有效的包”之类。对照 3.1：你选中的那一层里必须直接有 `package.json` 和 `index.js`。
- 在 Plugins 里移除刚才那一项，再 **Add plugin**，这次选到正确的一层。
- 解压 `.tgz` 要解两次（`.tgz` → `.tar` → `package`）；只解一次或只选上半层都会选错。

### 6.7 DSH 版本不兼容

- v0.38.1 的 `engines.dsh` 是 `^0.2.0-rc.2 || ^0.3.0-rc.1`。DSH 太旧或到了 0.4.0 以上时，插件会被跳过、提示不兼容。
- 升级 DSH 到 **0.3.0-rc.1**（本版实测）或受支持的 `0.3.x`；0.2.x 在声明范围但未在本版重测。
- **不要自己改 `package.json` 的版本号或 `engines` 来绕过检查**——这会让问题和许可证/兼容性判断都失去意义。

### 6.8 Illustrator 相关功能不可用

- 只有 `ae_split_layers`（对象级拆层）需要 Illustrator；其余 71 个工具照常可用。
- 确认安装了 **Adobe Illustrator 2026**（实测 30.8.1），并能手动打开一次。
- 第一次调用 Illustrator 可能要等 30–60 秒，不要重复点击。
- Illustrator 的登录/授权/保存提示弹窗也会阻塞。处理掉弹窗后再试。
- 若 DSH 提示找不到 Illustrator：把报错原文发给助手，可能需要设置 `DSH_AI_ROOT` 或更新；也可以先使用其他不需要 Illustrator 的工具。

---

## 7. 卸载、备份、升级与回退

### 7.1 卸载插件

**图形界面：**

1. 打开 DSH → **Plugins**。
2. 找到 **After Effects 工作室** / **dsh-ae-studio**。
3. 点击该项的 **Remove / Uninstall**，确认移除，然后新开一个会话。

如果找不到卸载按钮，可以在 DSH 对话框里说：

> 请调用 `plugin_manager` 工具，`action` 设为 `remove_bundle`，`target` 设为 `dsh-ae-studio`。

卸载只解除 DSH 对插件的加载，不会自动删除：

- 你下载并解压的插件文件夹（不需要了就手动删掉它）；
- `%USERPROFILE%\.dsh-ae\`（日志、桥状态、`.aep` 备份）。

如果确定不再使用、要清掉所有数据，先在资源管理器地址栏输入 `%USERPROFILE%\.dsh-ae` 确认没有你要留的工程备份，再手动删除该文件夹。**不要为了“卸载干净”去删除你的 AE 工程文件。**

### 7.2 备份配置

- 如果你从没改过任何设置：默认配置不需要备份，直接升级即可。
- 如果你改过配置（例如在 DSH 的配置文件里设置了 `aeExecutable`、`stateDir`）：先把配置内容另存一份。
- 插件的数据都在 `%USERPROFILE%\.dsh-ae\`（如果改过 `stateDir`，以你设置的目录为准）。要保留备份：关闭 DSH 和 AE，复制整个文件夹到别处（如 U 盘或其他磁盘）。
- 你之前的 `.aep` 工程文件在它们原本的位置，和插件升级无关；升级前照常保存好工程即可。

### 7.3 升级到新版本

1. 从 GitHub Releases 下载新版本的 `.tgz` 和 `.sha256`。
2. 按 2.2 的方法校验新包的 SHA-256，按 2.3 解压到新文件夹（不要覆盖旧文件夹），记下新版本号。
3. 打开 DSH → **Plugins** → 先 **移除** 旧的 `dsh-ae-studio`。
4. 点 **Add plugin** → 选择**新版本**解压出来的文件夹（下一层能看到 `package.json`）。
5. **新开一个 DSH 会话**（旧的工具清单不会变）。
6. 对 DSH 说：“请调用 `ae_status`，确认 `plugin.version` 是新版本号”；再 `ae_launch` → `ae_status` 确认 `bridge.alive: true`。
7. 确认正常后，可以删掉旧版本的文件夹，避免以后选错。

> 如果升级前 AE 已经开着：新版本第一次 `ae_launch` 会重新生成 bootstrap，旧连接会自动作废；有未保存工程请先保存。

### 7.4 避免旧版本残留

- 不要直接把新文件覆盖到正在使用的旧文件夹；解压到**新文件夹**再安装。
- 不要同时装两份 `dsh-ae-studio`：先 Remove 旧的，再 Add 新的。
- 每次升级/重装后都开**新会话**——旧会话仍然记得旧工具数。
- 用 `ae_status` 的 `plugin.version` 核实实际加载的版本，而不是看文件夹名。
- 确认新版可用后，删掉旧的解压文件夹，防止下次选错。

### 7.5 回退到以前的版本

1. 在 GitHub 的 **Releases** 页面（<https://github.com/WuTong0103/dsh-ae-studio/releases>）找到你要回退的旧版本，例如 v0.38.0。
2. 下载那个 Release 的 `.tgz` 与 `.sha256`（v0.38.0 的安装包 SHA-256 是 `e776fce62cfe761cfc42dc8d75590505f4fe52aca8609942df02756ff8dd6d7f`）。
3. 校验哈希、解压到单独的文件夹（例如 `dsh-ae-studio-0.38.0`）。
4. DSH → Plugins → 移除当前的 `dsh-ae-studio` → Add plugin → 选旧版本文件夹。
5. 新开会话，`ae_status` 的 `plugin.version` 应该显示旧版本号；还需要重新 `ae_launch` 一次。
6. 之前用新版保存的 `.aep` 工程通常仍可在旧版插件里打开；但旧版插件不支持新版新增的配置/功能时可能报错，建议先保留一份备份。

---

## 8. 获取帮助

- 问题反馈：<https://github.com/WuTong0103/dsh-ae-studio/issues>
- 提问时请附上：
  1. DSH 运行时版本（如 0.3.0-rc.1）；
  2. After Effects / Illustrator 的版本与界面语言（帮助 → 关于）；
  3. 插件版本（`ae_status` 的 `plugin.version`，应为 `0.38.1`）；
  4. 完整的报错原文或截图；
  5. 你做过哪些步骤（安装了哪个文件、选了哪个文件夹）。
- **不要**把密码、API Key、token 或 DSH 配置文件里的敏感内容贴到 Issue 里。

---

## 9. 最后的检查清单

- [ ] DSH 版本在支持范围（本版实测 0.3.0-rc.1）
- [ ] AE 2026 能正常打开；已勾选“允许脚本写入文件和访问网络”并重启 AE
- [ ] 从 Release 下载了 `dsh-ae-studio-0.38.1.tgz`，SHA-256 为 `e486b3da…f85910cd`
- [ ] 解压后选中的文件夹**第一层**就有 `package.json`，并已在 Plugins → Add plugin 添加
- [ ] 已**新开一个 DSH 会话**
- [ ] 能看到 **72 个** `ae_*` 工具和 `ae-studio` 技能
- [ ] `ae_status` 的 `plugin.version` 是 `0.38.1`
- [ ] `ae_launch` 后 `ae_status` 的 `available` 和 `bridge.alive` 都为 `true`
- [ ] 最小冒烟测试成功生成预览图
