param([string]$OutputDirectory = (Join-Path $PWD 'artifacts'))

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$version = (Get-Content (Join-Path $repo 'LOLModelViewer.Webui/package.json') -Raw | ConvertFrom-Json).version
$name = "LOLModelViewer-$version-win-x64"
$output = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$publish = Join-Path $output "$name-$([guid]::NewGuid().ToString('N'))"
$zip = Join-Path $output "$name.zip"

try {
    dotnet publish (Join-Path $repo 'LOLModelViewer.Winui/LOLModelViewer.Winui.csproj') `
        -c Release -p:Platform=x64 -r win-x64 --self-contained true -o $publish
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed ($LASTEXITCODE)." }

    $required = @(
        'LOLModelViewer.Winui.exe', 'LOLModelViewer.Winui.pri', 'Webui/index.html',
        'Webui/brand/helm.ico', 'Webui/brand/helm-header.png', 'Webui/wasm/texture2ddecoder.wasm'
    )
    foreach ($file in $required) {
        if (-not (Test-Path -LiteralPath (Join-Path $publish $file) -PathType Leaf)) {
            throw "Missing publish file: $file"
        }
    }
    $gameFiles = Get-ChildItem -LiteralPath $publish -Recurse -Force -File |
        Where-Object Name -Match '\.(wad(\.client)?|skn|skl|anm|dds|tex|glb|gltf)$'
    if ($gameFiles) { throw 'The package must not contain game assets.' }

    Compress-Archive -Path (Join-Path $publish '*') -DestinationPath $zip -Force
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$zip.sha256" -Value "$hash  $name.zip" -Encoding ascii
    Write-Host "SHA256 ($name.zip) = $hash"
}
finally {
    if (Test-Path -LiteralPath $publish) { Remove-Item -LiteralPath $publish -Recurse -Force }
}
