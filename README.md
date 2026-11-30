# LOL Model Viewer

本地英雄联盟模型和原画查看器。WebUI 与 WinUI 使用同一套解析和渲染代码，支持从国服 WeGame 或国际服客户端读取英雄、皮肤、贴图和原画。当前为静态模型预览，不播放动画，不连接游戏进程，不上传、不修改、不提供素材导出。

## WebUI

需要 Node.js 20.19+（20.x）或 22.12+。用 Chrome 或 Edge 打开命令输出的本地地址：

```powershell
Set-Location LOLModelViewer.Webui
npm ci
npm run dev
```

点「选择客户端目录」，选包含 `Game\DATA\FINAL\Champions` 的游戏安装根目录，而不是启动器目录。也可以直接选 `Champions`，但这种选法不会索引客户端的皮肤名称和原画。

查看器只记住最近一次成功加载的客户端目录，不区分国服或国际服。下次启动会尝试自动恢复，也可以点「恢复上次客户端」手动重试。WebUI 需要浏览器支持目录句柄；浏览器要求重新授权时，点恢复按钮授权。

选择英雄后切换皮肤，可用贴图、白模、线框单栏预览，也可通过「三栏左右」或「三栏上下」同时对比三种效果。三栏同步旋转、平移和缩放。有原画的皮肤会启用「原画」按钮，再点一次或切换查看模式即可返回模型。没有附加资源时，仍可预览模型并以皮肤编号区分。

右上角的主题按钮在「跟随系统 / 浅色模式 / 深色模式」之间循环，默认跟随系统，选择会保存在当前浏览器。

## WinUI

需要 Windows 10 2004 或更新版本、Edge WebView2 运行时；从源码构建还需要 .NET 10 SDK。在项目根目录执行：

```powershell
npm --prefix LOLModelViewer.Webui ci
npm --prefix LOLModelViewer.Webui run build
dotnet run --project LOLModelViewer.Winui -p:Platform=x64
```

WinUI 在窗口内加载随应用打包的查看器界面，不启动本地 HTTP 服务。使用与 WebUI 相同的目录选择流程。

## 仓库与发布边界

GitHub 仓库和发布包只包含查看器代码及其运行依赖，不包含任何游戏包、模型、贴图、图标、原画、音频或客户端文件。测试使用自行构造的数据；实机验证只读取本机安装。不要把游戏目录放进仓库或打包目录。
