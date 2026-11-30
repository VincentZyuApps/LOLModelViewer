using System.Text.Json;
using Microsoft.Windows.Storage.Pickers;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.Web.WebView2.Core;

namespace LOLModelViewer.Winui;

public sealed partial class MainWindow : Window
{
    private const string Host = "lolmodelviewer.local";
    private static readonly Uri Home = new($"https://{Host}/index.html");
    private static readonly string SavedPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "LOLModelViewer", "last-client.txt");
    private string? savedFolder;
    private string? activeFolder;
    private JsonElement clientInfo;
    private (int Id, string Path)? pendingFolder;
    private bool applyingState;
    private string? championSnapshot;
    private string? skinSnapshot;
    private int portraitRevision;
    private readonly HashSet<string> requestedPortraits = [];
    private readonly Dictionary<string, BitmapImage> portraitCache = [];
    private readonly Dictionary<string, Image> portraitTargets = [];

    public MainWindow()
    {
        InitializeComponent();
        Root.ActualThemeChanged += (_, _) => ApplyTitleBarTheme();
        ApplyTitleBarTheme();
        AppWindow.Resize(new Windows.Graphics.SizeInt32(1300, 850));
        var brand = Path.Combine(AppContext.BaseDirectory, "Webui", "brand");
        if (File.Exists(Path.Combine(brand, "helm.ico"))) AppWindow.SetIcon(Path.Combine(brand, "helm.ico"));
        if (File.Exists(Path.Combine(brand, "helm-header.png"))) Logo.Source = new BitmapImage(new Uri(Path.Combine(brand, "helm-header.png")));
    }

    private void ApplyTitleBarTheme()
    {
        if (!AppWindowTitleBar.IsCustomizationSupported()) return;

        var dark = Root.ActualTheme == ElementTheme.Dark;
        static Windows.UI.Color Gray(byte value) => Windows.UI.Color.FromArgb(255, value, value, value);
        var background = Gray(dark ? (byte)32 : (byte)249);
        var foreground = Gray(dark ? (byte)245 : (byte)26);
        var inactive = Gray(dark ? (byte)153 : (byte)102);
        var bar = AppWindow.TitleBar;
        bar.BackgroundColor = bar.InactiveBackgroundColor = background;
        bar.ForegroundColor = foreground;
        bar.InactiveForegroundColor = inactive;
        bar.ButtonBackgroundColor = bar.ButtonInactiveBackgroundColor = background;
        bar.ButtonForegroundColor = bar.ButtonHoverForegroundColor = bar.ButtonPressedForegroundColor = foreground;
        bar.ButtonInactiveForegroundColor = inactive;
        bar.ButtonHoverBackgroundColor = Gray(dark ? (byte)50 : (byte)232);
        bar.ButtonPressedBackgroundColor = Gray(dark ? (byte)65 : (byte)216);
    }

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

    private void OnWebMessage(CoreWebView2 core, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (args.Source != Home.AbsoluteUri) return;
        int id = 0;
        try
        {
            using var message = JsonDocument.Parse(args.WebMessageAsJson);
            var body = message.RootElement;
            var action = body.GetProperty("action").GetString();
            if (action == "ui-state")
            {
                ApplyState(core, body);
                return;
            }
            if (action == "portrait")
            {
                _ = ApplyPortraitAsync(body);
                return;
            }
            if (action == "ready")
            {
                ArrowsSwitch.IsEnabled = InvertHorizontalSwitch.IsEnabled = InvertVerticalSwitch.IsEnabled = true;
                Post(core, new { type = "folder-state", saved = savedFolder is not null });
                return;
            }
            if (!body.TryGetProperty("id", out var value) || !value.TryGetInt32(out id) || id <= 0) return;
            if (action == "result")
            {
                if (pendingFolder is not { } pending || pending.Id != id) return;
                if (body.TryGetProperty("loaded", out var loaded) && loaded.ValueKind == JsonValueKind.True)
                {
                    activeFolder = pending.Path;
                    if (!string.Equals(savedFolder, pending.Path, StringComparison.OrdinalIgnoreCase))
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(SavedPath)!);
                        File.WriteAllText(SavedPath + ".tmp", pending.Path);
                        File.Move(SavedPath + ".tmp", SavedPath, overwrite: true);
                        savedFolder = pending.Path;
                    }
                }
                EndFolder(core, id);
                return;
            }
            if (action is not ("pick" or "restore") || pendingFolder is not null) return;
            // 系统对话框必须在 WebView2 消息回调退出后打开。
            if (!DispatcherQueue.TryEnqueue(() => _ = OpenFolderAsync(core, id, action)))
                EndFolder(core, id, "无法打开目录，请重试。");
        }
        catch (Exception error)
        {
            if (id > 0) EndFolder(core, id, $"无法处理客户端目录：{DescribeError(error)}");
        }
    }

    private async Task OpenFolderAsync(CoreWebView2 core, int id, string action)
    {
        try
        {
            if (action == "pick")
            {
                var picker = new FolderPicker(AppWindow.Id);
                var folder = await picker.PickSingleFolderAsync();
                if (folder is null) { EndFolder(core, id); return; }
                pendingFolder = (id, folder.Path);
            }
            else if (savedFolder is not null)
                pendingFolder = (id, savedFolder);
            else { EndFolder(core, id, "尚未记住客户端目录。"); return; }

            // WebView2 must show the loading state before the directory input enumerates files.
            Post(core, new { type = "folder-loading", id });
            var root = pendingFolder.Value.Path;
            var validationError = await Task.Run(() => !Directory.Exists(root)
                ? "客户端目录已不存在，请重新选择。"
                : HasChampionFolder(root) ? null
                : "未找到英雄资源。请选择游戏安装根目录，而不是启动器目录。");
            if (validationError is not null) { EndFolder(core, id, validationError); return; }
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
            EndFolder(core, id, $"无法打开或读取客户端目录：{DescribeError(error)}");
        }
    }

    private static string DescribeError(Exception error) =>
        string.IsNullOrWhiteSpace(error.Message) ? $"错误代码 0x{error.HResult:X8}" : error.Message;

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

    private void ApplyState(CoreWebView2 core, JsonElement state)
    {
        static string Text(JsonElement item, string key) =>
            item.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : "";
        static bool Flag(JsonElement item, string key) =>
            item.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.True;

        applyingState = true;
        try
        {
            SourceText.Text = Text(state, "source");
            CountText.Text = Text(state, "count");
            FilterBox.IsEnabled = Flag(state, "filterEnabled");
            ChooseButton.IsEnabled = Flag(state, "chooseEnabled");
            RestoreButton.IsEnabled = Flag(state, "restoreEnabled");
            if (state.TryGetProperty("clientInfo", out var info) && info.ValueKind == JsonValueKind.Object)
            {
                clientInfo = info.Clone();
                ClientBadgeText.Text = Text(info, "badge");
                ClientBadge.Visibility = ClientInfoButton.Visibility = Visibility.Visible;
                BrandIdle.Visibility = Visibility.Collapsed;
            }
            ClientInfoButton.IsEnabled = ChooseButton.IsEnabled && activeFolder is not null;
            ThemeButton.Content = Text(state, "themeLabel");
            Root.RequestedTheme = Text(state, "theme") == "dark" ? ElementTheme.Dark : ElementTheme.Light;
            ModelName.Text = Text(state, "modelName");
            ModelSkin.Text = Text(state, "modelSkin");
            StatusText.Text = Text(state, "status");
            StatsText.Text = Text(state, "stats");
            InfoExpander.Visibility = Flag(state, "detailsVisible") ? Visibility.Visible : Visibility.Collapsed;
            FactsText.Text = Text(state, "details");
            TexturesText.Text = Text(state, "textures");
            WarningsText.Text = Text(state, "warnings");
            SkinBox.IsEnabled = Flag(state, "skinEnabled");
            PosterButton.IsEnabled = Flag(state, "posterEnabled");
            PosterButton.IsChecked = Flag(state, "posterVisible");
            ResetButton.IsEnabled = Flag(state, "resetEnabled");
            var modeButton = Text(state, "mode") switch
            {
                "color" => ColorButton,
                "white" => WhiteButton,
                "wire" => WireButton,
                "triple-x" => TripleXButton,
                "triple-y" => TripleYButton,
                _ => null,
            };
            if (modeButton is not null) modeButton.IsChecked = true;

            var revision = state.GetProperty("sourceRevision").GetInt32();
            if (revision != portraitRevision)
            {
                portraitRevision = revision;
                requestedPortraits.Clear();
                portraitCache.Clear();
                championSnapshot = null;
            }
            var champions = state.GetProperty("champions");
            var championsJson = champions.GetRawText();
            if (championSnapshot != championsJson)
            {
                championSnapshot = championsJson;
                ChampionList.Items.Clear();
                portraitTargets.Clear();
                foreach (var champion in champions.EnumerateArray())
                {
                    var id = Text(champion, "id");
                    var panel = new StackPanel();
                    panel.Children.Add(new TextBlock { Text = Text(champion, "name"), TextWrapping = TextWrapping.Wrap });
                    var title = Text(champion, "title");
                    if (title.Length > 0) panel.Children.Add(new TextBlock { Text = title, FontSize = 11, Opacity = 0.7, TextWrapping = TextWrapping.Wrap });
                    var row = new Grid { ColumnSpacing = 8 };
                    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(32) });
                    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                    Grid.SetColumn(panel, 1);
                    row.Children.Add(panel);
                    if (Flag(champion, "portrait"))
                    {
                        var portrait = new Image { Width = 32, Height = 32, Stretch = Microsoft.UI.Xaml.Media.Stretch.UniformToFill };
                        portraitTargets[id] = portrait;
                        if (portraitCache.TryGetValue(id, out var bitmap)) portrait.Source = bitmap;
                        else portrait.Loaded += (_, _) =>
                        {
                            if (revision == portraitRevision && requestedPortraits.Add(id))
                                Post(core, new { type = "portrait-request", revision, champion = id });
                        };
                        row.Children.Add(new Border { CornerRadius = new CornerRadius(5), VerticalAlignment = VerticalAlignment.Center, Child = portrait });
                    }
                    var item = new ListViewItem { Tag = id, Content = row, HorizontalContentAlignment = HorizontalAlignment.Stretch };
                    ChampionList.Items.Add(item);
                }
            }
            var selectedChampion = Text(state, "selectedChampion");
            if ((ChampionList.SelectedItem as ListViewItem)?.Tag as string != selectedChampion)
                ChampionList.SelectedItem = ChampionList.Items.OfType<ListViewItem>().FirstOrDefault(item => (string)item.Tag == selectedChampion);

            var skins = state.GetProperty("skins");
            var skinsJson = skins.GetRawText();
            if (skinSnapshot != skinsJson)
            {
                skinSnapshot = skinsJson;
                SkinBox.Items.Clear();
                foreach (var skin in skins.EnumerateArray())
                    SkinBox.Items.Add(new ComboBoxItem { Tag = Text(skin, "id"), Content = Text(skin, "name") });
            }
            var selectedSkin = Text(state, "skin");
            SkinBox.SelectedItem = SkinBox.Items.OfType<ComboBoxItem>().FirstOrDefault(item => (string)item.Tag == selectedSkin);
        }
        finally { applyingState = false; }
    }

    private async Task ApplyPortraitAsync(JsonElement message)
    {
        try
        {
            var revision = message.GetProperty("revision").GetInt32();
            var champion = message.GetProperty("champion").GetString();
            if (revision != portraitRevision || champion is null || !requestedPortraits.Contains(champion)) return;
            var data = message.GetProperty("value").GetString();
            if (string.IsNullOrEmpty(data) || data.Length > 350_000) return;
            using var stream = new MemoryStream(Convert.FromBase64String(data));
            using var input = stream.AsRandomAccessStream();
            var bitmap = new BitmapImage { DecodePixelWidth = 64 };
            await bitmap.SetSourceAsync(input);
            if (revision != portraitRevision) return;
            portraitCache[champion] = bitmap;
            if (portraitTargets.TryGetValue(champion, out var target)) target.Source = bitmap;
        }
        catch (Exception) { /* Missing or unreadable portraits leave the text row usable. */ }
    }

    private void Command(string command, string? value = null, bool? enabled = null)
    {
        if (Viewer?.CoreWebView2 is { } core) Post(core, new { type = "ui-command", command, value, enabled });
    }

    private void Choose_Click(object sender, RoutedEventArgs e) => Command("pick");
    private void Restore_Click(object sender, RoutedEventArgs e) => Command("restore");
    private void Theme_Click(object sender, RoutedEventArgs e) => Command("theme");
    private void Reset_Click(object sender, RoutedEventArgs e) => Command("reset");
    private void Poster_Click(object sender, RoutedEventArgs e) => Command("poster");

    private void ClientInfo_Click(object sender, RoutedEventArgs e)
    {
        if (activeFolder is null || !clientInfo.TryGetProperty("rows", out var rows)) return;
        var panel = new StackPanel { Spacing = 8, Width = 320 };
        panel.Children.Add(new TextBlock { Text = "当前客户端信息", FontSize = 16 });
        AddRow("所选目录", activeFolder);
        foreach (var row in rows.EnumerateArray())
            AddRow(row[0].GetString() ?? "", row[1].GetString() ?? "");
        new Flyout { Content = panel, Placement = FlyoutPlacementMode.Bottom }.ShowAt(ClientInfoButton);

        void AddRow(string label, string value)
        {
            var row = new Grid { ColumnSpacing = 10 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(64) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.Children.Add(new TextBlock { Text = label, Opacity = 0.7, FontSize = 12 });
            var text = new TextBlock { Text = value, IsTextSelectionEnabled = true, TextWrapping = TextWrapping.Wrap, FontSize = 12 };
            Grid.SetColumn(text, 1);
            row.Children.Add(text);
            panel.Children.Add(row);
        }
    }

    private void Mode_Checked(object sender, RoutedEventArgs e)
    {
        if (!applyingState && sender is RadioButton { Tag: string mode }) Command("mode", mode);
    }
    private void ViewportOption_Toggled(object sender, RoutedEventArgs e)
    {
        if (sender is ToggleSwitch { Tag: string option } toggle) Command("viewport-option", option, toggle.IsOn);
    }
    private void Filter_Changed(object sender, TextChangedEventArgs e)
    {
        if (!applyingState) Command("filter", FilterBox.Text);
    }
    private void Champion_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (!applyingState && ChampionList.SelectedItem is ListViewItem item) Command("champion", (string)item.Tag);
    }
    private void Skin_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (!applyingState && SkinBox.SelectedItem is ComboBoxItem item && SkinBox.IsEnabled) Command("skin", (string)item.Tag);
    }

    private void EndFolder(CoreWebView2 core, int id, string? error = null)
    {
        if (pendingFolder?.Id == id) pendingFolder = null;
        Post(core, new { type = "folder-end", id, saved = savedFolder is not null, error });
    }

    private static void Post(CoreWebView2 core, object message) =>
        core.PostWebMessageAsJson(JsonSerializer.Serialize(message));
}
