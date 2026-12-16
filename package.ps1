$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    & (Join-Path $PSScriptRoot 'build.ps1')
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $out = Join-Path $PSScriptRoot 'dist'
    [void][IO.Directory]::CreateDirectory($out)
    $bin = @('lib/Microsoft.Web.WebView2.Core.dll','lib/Microsoft.Web.WebView2.WinForms.dll','lib/WebView2Loader.dll',
        'lib/lucide-LICENSE','lib/Manrope-OFL.txt','lib/LICENSE.txt','lib/NOTICE.txt','LICENSE',
        'README.md','THIRD_PARTY.md','Devices.md','MOVEMENT.md','使用说明.txt','docs/live.jpg','docs/report.jpg')
    $source = $bin + @('.github/workflows/windows.yml','.gitattributes','.gitignore','build.ps1','package.ps1','test.ps1',
        'app.manifest','App.cs','Hid.cs','RogHid.cs','HfxHid.cs','Keyboard.cs','MouseInput.cs','PlayRecorder.cs','analysis.js','game-ui.js',
        'app.js','rog-ui.js','hfx-ui.js','rog-analysis.js','icons.js','index.html','movement.js','motion-ui.js','play.js','report.js','style.css','art/switches.py',
        'assets/icon.ico','assets/manrope.woff2','tests/analysis.test.cjs','tests/movement.test.cjs','tests/play.test.cjs',
        'tests/wasd.test.cjs','tests/recorder.cs','tests/devices.cs','tests/RogHidTests.cs','tests/rog.test.cjs','tests/HfxTests.cs','tests/hfx.test.cjs')
    foreach ($key in 'W','A','S','D') {
        $source += @("assets/$($key)base.webp","assets/$($key)cap.webp")
    }
    function New-KeyboardLabArchive([string]$name,[string[]]$files,[string]$includeSource='') {
        $dest = Join-Path $out $name
        $stream = [IO.File]::Open($dest,[IO.FileMode]::Create)
        try {
            $archive = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
            try {
                foreach ($file in $files) {
                    $path = Join-Path $PSScriptRoot $file
                    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$path,$file)
                }
                if ($includeSource) {
                    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $out $includeSource),$includeSource)
                }
            } finally { $archive.Dispose() }
        } finally { $stream.Dispose() }
        Get-FileHash -Algorithm SHA256 -LiteralPath $dest
    }
    New-KeyboardLabArchive 'keyboardLab-Source.zip' $source
    New-KeyboardLabArchive 'keyboardLab-Windows-x64.zip' ($bin + 'keyboardLab.exe') 'keyboardLab-Source.zip'
} finally {Pop-Location}
