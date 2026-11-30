# CI 与发布说明

[返回 README](./README.md) · [English](./CI.en.md)

## WinUI Release 构建

使用 [WinUI 工作流](./.github/workflows/winui-release.yml)。手动运行仅上传保留 7 天的 Windows x64 构建产物；推送 `v<版本>` 标签则在构建与校验通过后创建 GitHub Release，上传便携 ZIP 和 SHA-256 校验文件。

发版前将 `package.json`、`package-lock.json`（顶层和根包条目）及 WinUI 项目文件的版本改为同一个 `x.y.z`，把提交推送到 `main`，再为该提交推送匹配的 `vx.y.z` 标签。工作流不会创建或移动标签。

本地复现需要 Windows x64、.NET 10 SDK、Node.js 22 与 npm；运行桌面程序还需要 Edge WebView2 运行时。

在仓库根目录运行：

```powershell
npm --prefix LOLModelViewer.Webui ci
npm --prefix LOLModelViewer.Webui test
npm --prefix LOLModelViewer.Webui run build
./.github/scripts/package-winui.ps1
```

ZIP 和校验文件输出到 `artifacts/`。完整解压 ZIP 后运行 `LOLModelViewer.Winui.exe`。若提示缺少预览界面，检查 `LOLModelViewer.Webui/dist/index.html` 是否已生成。构建产物不包含游戏资源。

## GitHub Pages 部署

[WebUI 工作流](./.github/workflows/webui-page.yml) 在推送到 `main` 时触发，也可在仓库的 Actions 页手动运行。它使用 Node.js 22，依次执行 `npm ci`、`npm test`、`npm run build`，再把生成的 `dist` 发布到 [GitHub Pages](https://vincentzyuapps.github.io/LOLModelViewer/)。

部署失败时，先在 Actions 查看失败的是构建还是发布步骤。若测试或构建失败，可在本地重跑对应的 npm 命令；若只有部署失败，检查仓库的 Pages 发布源是否为 GitHub Actions。

此流程只部署静态 WebUI，不构建 WinUI、不创建版本标签，也不发布 GitHub Release。
