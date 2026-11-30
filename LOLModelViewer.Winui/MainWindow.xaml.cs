using System.Text.Json;
using Microsoft.UI.Xaml;
using Microsoft.Web.WebView2.Core;
using Windows.Storage.Pickers;

namespace LOLModelViewer.Winui;

public sealed partial class MainWindow : Window
{
    private const string Host = "lolmodelviewer.local";
    private static readonly Uri Home = new($"https://{Host}/index.html");
    private static readonly string SavedPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "LOLModelViewer", "last-client.txt");
    private string? savedFolder;
    private (int Id, string Path)? pendingFolder;

    public MainWindow() => InitializeComponent();

    private async void OnViewerLoaded(object sender, RoutedEventArgs args)
    {
        Viewer.Loaded -= OnViewerLoaded;
        try
        {
            var assets = Path.Combine(AppContext.BaseDirectory, "Webui");
            if (!File.Exists(Path.Combine(assets, "index.html")))
                throw new FileNotFoundException("缺少预览界面，请重新构建或安装查看器。");

            await Viewer.EnsureCoreWebView2Async();
            var core = Viewer.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(Host, assets, CoreWebView2HostResourceAccessKind.Deny);
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = true;
            try
            {
                var path = File.ReadAllText(SavedPath);
                if (Path.IsPathFullyQualified(path)) savedFolder = path;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            core.WebMessageReceived += OnWebMessage;
            core.NavigationStarting += (_, e) => e.Cancel = e.Uri != Home.AbsoluteUri;
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.NavigationCompleted += (_, e) =>
            {
                if (e.IsSuccess) Message.Visibility = Visibility.Collapsed;
                else Message.Text = $"无法打开本地查看器：{e.WebErrorStatus}";
            };
            Viewer.Source = Home;
        }
        catch (Exception error)
        {
            Message.Text = $"无法启动查看器。请确认系统已安装 Microsoft Edge WebView2 运行时。\n{error.Message}";
        }
    }

    private async void OnWebMessage(CoreWebView2 core, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (args.Source != Home.AbsoluteUri) return;
        int id = 0;
        try
        {
            using var message = JsonDocument.Parse(args.WebMessageAsJson);
            var body = message.RootElement;
            var action = body.GetProperty("action").GetString();
            if (action == "ready")
            {
                Post(core, new { type = "folder-state", saved = savedFolder is not null });
                return;
            }
            if (!body.TryGetProperty("id", out var value) || !value.TryGetInt32(out id) || id <= 0) return;
            if (action == "result")
            {
                if (pendingFolder is not { } pending || pending.Id != id) return;
                if (body.TryGetProperty("loaded", out var loaded) && loaded.ValueKind == JsonValueKind.True
                    && !string.Equals(savedFolder, pending.Path, StringComparison.OrdinalIgnoreCase))
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(SavedPath)!);
                    File.WriteAllText(SavedPath + ".tmp", pending.Path);
                    File.Move(SavedPath + ".tmp", SavedPath, overwrite: true);
                    savedFolder = pending.Path;
                }
                EndFolder(core, id);
                return;
            }
            if (action is not ("pick" or "restore") || pendingFolder is not null) return;
            if (action == "pick")
            {
                var picker = new FolderPicker();
                picker.FileTypeFilter.Add("*");
                WinRT.Interop.InitializeWithWindow.Initialize(picker, WinRT.Interop.WindowNative.GetWindowHandle(this));
                var folder = await picker.PickSingleFolderAsync();
                if (folder is null) { EndFolder(core, id); return; }
                pendingFolder = (id, folder.Path);
            }
            else if (savedFolder is not null)
                pendingFolder = (id, savedFolder);
            else { EndFolder(core, id, "尚未记住客户端目录。"); return; }

            var root = pendingFolder.Value.Path;
            if (!Directory.Exists(root)) { EndFolder(core, id, "上次的客户端目录已不存在，请重新选择。"); return; }
            if (!HasChampionFolder(root))
            {
                EndFolder(core, id, "未找到英雄资源。请选择游戏安装根目录，而不是启动器目录。");
                return;
            }
            // 让 WebView2 创建本地 File 对象，只使用原生选择器给出的目录，不接收网页传来的路径。
            using var document = JsonDocument.Parse(await core.CallDevToolsProtocolMethodAsync("DOM.getDocument", "{}"));
            var rootId = document.RootElement.GetProperty("root").GetProperty("nodeId").GetInt32();
            using var input = JsonDocument.Parse(await core.CallDevToolsProtocolMethodAsync("DOM.querySelector",
                JsonSerializer.Serialize(new { nodeId = rootId, selector = $"#folder-files-{id}" })));
            var nodeId = input.RootElement.GetProperty("nodeId").GetInt32();
            if (nodeId == 0) throw new InvalidOperationException("未找到目录输入框。");
            await core.CallDevToolsProtocolMethodAsync("DOM.setFileInputFiles",
                JsonSerializer.Serialize(new { nodeId, files = new[] { root } }));
            await Task.Delay(TimeSpan.FromSeconds(60));
            if (pendingFolder?.Id == id) EndFolder(core, id, "读取目录超时，请重新选择客户端目录。");
        }
        catch (Exception error)
        {
            if (id > 0) EndFolder(core, id, $"无法读取或记住客户端目录：{error.Message}");
        }
    }

    private static bool HasChampionFolder(string root)
    {
        var candidates = new[] {
            Path.Combine(root, "Game", "DATA", "FINAL", "Champions"),
            Path.Combine(root, "DATA", "FINAL", "Champions"),
            Path.Combine(root, "FINAL", "Champions"),
            Path.Combine(root, "Champions"),
            Path.GetFileName(Path.TrimEndingDirectorySeparator(root)).Equals("Champions", StringComparison.OrdinalIgnoreCase) ? root : "",
        };
        return candidates.Any(path => Directory.Exists(path)
            && Directory.EnumerateFiles(path, "*.wad.client").Any());
    }

    private void EndFolder(CoreWebView2 core, int id, string? error = null)
    {
        if (pendingFolder?.Id == id) pendingFolder = null;
        Post(core, new { type = "folder-end", id, saved = savedFolder is not null, error });
    }

    private static void Post(CoreWebView2 core, object message) =>
        core.PostWebMessageAsJson(JsonSerializer.Serialize(message));
}
