# 更新日志

这里记录 WebUI、WinUI 和发行包的主要变化。每个 [GitHub Release](https://github.com/VincentZyuApps/LOLModelViewer/releases) 另附完整提交记录。

## [v0.2.2](https://github.com/VincentZyuApps/LOLModelViewer/releases/tag/v0.2.2)

- **WinUI 图标**：主程序 EXE 内嵌头盔图标，资源管理器不再使用通用程序图标。WebUI 也增加了高分辨率 favicon。
- **安装器**：在「Additional Tasks」页增加「Create a desktop shortcut」，默认勾选，可取消。便携 ZIP 的使用方式不变。

## [v0.2.1](https://github.com/VincentZyuApps/LOLModelViewer/releases/tag/v0.2.1)

- **Windows 安装包**：首次提供当前用户安装的 Setup.exe，仍同时发布便携 ZIP。首次安装可选可写目录；覆盖升级沿用上次安装位置。手动解压的 ZIP 不会被识别为已有安装。
- **双端体验**：同步英雄搜索框状态，统一从原画切回 3D 的操作，并调整窄窗口布局。
- **发布校验**：CI 继续核验两个安装产物的 SHA-256；Release 不再单独上传 `.sha256`，改用 GitHub 提供的附件摘要。

## [v0.2.0](https://github.com/VincentZyuApps/LOLModelViewer/releases/tag/v0.2.0)

- **加载进度**：显示本地目录扫描和模型加载进度，限制加载中的重复操作；贴图解码分片让出主线程，减少界面卡顿。
- **界面**：双端英雄列表默认宽度为 333，可拖动调整，重启或刷新不记忆宽度；英雄名称和称号过长时单行省略。对齐客户端信息并增加「关于」入口。
- **模型修复**：兼容部分 SKN 网格的蒙皮数据块和局部索引，修复娜美等造型的加载失败；补充皮肤级材质贴图回退，并修复伊芙琳默认造型在贴图预览中因透明度裁切而缺块的问题。
- **部署与文档**：Pages 的常规推送改为由 `[pub-page]` 显式触发，README 补充双端使用说明和截图。

## [v0.1.4](https://github.com/VincentZyuApps/LOLModelViewer/releases/tag/v0.1.4)

- **多语言**：WebUI 和 WinUI 新增简体中文、繁体中文和英语界面，默认简体中文。切换语言时保留并重新呈现当前状态提示。
- **字体**：默认使用设计字体；修复 WinUI 切换字体时部分原生文案没有同步更新的问题。

## [v0.1.3](https://github.com/VincentZyuApps/LOLModelViewer/releases/tag/v0.1.3)

- **双端体验**：对齐 WebUI 与 WinUI 的视口交互和操作文案，统一字体、客户端信息和英雄头像的呈现。
- **发布**：接入 WinUI 自动构建与发布，提供 Windows x64 便携 ZIP 和 SHA-256 校验文件，补充使用与开发说明。

## [v0.1.0](https://github.com/VincentZyuApps/LOLModelViewer/tree/v0.1.0)

- 初始版本，包含从本地游戏目录读取模型的 WebUI 与 WinUI 源码。此版本只有 Git 标签，没有单独的 GitHub Release。
