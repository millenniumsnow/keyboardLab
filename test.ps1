$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $cases = (Get-ChildItem -LiteralPath tests -Filter '*.test.cjs').FullName
    & node --test @cases
    if ($LASTEXITCODE -ne 0) { throw 'JavaScript tests failed' }
    $compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    foreach ($test in 'devices','recorder','RogHidTests','HfxTests') {
        $exe = Join-Path $env:TEMP ("keyboardLab-test-" + [Guid]::NewGuid().ToString('N') + '.exe')
        try {
            & $compiler /nologo /codepage:65001 /platform:x64 /r:System.Web.Extensions.dll "/out:$exe" Keyboard.cs Hid.cs RogHid.cs HfxHid.cs PlayRecorder.cs "tests\$test.cs"
            if ($LASTEXITCODE -ne 0) {throw "Compilation failed: $test"}
            & $exe
            if ($LASTEXITCODE -ne 0) {throw "Test failed: $test"}
        } finally {
            if (Test-Path -LiteralPath $exe) {Remove-Item -LiteralPath $exe}
        }
    }
} finally {Pop-Location}
