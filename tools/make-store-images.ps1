# Makes the pictures the Chrome Web Store asks for, from the screenshots in docs/
# and the logo in extension/icons/. Saves them in store/.
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File tools\make-store-images.ps1
#   store/screenshot-1.png ... -3.png  1280 x 800  (store screenshots)
#   store/promo-small.png               440 x 280  (small promo tile)
Add-Type -AssemblyName System.Drawing

$root = Join-Path $PSScriptRoot '..'
$out = Join-Path $root 'store'
New-Item -ItemType Directory -Force $out | Out-Null

$dark = [System.Drawing.Color]::FromArgb(11, 11, 11)     # dashboard page colour (dark mode)
$ink2 = [System.Drawing.Color]::FromArgb(156, 156, 156)  # dashboard grey text (dark mode)

function New-Canvas($w, $h, $color) {
  $b = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear($color)
  return @($b, $g)
}

# A screenshot shrunk to fit inside the space under a caption, centred on a 1280 x 800 page.
function Save-Screenshot($src, $caption, $name) {
  $c = New-Canvas 1280 800 $dark; $b = $c[0]; $g = $c[1]
  $font = New-Object System.Drawing.Font 'Segoe UI Semibold', 26
  $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'
  $g.DrawString($caption, $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, 28, 1280, 50), $fmt)
  $img = [System.Drawing.Image]::FromFile((Join-Path $root $src))
  $boxW = 1200; $boxH = 680; $top = 96
  $scale = [Math]::Min($boxW / $img.Width, $boxH / $img.Height)
  $w = [int]($img.Width * $scale); $h = [int]($img.Height * $scale)
  $g.DrawImage($img, [int]((1280 - $w) / 2), $top + [int](($boxH - $h) / 2), $w, $h)
  $img.Dispose(); $g.Dispose()
  $b.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
}

Save-Screenshot 'docs\dashboard-overview.png' 'See what you spend on Uber Eats, by month and by year' 'screenshot-1.png'
Save-Screenshot 'docs\dashboard-habits.png' 'Your top restaurants, where the money goes, and when you order' 'screenshot-2.png'
Save-Screenshot 'docs\popup.png' 'Scan in one click, stop any time, and download your orders as a spreadsheet' 'screenshot-3.png'

# Small promo tile: logo, name and a short line.
$c = New-Canvas 440 280 ([System.Drawing.Color]::FromArgb(25, 25, 25)); $b = $c[0]; $g = $c[1]
$logo = [System.Drawing.Image]::FromFile((Join-Path $root 'extension\icons\icon128.png'))
$g.DrawImage($logo, 156, 34, 128, 128); $logo.Dispose()
$fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'
$g.DrawString('Ouber-eats-scrapper', (New-Object System.Drawing.Font 'Segoe UI Semibold', 22), [System.Drawing.Brushes]::White,
  (New-Object System.Drawing.RectangleF 0, 176, 440, 40), $fmt)
$g.DrawString('Your Uber Eats spending, charted', (New-Object System.Drawing.Font 'Segoe UI', 13), (New-Object System.Drawing.SolidBrush $ink2),
  (New-Object System.Drawing.RectangleF 0, 220, 440, 30), $fmt)
$g.Dispose()
$b.Save((Join-Path $out 'promo-small.png'), [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()

Write-Output "Saved store pictures to $out"
