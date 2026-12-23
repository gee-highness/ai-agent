# Installs AI Agent as a program: icon + Start Menu shortcuts (use -Uninstall to remove, -Desktop to also add a desktop shortcut).
param([switch]$Uninstall, [switch]$Desktop)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$programs = [Environment]::GetFolderPath('Programs')
$folder = Join-Path $programs 'AI Agent'
$assets = Join-Path $dir 'assets'
$ico = Join-Path $assets 'deepseek-agent.ico'

if ($Uninstall) {
  if (Test-Path $folder) { Remove-Item -Recurse -Force $folder }
  $d = Join-Path ([Environment]::GetFolderPath('Desktop')) 'AI Agent.lnk'
  if (Test-Path $d) { Remove-Item -Force $d }
  Write-Output "Removed the Start Menu entry."
  exit 0
}

# ---- icon (a blue circle with a D), stored as a PNG-in-ICO ----
New-Item -ItemType Directory -Force -Path $assets | Out-Null
Add-Type -AssemblyName System.Drawing
$bmp = New-Object Drawing.Bitmap 256, 256
$g = [Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAlias'
$g.Clear([Drawing.Color]::Transparent)
$g.FillEllipse((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 77, 141, 255))), 8, 8, 240, 240)
$font = New-Object Drawing.Font('Segoe UI', 130, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
$sf = New-Object Drawing.StringFormat; $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
$g.DrawString('D', $font, [Drawing.Brushes]::White, (New-Object Drawing.RectangleF 0, 4, 256, 256), $sf)
$g.Dispose()
$ms = New-Object IO.MemoryStream
$bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png)
$png = $ms.ToArray()
$out = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$png.Length); $w.Write([uint32]22)
$w.Write($png); $w.Flush()
[IO.File]::WriteAllBytes($ico, $out.ToArray())

# ---- shortcuts ----
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$ws = New-Object -ComObject WScript.Shell
function New-Link($path, $target, $arguments, $desc) {
  $sc = $ws.CreateShortcut($path)
  $sc.TargetPath = $target; $sc.Arguments = $arguments; $sc.WorkingDirectory = $dir
  $sc.IconLocation = "$ico,0"; $sc.Description = $desc; $sc.Save()
}
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
New-Link (Join-Path $folder 'AI Agent.lnk') $wscript ('"' + (Join-Path $dir 'launch.vbs') + '"') 'Claude-Code-style coding agent that uses your AI login'
New-Link (Join-Path $folder 'Stop AI Agent.lnk') $ps ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $dir 'stop.ps1') + '"') 'Stops the AI Agent background server'
if ($Desktop) { New-Link (Join-Path ([Environment]::GetFolderPath('Desktop')) 'AI Agent.lnk') $wscript ('"' + (Join-Path $dir 'launch.vbs') + '"') 'AI Agent' }
Get-ChildItem $folder | ForEach-Object { Write-Output ("Created: " + $_.FullName) }
