# Installs Kaarjoo on a clean Windows machine (CI) and checks what a person's first run does
# (2026-12-07). Earlier, a setup that worked on the build machine stopped elsewhere ("WebView2Loader.dll
# was not found"), and a GitHub-built app closed at once on an existing database; both are the kind
# of failure this catches before a release:
#   1. Kaarjoo-Setup.exe (the file people download) starts and shows its window;
#   2. the app's installer installs silently for the current user;
#   3. the app opens and stays open, with its engine running, and creates its database;
#   4. it opens again on that database (a second start);
#   5. the uninstaller removes the app and keeps the person's data.
# Results, logs and screenshots go to eval/smoke-artifacts/windows-app-check/. Exits 1 if any check fails.
#
# Usage: scripts/windows-app-check.ps1 -BuiltDir <folder holding the NSIS installer and Kaarjoo-Setup>
param([Parameter(Mandatory = $true)][string]$BuiltDir)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$Out = Join-Path $Root 'eval/smoke-artifacts/windows-app-check'
Remove-Item -Recurse -Force $Out -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $Out | Out-Null
$script:Failed = $false
function Pass([string]$m) { "PASS: $m" | Tee-Object -FilePath (Join-Path $Out 'summary.txt') -Append }
function Fail([string]$m) { Write-Host "::error::FAIL: $m"; "FAIL: $m" | Out-File -FilePath (Join-Path $Out 'summary.txt') -Append; $script:Failed = $true }

function Save-Screen([string]$name) {
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $bmp.Save((Join-Path $Out "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
  } catch { Write-Host "(no screenshot: $($_.Exception.Message))" }
}

$os = Get-CimInstance Win32_OperatingSystem
Write-Host "This machine: $($os.Caption) $($os.Version)"

$nsis = Get-ChildItem -Path $BuiltDir -Recurse -Filter '*_x64-setup.exe' | Select-Object -First 1
$setup = Get-ChildItem -Path $BuiltDir -Recurse -Filter 'Kaarjoo-Setup-*.exe' | Select-Object -First 1
if (-not $nsis) { Fail "no NSIS installer (*_x64-setup.exe) in $BuiltDir"; exit 1 }

# 1. The downloadable setup starts and shows its window (it is closed again before installing).
if ($setup) {
  $p = Start-Process -FilePath $setup.FullName -PassThru
  Start-Sleep -Seconds 15
  $p.Refresh()
  if ($p.HasExited) {
    Fail ("Kaarjoo-Setup.exe closed at once (exit code {0:X8})" -f $p.ExitCode)
  } else {
    Save-Screen 'kaarjoo-setup-window'
    if ($p.MainWindowTitle -like '*Kaarjoo*') { Pass "Kaarjoo-Setup.exe opens its window: '$($p.MainWindowTitle)'" }
    else { Pass "Kaarjoo-Setup.exe is running (window title: '$($p.MainWindowTitle)')" }
    Stop-Process -Id $p.Id -Force
  }
} else {
  Write-Host '(no Kaarjoo-Setup.exe in this build; skipped)'
}

# 2. Silent install for the current user, as Kaarjoo-Setup does.
$install = Join-Path $env:LOCALAPPDATA 'Kaarjoo'
$data = Join-Path $env:APPDATA 'com.kaarjoo.desktop'
$p = Start-Process -FilePath $nsis.FullName -ArgumentList '/S' -Wait -PassThru
$exe = Join-Path $install 'kaarjoo-desktop.exe'
if ($p.ExitCode -eq 0 -and (Test-Path $exe)) { Pass "installed silently into $install" } else { Fail "silent install failed (exit $($p.ExitCode)); $exe exists: $(Test-Path $exe)"; exit 1 }
foreach ($f in @('node.exe', 'engine\bundle.mjs', 'uninstall.exe')) {
  if (Test-Path (Join-Path $install $f)) { Pass "installed: $f" } else { Fail "missing after install: $f" }
}
if (Test-Path (Join-Path $install 'export_bindings.exe')) { Fail 'the bindings generator was installed with the app' }

function Test-Start([string]$label, [int]$seconds) {
  $app = Start-Process -FilePath $exe -PassThru
  Start-Sleep -Seconds $seconds
  $app.Refresh()
  if ($app.HasExited) {
    Fail ("app ($label) closed within $seconds s (exit code {0:X8})" -f $app.ExitCode)
  } else {
    Pass "app ($label) still open after $seconds s"
    Save-Screen "app-$label"
    $engine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like "$install*" }
    if ($engine) { Pass "engine ($label) running beside the app" } else { Fail "engine ($label) not running beside the app" }
    # Ended as Task Manager or a crash ends it: the engine must not stay behind holding memory.
    Stop-Process -Id $app.Id -Force
    for ($i = 0; $i -lt 15; $i++) {
      $left = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like "$install*" }
      if (-not $left) { break }
      Start-Sleep -Seconds 1
    }
    if ($left) { Fail "engine ($label) kept running after the app was ended" } else { Pass "engine ($label) stopped when the app was ended" }
  }
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like "$install*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 3
}

# 3 and 4. First start (new database), then a second start on that database.
Test-Start 'first start' 45
Test-Start 'second start' 30

$logs = Join-Path $data 'logs'
if (Test-Path $logs) {
  Copy-Item -Path (Join-Path $logs '*.log') -Destination $Out -ErrorAction SilentlyContinue
  $text = Get-Content -Path (Join-Path $logs 'kaarjoo*.log') -Raw -ErrorAction SilentlyContinue
  if ($text -match 'migrations applied successfully') { Pass 'database created and opened' } else { Fail 'database not opened (see logs)' }
  if (Test-Path (Join-Path $logs 'kaarjoo-panic.log')) { Fail "the app logged a panic: $((Get-Content (Join-Path $logs 'kaarjoo-panic.log') -TotalCount 3) -join ' ')" }
} else {
  Fail "the app wrote no logs at $logs"
}

# 5. Uninstall silently: the app goes, the person's data stays.
$un = Start-Process -FilePath (Join-Path $install 'uninstall.exe') -ArgumentList '/S' -Wait -PassThru
for ($i = 0; $i -lt 45 -and (Test-Path $exe); $i++) { Start-Sleep -Seconds 2 }
if (-not (Test-Path $exe)) { Pass 'uninstalled: the app is gone' } else { Fail "uninstall left the app in place (exit $($un.ExitCode))" }
if (Test-Path (Join-Path $data 'kaarjoo.db')) { Pass 'the person''s data is kept after uninstalling' } else { Fail 'uninstalling removed the person''s data' }

''
'== Summary =='
Get-Content (Join-Path $Out 'summary.txt')
if ($script:Failed) { exit 1 }
exit 0
