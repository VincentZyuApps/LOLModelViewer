# ⚔️ LOL Model Viewer

<p align="center">
  <img src="LOLModelViewer.Webui/public/brand/helm-transparent.png" alt="LOL Model Viewer 标志" width="150">
</p>

在本机预览《英雄联盟》的英雄模型、皮肤、贴图和原画。WebUI 与 WinUI 共用资源解析和 3D 渲染代码，只读取用户主动选择的客户端目录，不需要运行游戏。

> [!TIP]
> 目前重点适配和验证英雄联盟国服（WeGame），因为作者只玩国服。国际服可以尝试，但兼容性尚未全面验证。

## ✨ 主要功能

- 按中英文名称搜索英雄；本地语言资源可用时，显示英雄称号和皮肤名称。
- 在贴图、白模、线框之间切换，或用「三栏左右 / 三栏上下」同步对比三种效果。
- 查看本地原画；展开「模型信息」可查看顶点数、三角面数、贴图和读取提示。
- 记住最近一次成功加载的客户端目录，支持启动时尝试恢复，也可手动重试。
- 两端均支持跟随系统、浅色和深色主题，界面文字使用 Cinzel 和 Noto Serif SC。WinUI 保留原生控件，系统标题栏随主题切换。

## 🖼️ 界面预览

### 🌐 WebUI

![WebUI 界面预览](docs/images/preview/preview.webui.png)

### 🪟 WinUI

![WinUI 界面预览](docs/images/preview/preview.winui.png)

## 🚀 快速上手

两种用法，任选一种，都不需要本地编译：

- **在线使用**：用 Chrome 或 Edge 打开 [在线 WebUI](https://vincentzyuapps.github.io/LOLModelViewer/)，不需要安装任何东西。
- **桌面版**：到 [GitHub Releases](https://github.com/VincentZyuApps/LOLModelViewer/releases) 下载 Windows x64 便携版压缩包，**完整解压**后运行 `LOLModelViewer.Winui.exe`。需要 Windows 10 2004 或更新版本（x64）和 Edge WebView2 运行时。

进入界面后：

1. 点击「选择客户端目录」，选含有 `Game\DATA\FINAL\Champions` 的**游戏安装根目录**，不要选 WeGame 或 Riot 启动器目录。

   作者本机的安装路径示例（请按实际安装位置选择）：

   - 国服（WeGame）：`G:\WeGameApps\lol`
   - 国际服（Riot）：`G:\GGames\Riot Games\League of Legends`
2. 从左侧选择英雄，再在视口上方切换皮肤和显示模式。有本地原画时，「原画」按钮会启用。

也可以直接选 `Champions` 目录预览模型，但这样无法索引目录外的皮肤名称和原画。WebUI 若提示重新授权，点击「恢复上次客户端」即可重试。

| 视口操作 | 鼠标 |
| --- | --- |
| 旋转 | 按住中键拖动 |
| 平移 | 左键拖动，或按住 `Shift` 和中键拖动 |
| 缩放 | 滚轮 |
| 回到默认视角 | 点击「重置视角」 |

三栏共用相机，操作任一栏都会同步更新另外两栏。

## 🛠️ 本地开发：WebUI

在线版无需安装 Node.js。从源码运行需要 Node.js 20.19+（20.x）或 22.12+，以及 npm：

```powershell
git clone https://github.com/VincentZyuApps/LOLModelViewer.git
Set-Location lol-model-viewer
npm --prefix LOLModelViewer.Webui ci
npm --prefix LOLModelViewer.Webui run dev
```

打开 <http://127.0.0.1:20091/>。推荐 Chrome 或 Edge：目录记忆和恢复依赖浏览器的目录授权接口，3D 预览需要 WebGL 2。

## 🛠️ 本地开发：WinUI

从源码构建需要 .NET 10 SDK，以及上文的 Node.js 和 npm。

WinUI 用原生控件承载英雄列表、工具栏和详情面板，只有模型与原画视口使用 WebView2；而这个视口加载的正是 WebUI 的构建产物 `LOLModelViewer.Webui/dist`。所以必须先让 npm 把前端构建出来，再构建 WinUI——这也是这里会出现 npm 命令的原因，跳过它 WinUI 项目会直接报错提示缺少 `dist`：

```powershell
npm --prefix LOLModelViewer.Webui ci         # 按 lockfile 安装 WebUI 依赖
npm --prefix LOLModelViewer.Webui run build  # 生成 WinUI 内嵌的 WebUI 构建产物
dotnet run --project LOLModelViewer.Winui -p:Platform=x64
```

前端产物随应用一同打包，通过虚拟主机名注入 WebView2，不启动本地 HTTP 服务，也不依赖 GitHub Pages。

## 🧩 技术栈与依赖

每张表同时列出平台能力与直接依赖。包版本以 [package.json](LOLModelViewer.Webui/package.json) 和 [WinUI 项目文件](LOLModelViewer.Winui/LOLModelViewer.Winui.csproj) 为准，不展开传递依赖。

### 🌐 WebUI

| 徽章 | 技术或依赖 | 版本或兼容范围 | 用途 |
| --- | --- | --- | --- |
| ![JavaScript](https://img.shields.io/badge/JavaScript-ESM-F7DF1E?logo=javascript&logoColor=black) | JavaScript | ES Modules | 界面、资源索引和模型解析 |
| ![Node.js](https://img.shields.io/badge/Node.js-20%20%2F%2022%2B-339933?logo=nodedotjs&logoColor=white) | Node.js / `node:test` | `^20.19.0 \|\| >=22.12.0` | 本地构建与内置测试运行器 |
| ![WebGL](https://img.shields.io/badge/WebGL-2.0-990000?logo=webgl&logoColor=white) | WebGL | 2.0 | 浏览器与 WebView2 的 GPU 预览 |
| ![File System Access API](https://img.shields.io/badge/File%20System-Access%20API-4285F4?logo=googlechrome&logoColor=white) | File System Access API | 推荐 Chrome / Edge | 读取用户授权的本机目录并恢复目录句柄 |
| ![Three.js](https://img.shields.io/badge/Three.js-r187-000000?logo=threedotjs&logoColor=white) | `three` | `0.187.0` | 场景、材质、相机和同步三栏渲染 |
| ![Cinzel](https://img.shields.io/badge/Cinzel-Variable-B99A60) | `@fontsource-variable/cinzel` | `^5.3.0` | 独立 WebUI 的拉丁字母界面字体 |
| ![Noto Serif SC](https://img.shields.io/badge/Noto%20Serif%20SC-Variable-B99A60) | `@fontsource-variable/noto-serif-sc` | `^5.3.1` | 独立 WebUI 的中文界面字体 |
| ![fzstd](https://img.shields.io/badge/fzstd-Zstandard-4263EB) | `fzstd` | `0.1.1` | 解压 WAD 中使用 Zstandard 压缩的条目 |
| ![xxHash](https://img.shields.io/badge/xxHash-WASM-654FF0?logo=webassembly&logoColor=white) | `xxhash-wasm` | `1.1.0` | 计算 WAD 资源路径哈希 |
| ![Texture decoder](https://img.shields.io/badge/Texture%20decoder-WASM-654FF0?logo=webassembly&logoColor=white) | `texture2ddecoder-wasm` | `1.2.2` | 解码受支持的 BC1、BC3、BC5、BC7 贴图 |
| ![Vite](https://img.shields.io/badge/Vite-8.4.0-646CFF?logo=vite&logoColor=white) | `vite` | `8.4.0` | 本地开发服务器与静态站点构建 |

### 🪟 WinUI

| 徽章 | 技术或依赖 | 版本或目标 | 用途 |
| --- | --- | --- | --- |
| ![.NET](https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet&logoColor=white) | C# / .NET | `.NET 10`、`win-x64` | 桌面窗口、原生目录选择与视口桥接 |
| ![WinUI](https://img.shields.io/badge/WinUI-3-0078D4) | WinUI 3 | Windows 10 2004 或更新版本 | Fluent 界面、随应用打包的字体与主题切换 |
| ![WebView2](https://img.shields.io/badge/WebView2-Edge%20Runtime-0078D4) | Edge WebView2 | 需安装 WebView2 运行时 | 在桌面窗口中运行共享的 Three.js / WebGL 2 视口 |
| ![Windows App SDK](https://img.shields.io/badge/Windows%20App%20SDK-2.4.0-0078D4) | `Microsoft.WindowsAppSDK` | `2.4.0` | WinUI 3 控件与 Windows 应用 API |

WinUI 项目未单独声明 NuGet 开发或测试包；共享逻辑的测试由 Node.js 内置的 `node:test` 运行。

## ⚙️ 构建与部署

- **WinUI**：提交信息含 `[build-action]` 时构建 Windows x64 便携包；`main` 上含 `[build-release]` 时构建并发布 GitHub Release。
- **WebUI**：`main` 上提交信息含 `[pub-page]` 时部署到 GitHub Pages；在 Actions 页手动运行该工作流不需要触发词。

构建命令、触发条件与排查方法见 [CI 与发布说明](./.github/docs/ci.md) · [English](./.github/docs/ci.en.md)。

## ❓ 常见问题

- **提示找不到英雄资源**：检查所选目录下是否有 `Game\DATA\FINAL\Champions`，以及其中是否有 `*.wad.client` 文件。
- **只有皮肤编号或没有原画**：先尝试重新选择完整的游戏安装根目录。语言包、原画缺失或当前版本不兼容时，仍可能只显示编号或模型。
- **提示无法启动 WebGL 2**：检查 Chrome 或 Edge 的图形加速设置；WinUI 也需要系统能运行 WebView2 和 WebGL 2。

## ⚖️ 使用边界与声明

- **用途**：本项目只做静态预览，不播放动画，不连接游戏进程，不修改客户端，也不提供素材导出或再分发功能。
- **本地读取**：游戏资源仅从用户选择的本机目录读取，不上传。GitHub Pages 托管的是查看器界面与运行依赖，不托管游戏资源。
- **分发边界**：仓库及发布产物不包含游戏二进制文件、资源包、模型、贴图、原画或音频。请仅使用自己有权访问的本机安装，不要把客户端文件提交到仓库或放进打包目录。

本项目是非官方工具，与 Riot Games 或腾讯没有隶属、赞助、认可或合作关系。《英雄联盟》的名称、商标及游戏资源归其各自权利人所有。使用本工具不代表取得游戏素材的发布或再分发许可；本说明不构成法律意见。

## 🙏 参考与致谢

文档结构和界面设计参考了同组织的 [Sky Model Viewer](https://github.com/VincentZyuApps/SkyModelViewerWinuiAndWebui)。两个项目的解析与渲染实现不同，依赖、构建和发布规则以各自仓库为准。
