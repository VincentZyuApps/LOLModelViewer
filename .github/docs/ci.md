# 🚀 CI 与发布说明

[返回 README](../../README.md) · [English](./ci.en.md)

## 📦 WinUI Release 构建

使用 [WinUI 工作流](../workflows/winui-release.yml)。仅检查每次分支推送的最新提交信息（含标题与正文）；手动运行和推送标签都不会触发。

| 提交信息中的触发词 | 测试与构建 | Windows x64 Artifact | GitHub Release |
| --- | --- | --- | --- |
| `[build-action]` 或 `[build action]` | 是 | 上传，保留 7 天 | 否 |
| `[build-release]` 或 `[build release]` | 是，仅限 `main` | 上传，保留 7 天 | 创建 `vx.y.z` 标签和 Release，附便携 ZIP 和 EXE 安装包 |
| 无匹配触发词 | 跳过 | 不上传 | 否 |

触发词区分大小写，方括号不可省略。两类触发词同时出现时以发布为准；非 `main` 分支使用发布触发词会报错，不会开始构建。

发版前将 `package.json`、`package-lock.json`（顶层和根包条目）及 WinUI 项目文件的版本统一为 `x.y.z`。例如提交 `release: v0.1.1 [build-release]` 并推送到 `main`。工作流会在构建和校验通过后为该提交创建版本标签，不需要手动打标签，也不会移动已有标签。

发版前在 [更新日志](../../CHANGELOG.md) 新增对应的二级标题（例如 `## v0.2.3`）和面向用户的说明。Release 正文会引用这一节，并附上与上一版本的对比链接，以及完整提交信息（含正文和协作者署名）。没有对应章节时仍会发布完整提交记录。

本地复现需要 Windows x64、.NET 10 SDK、Node.js 22、npm 和 Inno Setup 6.7.4（将 `ISCC.exe` 加入 PATH，或向打包脚本传 `-InnoCompiler` 指定编译器路径）；运行桌面程序还需要 Edge WebView2 运行时。在仓库根目录执行：

```powershell
npm --prefix LOLModelViewer.Webui ci
npm --prefix LOLModelViewer.Webui test
npm --prefix LOLModelViewer.Webui run build
./.github/scripts/package-winui.ps1
```

便携 ZIP、EXE 安装包和 SHA-256 校验文件输出到 `artifacts/`。校验文件仅保留在 Actions Artifact，Release 附件可用 GitHub 的 `digest` 校验。首次安装可选择可写目录，覆盖升级沿用原目录并保留 WebView2 数据；安装向导默认勾选「创建桌面快捷方式」，也可取消；手动解压的旧 ZIP 不会被识别为已安装。完整解压 ZIP 后运行 `LOLModelViewer.Winui.exe`。若提示缺少预览界面，检查 `LOLModelViewer.Webui/dist/index.html` 是否已生成。构建产物不包含游戏资源。

## 🌐 GitHub Pages 部署

使用 [WebUI 工作流](../workflows/webui-page.yml)。与 WinUI 工作流一样，它只检查推送的最新提交信息（含标题与正文），需要触发词才会部署。

| 提交信息中的触发词 | 测试与构建 | 部署到 GitHub Pages |
| --- | --- | --- |
| `[pub-page]` 或 `[pub page]` | 是，仅限 `main` | 是 |
| 无匹配触发词 | 跳过 | 否 |

触发词区分大小写，方括号不可省略。在仓库的 Actions 页手动运行该工作流会直接部署，不需要触发词。

部署流程使用 Node.js 22，依次执行 `npm ci`、`npm test`、`npm run build`，再把生成的 `dist` 发布到 [GitHub Pages](https://vincentzyuapps.github.io/LOLModelViewer/)。例如提交 `docs: 更新说明 [pub-page]` 并推送到 `main`，即可刷新在线版。

部署失败时，先在 Actions 查看失败的是构建还是发布步骤。若测试或构建失败，可在本地重跑对应的 npm 命令；若只有部署失败，检查仓库的 Pages 发布源是否为 GitHub Actions，也可重跑失败的作业。

此流程只部署静态 WebUI，不构建 WinUI、不创建版本标签，也不发布 GitHub Release；发版提交如果没带 `[pub-page]`，不会顺带更新在线版。
