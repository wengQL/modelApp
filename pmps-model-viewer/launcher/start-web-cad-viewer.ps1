$ErrorActionPreference = "Stop"

$projectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$configPath = Join-Path $projectRoot "launcher.config.json"

if (-not (Test-Path -LiteralPath $configPath)) {
  throw "Config file not found: $configPath"
}

$configText = [System.Text.Encoding]::UTF8.GetString([System.IO.File]::ReadAllBytes($configPath))
$config = $configText | ConvertFrom-Json
$modelDirValue = $config.'MODEL-DIR'
if ($null -eq $modelDirValue) {
  $modelDirValue = $config.MODEL_DIR
}
$modelDir = [string]$modelDirValue
$port = if ($config.PORT) { [int]$config.PORT } else { 8080 }
$hostName = if ($config.HOST) { [string]$config.HOST } else { "0.0.0.0" }
$openBrowserValue = $config.'OPEN-BROWSER'
if ($null -eq $openBrowserValue) {
  $openBrowserValue = $config.OPEN_BROWSER
}
$openBrowser = if ($null -ne $openBrowserValue) { [bool]$openBrowserValue } else { $true }

if ([string]::IsNullOrWhiteSpace($modelDir)) {
  throw "MODEL_DIR is empty in launcher.config.json"
}

if (-not (Test-Path -LiteralPath $modelDir)) {
  New-Item -ItemType Directory -Force -Path $modelDir | Out-Null
}

$distIndex = Join-Path $projectRoot "dist\index.html"
if (-not (Test-Path -LiteralPath $distIndex)) {
  Write-Host "dist not found, building project..." -ForegroundColor Yellow
  Push-Location $projectRoot
  try {
    npm run build
  } finally {
    Pop-Location
  }
}

$env:MODEL_DIR = (Resolve-Path -LiteralPath $modelDir).Path
$env:PORT = [string]$port
$env:HOST = $hostName

$browserUrl = "http://localhost:$port"

Write-Host ""
Write-Host "Web CAD Viewer" -ForegroundColor Cyan
Write-Host "Project:   $projectRoot"
Write-Host "MODEL_DIR: $env:MODEL_DIR"
Write-Host "URL:       $browserUrl"
Write-Host ""
Write-Host "Admin: admin / cjms"
Write-Host "Press Ctrl+C to stop the server."
Write-Host ""

if ($openBrowser) {
  Start-Process $browserUrl
}

Push-Location $projectRoot
try {
  npm run serve
} finally {
  Pop-Location
}
