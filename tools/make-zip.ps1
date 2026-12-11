# Packs the extension folder into the zip file you upload to the Chrome Web Store:
#   dist\ouber-eats-scrapper-<version>.zip   (version read from manifest.json)
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File tools\make-zip.ps1
# Remember to raise "version" in extension\manifest.json before each new upload.
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$src = Join-Path $root 'extension'
$version = (Get-Content (Join-Path $src 'manifest.json') -Raw | ConvertFrom-Json).version
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "ouber-eats-scrapper-$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Confirm:$false }

# Built by hand (not Compress-Archive) so paths inside the zip use "/" like
# "icons/icon16.png", which is what Chrome expects.
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  Get-ChildItem $src -Recurse -File | ForEach-Object {
    $name = $_.FullName.Substring($src.Length + 1).Replace('\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $name, 'Optimal') | Out-Null
  }
} finally {
  $zip.Dispose()
}
Write-Output "Made $zipPath"
