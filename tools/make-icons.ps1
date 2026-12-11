# Draws the extension's logo and saves it in the sizes Chrome uses
# (extension/icons/icon16.png ... icon128.png).
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
# The logo: a white U on a blue rounded square. The top of each arm is cut
# off by a thin gap, leaving a separate cap the same width as the arm.
Add-Type -AssemblyName System.Drawing

$out = Join-Path $PSScriptRoot '..\extension\icons'
New-Item -ItemType Directory -Force $out | Out-Null

$blue = [System.Drawing.Color]::FromArgb(37, 125, 224)   # same blue as the dashboard charts

function New-RoundRect($x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# Draw once, large, then shrink to each size so the edges stay smooth.
$S = 512
$big = New-Object System.Drawing.Bitmap $S, $S
$g = [System.Drawing.Graphics]::FromImage($big)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::Transparent)
$g.FillPath((New-Object System.Drawing.SolidBrush $blue), (New-RoundRect 16 16 480 480 104))

$w = 88                     # thickness of the U
$left = 172; $right = 340   # centre lines of the two arms
$bottom = 404               # lowest point of the U
$capTop = 108; $capH = 48   # the caps on top of each arm
$gap = 20                   # the cut between each cap and its arm
$armTop = $capTop + $capH + $gap

# The U: two arms joined by a half circle, drawn as one thick white line.
$r = ($right - $left) / 2
$u = New-Object System.Drawing.Drawing2D.GraphicsPath
$u.AddLine($left, $armTop, $left, $bottom - $r)
$u.AddArc($left, $bottom - 2 * $r, 2 * $r, 2 * $r, 180, -180)
$u.AddLine($right, $bottom - $r, $right, $armTop)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), $w
$pen.StartCap = 'Flat'; $pen.EndCap = 'Flat'
$g.DrawPath($pen, $u)

# The caps: exactly as wide as the arms, lined up with them.
$g.FillRectangle([System.Drawing.Brushes]::White, ($left - $w / 2), $capTop, $w, $capH)
$g.FillRectangle([System.Drawing.Brushes]::White, ($right - $w / 2), $capTop, $w, $capH)
$g.Dispose()

foreach ($size in 16, 32, 48, 128) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $sg = [System.Drawing.Graphics]::FromImage($bmp)
  $sg.InterpolationMode = 'HighQualityBicubic'
  $sg.PixelOffsetMode = 'HighQuality'
  $sg.SmoothingMode = 'AntiAlias'
  $sg.DrawImage($big, 0, 0, $size, $size)
  $sg.Dispose()
  $bmp.Save((Join-Path $out "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
$big.Dispose()
Write-Output "Saved icons to $out"
