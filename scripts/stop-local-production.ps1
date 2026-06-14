$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$pidFile = Join-Path $root '.runtime\gateway.pid'

if (-not (Test-Path -LiteralPath $pidFile)) {
    Write-Host 'Gateway is not running.'
    exit 0
}

$gatewayPid = [int](Get-Content -LiteralPath $pidFile -Raw)
$process = Get-Process -Id $gatewayPid -ErrorAction SilentlyContinue
if ($process -and $process.ProcessName -eq 'node') {
    Stop-Process -Id $gatewayPid -Force
    Write-Host "Gateway stopped (PID $gatewayPid)."
} else {
    Write-Host 'Saved gateway process no longer exists.'
}
Remove-Item -LiteralPath $pidFile -Force
