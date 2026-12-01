# 🚀 CI and Releases

[Back to README](../../README.md) · [简体中文](./ci.md)

## 📦 WinUI Release Build

The [WinUI workflow](../workflows/winui-release.yml) checks only the latest commit message (subject and body) of each branch push. Manual dispatch and tag pushes do not trigger it.

| Marker in commit message | Test and build | Windows x64 artifact | GitHub Release |
| --- | --- | --- | --- |
| `[build-action]` or `[build action]` | Yes | Uploaded for 7 days | No |
| `[build-release]` or `[build release]` | Yes, on `main` only | Uploaded for 7 days | Creates the `vx.y.z` tag and a release with the portable ZIP and EXE installer |
| No matching marker | Skipped | Not uploaded | No |

Markers are case-sensitive and require brackets. The release marker takes precedence when both markers are present. A release marker outside `main` fails without starting the build.

Before releasing, set the same `x.y.z` version in `package.json`, both root version entries in `package-lock.json`, and the WinUI project file. For example, push a commit with the message `release: v0.1.1 [build-release]` to `main`. The workflow tags that commit after the build and checksum checks pass. No manual tagging is required, and existing tags are not moved.

Before releasing, add a level-two heading for the version (for example, `## v0.2.3`) and a user-facing summary to the [changelog](../../CHANGELOG.md). The release notes include that section, a comparison link, and full commit messages with author and co-author information. If the section is missing, the commit log is still published.

To reproduce the build locally on Windows x64, install Node.js 22 with npm, the .NET 10 SDK, and Inno Setup 6.7.4 (add `ISCC.exe` to PATH or pass its path via `-InnoCompiler`). The app also requires the Edge WebView2 Runtime. Run these commands from the repository root:

```powershell
npm --prefix LOLModelViewer.Webui ci
npm --prefix LOLModelViewer.Webui test
npm --prefix LOLModelViewer.Webui run build
./.github/scripts/package-winui.ps1
```

The portable ZIP, EXE installer, and SHA-256 checksums are written to `artifacts/`. Checksum files stay in the Actions artifact; GitHub provides a `digest` for each Release asset. Choose a writable folder on first install. Upgrades reuse that folder and keep WebView2 data. The installer creates a desktop shortcut by default; untick it to skip. Extracted ZIP copies are not detected as installations. Extract the entire ZIP before running `LOLModelViewer.Winui.exe`. If the build reports that the viewer is missing, check that `LOLModelViewer.Webui/dist/index.html` exists. The bundle does not include game assets.

## 🌐 GitHub Pages Deployment

Uses the [WebUI workflow](../workflows/webui-page.yml). Like the WinUI workflow, it only inspects the latest commit message (subject and body) of each push, and requires a marker before deploying.

| Marker in commit message | Test and build | Deploy to GitHub Pages |
| --- | --- | --- |
| `[pub-page]` or `[pub page]` | Yes, on `main` only | Yes |
| No matching marker | Skipped | No |

Markers are case-sensitive and require brackets. Running this workflow manually from the Actions tab deploys directly and needs no marker.

The job uses Node.js 22 to run `npm ci`, `npm test`, and `npm run build`, then deploys `dist` to [GitHub Pages](https://vincentzyuapps.github.io/LOLModelViewer/). For example, pushing `docs: update notes [pub-page]` to `main` refreshes the hosted site.

If deployment fails, check whether the build or the deployment job failed. Re-run failed npm commands locally. For deployment-only failures, check that the Pages source is set to GitHub Actions, or re-run the failed jobs.

This workflow only deploys the static WebUI; it does not build WinUI, create tags, or publish GitHub Releases. A release commit without `[pub-page]` does not refresh the hosted site.
