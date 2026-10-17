# Starts the backend and the app so other devices on the same Wi-Fi can open it,
# then opens the app at this PC's network address. Share links made from that
# page carry the network address, so students on the same Wi-Fi can open them.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# The address of the network adapter that is actually connected to the router.
$ip = $null
try {
  $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } |
    Select-Object -First 1).IPv4Address.IPAddress
} catch {}
if (-not $ip) {
  Write-Host "Could not find your Wi-Fi address. Are you connected to a network?" -ForegroundColor Red
  Read-Host "Press Enter to close"
  exit 1
}

$link = "http://${ip}:5173"
Write-Host ""
Write-Host "Starting the server and the app..." -ForegroundColor Cyan
Start-Process cmd -ArgumentList "/k", "title Assessment server && cd /d `"$root\server`" && npm run dev"
Start-Process cmd -ArgumentList "/k", "title Assessment app && cd /d `"$root\client`" && npm run dev"

Write-Host ""
Write-Host "Open the app on THIS PC at:  $link" -ForegroundColor Green
Write-Host "Log in there, then make the share link from History > Share settings."
Write-Host "Students must be on the same Wi-Fi."
Write-Host ""
Write-Host "If Windows asks to allow Node.js through the firewall, tick 'Private networks' and press Allow."
Write-Host "Keep the two black windows open while students take the assessment."
Start-Sleep -Seconds 8
Start-Process $link
