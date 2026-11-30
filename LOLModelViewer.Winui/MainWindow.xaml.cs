using System.ComponentModel;
using System.Text;
using System.Text.Json;
using Microsoft.Windows.Storage.Pickers;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Data;
using Microsoft.UI.Xaml.Documents;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.Web.WebView2.Core;

namespace LOLModelViewer.Winui;

public sealed class LayoutWrapPanel : Panel
{
    public double Spacing { get; set; }

    protected override Windows.Foundation.Size MeasureOverride(Windows.Foundation.Size availableSize) =>
        LayoutRows(availableSize, arrange: false);

    protected override Windows.Foundation.Size ArrangeOverride(Windows.Foundation.Size finalSize)
    {
        LayoutRows(finalSize, arrange: true);
        return finalSize;
    }

    private Windows.Foundation.Size LayoutRows(Windows.Foundation.Size size, bool arrange)
    {
        double x = 0, y = 0, rowHeight = 0, width = 0;
        var rowStart = 0;
        for (var i = 0; i < Children.Count; i++)
        {
            var child = Children[i];
            if (child.Visibility == Visibility.Collapsed) continue;
            if (!arrange) child.Measure(new Windows.Foundation.Size(size.Width, double.PositiveInfinity));
            var desired = child.DesiredSize;
            if (x > 0 && x + Spacing + desired.Width > size.Width)
            {
                if (arrange) ArrangeRow(rowStart, i, y, rowHeight);
                y += rowHeight + Spacing;
                rowStart = i;
                x = rowHeight = 0;
            }
            x += (x > 0 ? Spacing : 0) + desired.Width;
            rowHeight = Math.Max(rowHeight, desired.Height);
            width = Math.Max(width, x);
        }
        if (arrange) ArrangeRow(rowStart, Children.Count, y, rowHeight);
        return new Windows.Foundation.Size(width, y + rowHeight);
    }

    private void ArrangeRow(int start, int end, double y, double height)
    {
        double x = 0;
        for (var i = start; i < end; i++)
        {
            var child = Children[i];
            if (child.Visibility == Visibility.Collapsed) continue;
            var size = child.DesiredSize;
            child.Arrange(new Windows.Foundation.Rect(x, y + (height - size.Height) / 2, size.Width, size.Height));
            x += size.Width + Spacing;
        }
    }
}

public sealed partial class MainWindow : Window, INotifyPropertyChanged
{
    private const string Host = "lolmodelviewer.local";
    private static readonly Uri Home = new($"https://{Host}/index.html");
    private static readonly string SavedPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "LOLModelViewer", "last-client.txt");
    private string? savedFolder;
    private string? activeFolder;
    private JsonElement clientInfo;
    private JsonElement uiLabels;
    private (int Id, string Path)? pendingFolder;
    private bool applyingState;
    private int filterEditRevision;
    private string lastFilterText = "";
    private string? championSnapshot;
    private string? skinSnapshot;
    private int portraitRevision;
    private readonly HashSet<string> requestedPortraits = [];
    private readonly Dictionary<string, BitmapImage> portraitCache = [];
    private readonly Dictionary<string, Image> portraitTargets = [];

    public event PropertyChangedEventHandler? PropertyChanged;

    private bool brandFont = true;
    private bool chineseUi = true;
    private static readonly FontFamily LatinFont = new("ms-appx:///Fonts/Cinzel.ttf#Cinzel");
    private static readonly FontFamily CjkFont = new("ms-appx:///Fonts/NotoSerifSC.ttf#Noto Serif SC");
    public FontFamily UiLatinFont => brandFont ? LatinFont : FontFamily.XamlAutoFontFamily;
    public FontFamily UiCjkFont => brandFont ? CjkFont : FontFamily.XamlAutoFontFamily;
    public FontFamily UiFont => chineseUi ? UiCjkFont : UiLatinFont;

    public MainWindow()
    {
        InitializeComponent();
        Root.SizeChanged += (_, e) => ApplyWindowLayout(e.NewSize.Width);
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
                FontButton.IsEnabled = true;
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
                EndFolder(core, id, "errOpenDir");
        }
        catch (Exception error)
        {
            if (id > 0) EndFolder(core, id, "errHandleClient", DescribeError(error));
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
            else { EndFolder(core, id, "errNoSaved"); return; }

            // WebView2 must show the loading state before the directory input enumerates files.
            Post(core, new { type = "folder-loading", id });
            var root = pendingFolder.Value.Path;
            var validationError = await Task.Run(() => !Directory.Exists(root)
                ? "errMissingDir"
                : HasChampionFolder(root) ? null
                : "errNoChampions");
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
            if (pendingFolder?.Id == id) EndFolder(core, id, "errReadTimeout");
        }
        catch (Exception error)
        {
            EndFolder(core, id, "errReadClient", DescribeError(error));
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

    private string Label(string key) =>
        uiLabels.ValueKind == JsonValueKind.Object
            && uiLabels.TryGetProperty(key, out var value)
            && value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : "";

    // 原生壳文案全部来自网页按当前语言下发的 labels，C# 不解析 YAML。
    private void ApplyLabels()
    {
        ClientInfoButton.Content = Label("clientInfo");
        LibraryEyebrow.Text = Label("library");
        LibraryTitle.Text = Label("champions");
        FilterBox.PlaceholderText = Label("filterPlaceholder");
        SkinLabel.Text = Label("skin");
        AutomationProperties.SetName(ViewModeGroup, Label("viewMode"));
        ColorButton.Content = Label("modeColor");
        WhiteButton.Content = Label("modeWhite");
        WireButton.Content = Label("modeWire");
        TripleXButton.Content = Label("modeTripleX");
        TripleYButton.Content = Label("modeTripleY");
        PosterButton.Content = Label("poster");
        ResetButton.Content = Label("reset");
        ArrowsLabel.Text = Label("toggleArrows");
        ArrowsTip.Text = Label("tipArrows");
        AutomationProperties.SetName(ArrowsSwitch, Label("toggleArrows"));
        InvertHorizontalLabel.Text = Label("toggleInvertHorizontal");
        InvertHorizontalTip.Text = Label("tipInvertHorizontal");
        AutomationProperties.SetName(InvertHorizontalSwitch, Label("toggleInvertHorizontal"));
        InvertVerticalLabel.Text = Label("toggleInvertVertical");
        InvertVerticalTip.Text = Label("tipInvertVertical");
        AutomationProperties.SetName(InvertVerticalSwitch, Label("toggleInvertVertical"));
        ModelInfoHeader.Text = Label("modelInfo");
        FooterText.Text = Label("footer");
        RestoreButton.Content = Label("restore");
        ChooseButton.Content = Label("chooseDir");
        LanguageButton.Content = Label("langButton");
        AboutButton.Content = Label("about");
        AboutButton.IsEnabled = true;
        if (Message.Visibility == Visibility.Visible) Message.Text = Label("starting");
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
            // 只接受已处理本地最新输入的快照，也不覆盖 TextChanged 尚未送达的新文本。
            if (state.TryGetProperty("filterEditRevision", out var filterRevision)
                && filterRevision.TryGetInt32(out var revisionFromWeb) && revisionFromWeb == filterEditRevision
                && FilterBox.Text == lastFilterText)
            {
                var filterText = Text(state, "filterText");
                if (filterText != lastFilterText)
                {
                    lastFilterText = filterText;
                    FilterBox.Text = filterText;
                }
            }
            ChooseButton.IsEnabled = Flag(state, "chooseEnabled");
            RestoreButton.IsEnabled = Flag(state, "restoreEnabled");
            if (state.TryGetProperty("clientInfo", out var info) && info.ValueKind == JsonValueKind.Object)
            {
                clientInfo = info.Clone();
                ClientBadgeText.Text = Text(info, "badge");
                ClientBadge.Visibility = ClientInfoButton.Visibility = Visibility.Visible;
            }
            ClientInfoButton.IsEnabled = ChooseButton.IsEnabled && activeFolder is not null;
            ThemeButton.Content = Text(state, "themeLabel");
            FontButton.Content = Text(state, "fontLabel");
            SetUiTypography(Text(state, "font") is not "system", Text(state, "locale") != "en-US");
            if (state.TryGetProperty("labels", out var labels) && labels.ValueKind == JsonValueKind.Object)
            {
                uiLabels = labels.Clone();
                ApplyLabels();
            }
            Root.RequestedTheme = Text(state, "theme") == "dark" ? ElementTheme.Dark : ElementTheme.Light;
            SetBilingualText(ModelName, Text(state, "modelName"));
            SetBilingualText(ModelSkin, Text(state, "modelSkin"));
            StatusText.Text = Text(state, "status");
            BrandIdle.Text = Text(state, "brandStatus");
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
                    var nameText = new TextBlock { TextWrapping = TextWrapping.NoWrap, TextTrimming = TextTrimming.CharacterEllipsis };
                    SetBilingualText(nameText, Text(champion, "name"));
                    panel.Children.Add(nameText);
                    var title = Text(champion, "title");
                    if (title.Length > 0)
                    {
                        var titleText = new TextBlock { FontSize = 11, Opacity = 0.7, TextWrapping = TextWrapping.NoWrap, TextTrimming = TextTrimming.CharacterEllipsis };
                        SetBilingualText(titleText, title);
                        panel.Children.Add(titleText);
                    }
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
                    SkinBox.Items.Add(WithUiFont(new ComboBoxItem { Tag = Text(skin, "id"), Content = Text(skin, "name") }, Control.FontFamilyProperty));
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
    private void Font_Click(object sender, RoutedEventArgs e) => Command("font");

    private void Language_Click(object sender, RoutedEventArgs e)
    {
        // 语言名用其本族写法固定展示，与网页端菜单保持一致。
        var panel = new StackPanel { Spacing = 2, Width = 160 };
        var flyout = new Flyout { Content = panel, Placement = FlyoutPlacementMode.Bottom };
        foreach (var (locale, label) in new[] { ("zh-CN", "简体中文"), ("en-US", "English"), ("zh-TW", "繁體中文") })
        {
            var button = WithUiFont(new Button
            {
                Content = label,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Left,
            }, Control.FontFamilyProperty, locale == "en-US" ? nameof(UiLatinFont) : nameof(UiCjkFont));
            var value = locale;
            button.Click += (_, _) => { Command("language", value); flyout.Hide(); };
            panel.Children.Add(button);
        }
        flyout.ShowAt(LanguageButton);
    }

    private void About_Click(object sender, RoutedEventArgs e)
    {
        const string repository = "https://github.com/VincentZyuApps/LOLModelViewer";
        var version = typeof(MainWindow).Assembly.GetName().Version?.ToString(3);
        var panel = new StackPanel { Spacing = 8, Width = 300 };
        panel.Children.Add(WithUiFont(new TextBlock { Text = Title, FontSize = 16 }, TextBlock.FontFamilyProperty, nameof(UiLatinFont)));
        panel.Children.Add(WithUiFont(new TextBlock { Text = $"{Label("aboutVersion")} {version}", FontSize = 12 }, TextBlock.FontFamilyProperty));
        panel.Children.Add(WithUiFont(new TextBlock { Text = Label("footer"), FontSize = 12, TextWrapping = TextWrapping.Wrap }, TextBlock.FontFamilyProperty));

        var links = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        links.Children.Add(WithUiFont(new HyperlinkButton { Content = Label("aboutSource"), NavigateUri = new Uri(repository) }, Control.FontFamilyProperty));
        links.Children.Add(WithUiFont(new HyperlinkButton { Content = Label("aboutFeedback"), NavigateUri = new Uri(repository + "/issues") }, Control.FontFamilyProperty));
        panel.Children.Add(links);
        new Flyout { Content = panel, Placement = FlyoutPlacementMode.Bottom }.ShowAt(AboutButton);
    }

    private void SetUiTypography(bool brand, bool chinese)
    {
        var fontChanged = brandFont != brand;
        var localeChanged = chineseUi != chinese;
        brandFont = brand;
        chineseUi = chinese;
        if (fontChanged)
        {
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(UiLatinFont)));
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(UiCjkFont)));
        }
        if (fontChanged || localeChanged)
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(UiFont)));
    }

    private T WithUiFont<T>(T element, DependencyProperty property, string font = nameof(UiFont)) where T : DependencyObject
    {
        BindingOperations.SetBinding(element, property, new Binding
        {
            Source = this,
            Path = new PropertyPath(font),
            Mode = BindingMode.OneWay,
        });
        return element;
    }

    private void SetBilingualText(TextBlock block, string text)
    {
        if (block.Text == text) return;
        block.Inlines.Clear();
        // 中英分别指定字体，避免 WinUI 把缺字交给系统默认字体。
        var parts = text.Split(" / ");
        for (var i = 0; i < parts.Length; i++)
        {
            var part = parts[i];
            var hasHan = false;
            foreach (var rune in part.EnumerateRunes())
            {
                if (rune.Value is >= 0x3400 and <= 0x9FFF or >= 0xF900 and <= 0xFAFF or >= 0x20000 and <= 0x323AF)
                {
                    hasHan = true;
                    break;
                }
            }
            block.Inlines.Add(WithUiFont(new Run { Text = i == 0 ? part : $" / {part}" },
                Run.FontFamilyProperty, hasHan ? nameof(UiCjkFont) : nameof(UiLatinFont)));
        }
    }

    private const double NarrowWindowWidth = 760;
    private const double MinimumWideLibraryWidth = 240;
    private const double MaximumWideLibraryWidth = 560;
    private const double ReservedPreviewWidth = 320;
    private double preferredWideLibraryWidth = 333;
    private bool narrowLayout;

    private void ApplyWindowLayout(double windowWidth)
    {
        if (windowWidth <= 0) return;
        var compact = windowWidth <= NarrowWindowWidth;
        if (narrowLayout != compact)
        {
            narrowLayout = compact;
            Grid.SetColumnSpan(HeaderBrand, compact ? 2 : 1);
            Grid.SetRow(HeaderActions, compact ? 1 : 0);
            Grid.SetColumn(HeaderActions, compact ? 0 : 1);
            Grid.SetColumnSpan(HeaderActions, compact ? 2 : 1);
            HeaderActions.HorizontalAlignment = compact ? HorizontalAlignment.Stretch : HorizontalAlignment.Right;
            HeaderActions.Margin = compact ? new Thickness(0, 6, 0, 0) : new Thickness(0);
            LibrarySplitter.Visibility = compact ? Visibility.Collapsed : Visibility.Visible;
        }

        var workspaceWidth = windowWidth - Root.Padding.Left - Root.Padding.Right;
        var width = compact
            ? Math.Min(Math.Max(130, workspaceWidth * 0.34), Math.Max(0, workspaceWidth * 0.45))
            : Math.Min(preferredWideLibraryWidth, MaximumLibraryWidth(workspaceWidth));
        if (LibraryColumnDef.Width.Value != width)
            LibraryColumnDef.Width = new GridLength(width);
    }

    private double MaximumLibraryWidth(double workspaceWidth) =>
        Math.Clamp(workspaceWidth - LibrarySplitter.Width - 12 - ReservedPreviewWidth,
            MinimumWideLibraryWidth, MaximumWideLibraryWidth); // 两侧卡片各留 6 DIP 间距。

    private void LibrarySplitter_DragDelta(object sender, DragDeltaEventArgs e)
    {
        if (narrowLayout) return;
        var width = Math.Clamp(LibraryColumnDef.Width.Value + e.HorizontalChange,
            MinimumWideLibraryWidth, MaximumLibraryWidth(WorkspaceLayout.ActualWidth));
        if (width == LibraryColumnDef.Width.Value) return;
        preferredWideLibraryWidth = width;
        LibraryColumnDef.Width = new GridLength(width);
    }

    private void Reset_Click(object sender, RoutedEventArgs e) => Command("reset");
    private void Poster_Click(object sender, RoutedEventArgs e) => Command("poster");

    private void ClientInfo_Click(object sender, RoutedEventArgs e)
    {
        if (activeFolder is null || !clientInfo.TryGetProperty("rows", out var rows)) return;
        var panel = new StackPanel { Spacing = 8, Width = 320 };
        panel.Children.Add(WithUiFont(new TextBlock { Text = Label("clientInfoTitle"), FontSize = 16 }, TextBlock.FontFamilyProperty));
        AddRow(Label("selectedDir"), activeFolder);
        foreach (var row in rows.EnumerateArray())
            AddRow(row[0].GetString() ?? "", row[1].GetString() ?? "");
        new Flyout { Content = panel, Placement = FlyoutPlacementMode.Bottom }.ShowAt(ClientInfoButton);

        void AddRow(string label, string value)
        {
            var row = new Grid { ColumnSpacing = 10 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(64) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.Children.Add(WithUiFont(new TextBlock { Text = label, Opacity = 0.7, FontSize = 12 }, TextBlock.FontFamilyProperty));
            var text = WithUiFont(new TextBlock { Text = value, IsTextSelectionEnabled = true, TextWrapping = TextWrapping.Wrap, FontSize = 12 }, TextBlock.FontFamilyProperty);
            Grid.SetColumn(text, 1);
            row.Children.Add(text);
            panel.Children.Add(row);
        }
    }

    private void Mode_Click(object sender, RoutedEventArgs e)
    {
        if (sender is RadioButton { Tag: string mode }) Command("mode", mode);
    }
    private void ViewportOption_Toggled(object sender, RoutedEventArgs e)
    {
        if (sender is ToggleSwitch { Tag: string option } toggle) Command("viewport-option", option, toggle.IsOn);
    }
    private void Filter_Changed(object sender, TextChangedEventArgs e)
    {
        var text = FilterBox.Text;
        if (text == lastFilterText) return;
        lastFilterText = text;
        if (Viewer?.CoreWebView2 is { } core)
            Post(core, new { type = "ui-command", command = "filter", value = text, filterEditRevision = ++filterEditRevision });
    }
    private void Champion_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (!applyingState && ChampionList.SelectedItem is ListViewItem item) Command("champion", (string)item.Tag);
    }
    private void Skin_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (!applyingState && SkinBox.SelectedItem is ComboBoxItem item && SkinBox.IsEnabled) Command("skin", (string)item.Tag);
    }

    private void EndFolder(CoreWebView2 core, int id, string? errorKey = null, string? errorDetail = null)
    {
        if (pendingFolder?.Id == id) pendingFolder = null;
        Post(core, new { type = "folder-end", id, saved = savedFolder is not null, error = errorKey, detail = errorDetail });
    }

    private static void Post(CoreWebView2 core, object message) =>
        core.PostWebMessageAsJson(JsonSerializer.Serialize(message));
}
