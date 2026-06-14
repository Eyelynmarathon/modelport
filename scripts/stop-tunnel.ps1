$root = Split-Path $PSScriptRoot -Parent
$pidFile = Join-Path $root '.runtime\tunnel.pid'
if (-not (Test-Path $pidFile)) { Write-Host 'Tunnel is not running.'; exit 0 }
$tunnelPid = [int](Get-Content $pidFile -Raw)
$process = Get-Process -Id $tunnelPid -ErrorAction SilentlyContinue
if ($process -and $process.ProcessName -like 'cloudflared*') {
    Stop-Process -Id $tunnelPid -Force
    Write-Host "Tunnel stopped (PID $tunnelPid)."
}
Remove-Item $pidFile -Force
Remove-Item (Join-Path $root '.runtime\quick-tunnel-url.txt') -Force -ErrorAction SilentlyContinue
