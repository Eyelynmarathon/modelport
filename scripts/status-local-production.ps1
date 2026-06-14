$root = Split-Path $PSScriptRoot -Parent
$pidFile = Join-Path $root '.runtime\gateway.pid'
$envFile = Join-Path $root '.env.production'
$portLine = if (Test-Path $envFile) { Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -like 'PORT=*' } | Select-Object -First 1 }
$port = if ($portLine) { [int]$portLine.Substring(5) } else { 8787 }
$localUrl = "http://127.0.0.1:$port"
$gatewayPid = if (Test-Path $pidFile) { [int](Get-Content -LiteralPath $pidFile -Raw) } else { 0 }
$running = $gatewayPid -gt 0 -and [bool](Get-Process -Id $gatewayPid -ErrorAction SilentlyContinue)
$health = $null

if (-not $running -and (Test-Path $pidFile)) {
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
}

if ($running) {
    try { $health = Invoke-RestMethod "$localUrl/health" -TimeoutSec 3 } catch { }
}

[PSCustomObject]@{
    Running = $running
    ProcessId = if ($running) { $gatewayPid } else { $null }
    Healthy = $health.status -eq 'ok'
    ModelsAvailable = $health.models_available
    LocalUrl = $localUrl
} | Format-List

if (-not $running) {
    Write-Host 'Start the reliable foreground server with: npm run local' -ForegroundColor Yellow
}
