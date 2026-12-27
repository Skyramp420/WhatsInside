# Starts the real app on Windows and checks what tests can't: the window opens,
# the page loads, a second start doesn't open a second app, and watching for
# risky programs runs without a window. Run it only on a throwaway machine (CI),
# it ends running copies of WhatsInside.
param([string]$Exe = 'src-tauri/target/release/whatsinside.exe', [string]$Shot = 'smoke.png')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
$data = Join-Path $env:LOCALAPPDATA 'WhatsInside'
$Exe = (Resolve-Path $Exe).Path

function Window($p, $seconds) {
  for ($i = 0; $i -lt $seconds * 2; $i++) {
    $p.Refresh()
    if ($p.HasExited) { throw "Appka skončila s kódom $($p.ExitCode)" }
    if ($p.MainWindowHandle -ne 0) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}
function Texts($p) {
  $root = [Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
  $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
  $all | ForEach-Object { $_.Current.Name } | Where-Object { $_ } | Select-Object -Unique
}
function WaitText($p, $text, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    $t = @(Texts $p)
    if ($t -contains $text) { return $t }
    Start-Sleep 1
  }
  throw "V okne chýba '$text'. Je tam: $(($t | Select-Object -First 40) -join ' | ')"
}
function Stop-App { Get-Process whatsinside -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }

Stop-App
$p = Start-Process $Exe -PassThru
if (-not (Window $p 60)) { throw 'Okno sa neotvorilo' }
"Okno: $($p.MainWindowTitle)"
# A fresh Windows in English gets the app in English.
$t = WaitText $p 'Helper' 60
Start-Sleep 25
$t = @(Texts $p)
"Texty: $(($t | Select-Object -First 90) -join ' | ')"
"Jazyk: $(Get-Content (Join-Path $data 'lang.json') -Raw)"
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$img = [Drawing.Bitmap]::new($b.Width, $b.Height)
[Drawing.Graphics]::FromImage($img).CopyFromScreen(0, 0, 0, 0, $img.Size)
$img.Save((Join-Path (Get-Location) $Shot))
"Pamäť: {0:N0} MB" -f ($p.WorkingSet64 / 1MB)

$second = Start-Process $Exe -PassThru
if (-not $second.WaitForExit(15000)) { throw 'Druhé spustenie ostalo bežať' }
"Druhé spustenie sa ukončilo, beží $(@(Get-Process whatsinside).Count)"
Stop-App

# Watching: no window until the app is opened again.
Set-Content (Join-Path $data 'guard.json') '{"on":true,"with_windows":false}' -Encoding utf8NoBOM
$g = Start-Process $Exe -ArgumentList '--guard' -PassThru
Start-Sleep 12
$g.Refresh()
if ($g.HasExited) { throw "Stráženie skončilo s kódom $($g.ExitCode)" }
if ($g.MainWindowHandle -ne 0) { throw 'Stráženie otvorilo okno' }
'Stráženie beží bez okna'
Start-Process $Exe -PassThru | Out-Null
if (-not (Window $g 40)) { throw 'Okno sa zo stráženia neotvorilo' }
$null = WaitText $g 'Helper' 60
'Okno sa zo stráženia otvorilo'
# Closing the window keeps the watch running.
$null = $g.CloseMainWindow()
Start-Sleep 5
$g.Refresh()
if ($g.HasExited) { throw 'Zavretím okna sa vypla celá appka' }
'Po zavretí okna stráženie beží ďalej'
Stop-App
Remove-Item (Join-Path $data 'guard.json')
