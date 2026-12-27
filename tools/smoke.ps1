# Starts the real app on Windows and checks what tests can't: the window opens,
# the page loads, a second start doesn't open a second app, and watching for
# risky programs runs without a window. Run it only on a throwaway machine (CI),
# it ends running copies of WhatsInside.
param([string]$Exe = 'src-tauri/target/release/whatsinside.exe', [string]$Shot = 'smoke.png')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
$data = Join-Path $env:LOCALAPPDATA 'WhatsInside'
$Exe = (Resolve-Path $Exe).Path

# Helper windows of the tray and the single-instance check don't count, so the
# window is found by its title.
Add-Type -Namespace Win -Name U -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowW(IntPtr cls, string title);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
'@
function Handle { $h = [Win.U]::FindWindowW([IntPtr]::Zero, 'WhatsInside'); if ([Win.U]::IsWindowVisible($h)) { $h } else { [IntPtr]::Zero } }
function Window($p, $seconds) {
  for ($i = 0; $i -lt $seconds * 2; $i++) {
    if ($p.HasExited) { throw "Appka skončila s kódom $($p.ExitCode)" }
    if ((Handle) -ne [IntPtr]::Zero) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}
function Texts {
  $h = Handle
  if ($h -eq [IntPtr]::Zero) { return }
  $root = [Windows.Automation.AutomationElement]::FromHandle($h)
  $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
  $all | ForEach-Object { $_.Current.Name } | Where-Object { $_ } | Select-Object -Unique
}
function WaitText($text, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    $t = @(Texts)
    if ($t -contains $text) { return $t }
    Start-Sleep 1
  }
  throw "V okne chýba '$text'. Je tam: $(($t | Select-Object -First 40) -join ' | ')"
}
function Stop-App { Get-Process whatsinside -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }

Stop-App
$p = Start-Process $Exe -PassThru
if (-not (Window $p 60)) { throw 'Okno sa neotvorilo' }
'Okno sa otvorilo'
# A fresh Windows in English gets the app in English.
$t = WaitText 'Helper' 60
Start-Sleep 25
$t = @(Texts)
"Texty: $(($t | Select-Object -First 90) -join ' | ')"
"Jazyk: $(Get-Content (Join-Path $data 'lang.json') -Raw)"
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$img = [Drawing.Bitmap]::new($b.Width, $b.Height)
[Drawing.Graphics]::FromImage($img).CopyFromScreen(0, 0, 0, 0, $img.Size)
$img.Save((Join-Path (Get-Location) $Shot))
$p.Refresh()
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
if ((Handle) -ne [IntPtr]::Zero) { throw 'Stráženie otvorilo okno' }
'Stráženie beží bez okna'
Start-Process $Exe -PassThru | Out-Null
if (-not (Window $g 40)) { throw 'Okno sa zo stráženia neotvorilo' }
$null = WaitText 'Helper' 60
'Okno sa zo stráženia otvorilo'
# Closing the window keeps the watch running.
$null = [Win.U]::PostMessageW((Handle), 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
Start-Sleep 5
$g.Refresh()
if ($g.HasExited) { throw 'Zavretím okna sa vypla celá appka' }
if ((Handle) -ne [IntPtr]::Zero) { throw 'Okno sa nezavrelo' }
'Po zavretí okna stráženie beží ďalej'
$null = Start-Process $Exe -PassThru
if (-not (Window $g 40)) { throw 'Okno sa po zavretí znova neotvorilo' }
'Okno sa dá otvoriť znova'
Stop-App

# Without watching, closing the window ends everything.
Set-Content (Join-Path $data 'guard.json') '{"on":false,"with_windows":false}' -Encoding utf8NoBOM
$n = Start-Process $Exe -PassThru
if (-not (Window $n 60)) { throw 'Okno sa neotvorilo' }
Start-Sleep 5
$null = [Win.U]::PostMessageW((Handle), 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
if (-not $n.WaitForExit(15000)) { throw 'Appka beží aj po zavretí okna' }
'Bez stráženia sa zavretím okna skončí všetko'
Stop-App
Remove-Item (Join-Path $data 'guard.json')
