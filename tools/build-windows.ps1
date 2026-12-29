# Builds build\mockingblood.exe so that it runs on every Windows 10 or 11.
#
# A normal build needs VCRUNTIME140.dll, which a fresh Windows does not have. So this builds that part into the
# program, and uses only what belongs to Windows itself for the rest (what Microsoft calls the hybrid CRT).
# The linker takes the first vcruntime.lib it finds in the folders of LIB, so a copy of the static one goes first.
#
# Blood normally uses instructions that processors from before about 2013 do not have. BLOOD_CPU=generic avoids them.
#
# Needs Blood and the Visual Studio Build Tools.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$out = Join-Path $root 'build\mockingblood.exe'

if (-not $env:VCToolsInstallDir -or -not $env:LIB) {
    $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (-not $vs) { throw 'The Visual Studio Build Tools were not found.' }
    cmd /c "`"$vs\VC\Auxiliary\Build\vcvars64.bat`" > nul && set" | ForEach-Object {
        if ($_ -match '^(LIB|INCLUDE|VCToolsInstallDir|WindowsSdkDir|WindowsSDKVersion|UniversalCRTSdkDir|UCRTVersion)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] }
    }
}

$first = Join-Path ([IO.Path]::GetTempPath()) "mockingblood-lib-$PID"
$before = $env:LIB
$cpu = $env:BLOOD_CPU
New-Item -ItemType Directory $first | Out-Null
New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
Push-Location (Join-Path $root 'app')
try {
    Copy-Item (Join-Path $env:VCToolsInstallDir 'lib\x64\libvcruntime.lib') (Join-Path $first 'vcruntime.lib')
    $env:LIB = "$first;$before"
    $env:BLOOD_CPU = 'generic'
    blood build --release -o $out
    if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
} finally {
    $env:LIB = $before
    $env:BLOOD_CPU = $cpu
    Pop-Location
    Remove-Item -Recurse $first
}
if ([Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($out)) -match 'VCRUNTIME\d+\.dll') { throw 'The program still needs a VCRUNTIME dll.' }
'It needs nothing that Windows does not have.'
