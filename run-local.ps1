# Double-click run-local.bat. Installs what is missing (first time only), starts
# the server and the app, and opens the app in your browser.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Stop-Here($msg) {
  Write-Host ""
  Write-Host $msg -ForegroundColor Red
  Read-Host "Press Enter to close"
  exit 1
}

try { $v = (node -v) } catch { Stop-Here "Node.js is not installed. Install the LTS version from nodejs.org, then run this again." }
$major = [int]($v.TrimStart("v").Split(".")[0])
if ($major -lt 22) { Stop-Here "Node $v is too old. This project needs Node 22 or newer (nodejs.org, LTS)." }

if (-not (Test-Path "$root\server\.env")) { Stop-Here "server\.env is missing. Copy server\.env.example to server\.env and fill in your keys." }

foreach ($dir in @("server", "client")) {
  Write-Host "Checking $dir packages (the first run takes a few minutes)..." -ForegroundColor Cyan
  Push-Location "$root\$dir"
  npm install --no-audit --no-fund
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) { Stop-Here "npm install failed in $dir. Send a screenshot of the error above." }
}

Write-Host "Starting the server and the app..." -ForegroundColor Cyan
Start-Process cmd -ArgumentList "/k", "title Assessment server && cd /d `"$root\server`" && npm run dev"
Start-Process cmd -ArgumentList "/k", "title Assessment app && cd /d `"$root\client`" && npm run dev"

Write-Host ""
Write-Host "Opening http://localhost:5173 ..." -ForegroundColor Green
Write-Host "Keep the two black windows open while you use the app. Close them to stop."
Start-Sleep -Seconds 10
Start-Process "http://localhost:5173"
