# CI and Releases

[Back to README](./README.md) · [简体中文](./CI.md)

## WinUI Release Build

The [WinUI workflow](./.github/workflows/winui-release.yml) builds the portable Windows x64 app. A manual run uploads the build artifacts for seven days without publishing a release. Pushing a `v<version>` tag creates a GitHub Release after the build and checksum checks pass, with a portable ZIP and its SHA-256 checksum.

Before releasing, set the same `x.y.z` version in `package.json`, both root version entries in `package-lock.json`, and the WinUI project file. Push the commit to `main`, then push the matching `vx.y.z` tag for that commit. The workflow does not create or move tags.

To reproduce the build locally, install Node.js 22 with npm and the .NET 10 SDK on Windows x64. The app also requires the Edge WebView2 Runtime. Run these commands from the repository root:

```powershell
npm --prefix LOLModelViewer.Webui ci
npm --prefix LOLModelViewer.Webui test
npm --prefix LOLModelViewer.Webui run build
./.github/scripts/package-winui.ps1
```

The ZIP and checksum are written to `artifacts/`. Extract the entire ZIP before running `LOLModelViewer.Winui.exe`. If the build reports that the viewer is missing, check that `LOLModelViewer.Webui/dist/index.html` exists. The bundle does not include game assets.

## GitHub Pages Deployment

The [WebUI workflow](./.github/workflows/webui-page.yml) runs on pushes to `main` or manually from the Actions tab. It uses Node.js 22 to run `npm ci`, `npm test`, and `npm run build`, then deploys `dist` to [GitHub Pages](https://vincentzyuapps.github.io/LOLModelViewer/).

If deployment fails, check whether the build or deployment job failed. Re-run failed npm commands locally. For deployment-only failures, check that the Pages source is set to GitHub Actions.

This workflow only deploys the static WebUI; it does not build WinUI, create tags, or publish GitHub Releases.
