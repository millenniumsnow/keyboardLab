$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $utf8 = [System.Text.UTF8Encoding]::new($false)
    $html = [IO.File]::ReadAllText("$PSScriptRoot\index.html")
    $css = [IO.File]::ReadAllText("$PSScriptRoot\style.css")
    $html = $html.Replace('<link rel="stylesheet" href="style.css">', "<style>$css</style>")
    foreach ($file in (Get-ChildItem -LiteralPath assets -File)) {
        if ($file.Extension -eq '.ico') {continue}
        $type = if ($file.Extension -eq '.woff2') {'font/woff2'} else {'image/webp'}
        $data = [Convert]::ToBase64String([IO.File]::ReadAllBytes($file.FullName))
        $html = $html.Replace("assets/$($file.Name)", "data:$type;base64,$data")
    }
    foreach ($file in @("icons.js","analysis.js","movement.js","rog-analysis.js","play.js","rog-ui.js","hfx-ui.js","motion-ui.js","app.js","game-ui.js","report.js")) {
        $script = [IO.File]::ReadAllText("$PSScriptRoot\$file")
        $html = $html.Replace(" src=""$file""></script>", ">" + [Environment]::NewLine + $script + [Environment]::NewLine + "</script>")
    }
    $tempFile = Join-Path $env:TEMP ("keyboardLab-" + [Guid]::NewGuid().ToString('N') + ".html")
    [IO.File]::WriteAllText($tempFile,$html,$utf8)
    $compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    & $compiler /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ /out:keyboardLab.exe /win32icon:assets\icon.ico /win32manifest:app.manifest /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:lib\Microsoft.Web.WebView2.Core.dll /r:lib\Microsoft.Web.WebView2.WinForms.dll "/resource:$tempFile,app.html" App.cs Keyboard.cs Hid.cs RogHid.cs HfxHid.cs PlayRecorder.cs MouseInput.cs
    if ($LASTEXITCODE -ne 0) {throw "Build failed"}
    Get-Item -LiteralPath 'keyboardLab.exe' | Select-Object FullName,Length
} finally {
    if ($tempFile -and (Test-Path -LiteralPath $tempFile)) {Remove-Item -LiteralPath $tempFile}
    Pop-Location
}
