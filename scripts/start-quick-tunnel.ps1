$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$localBinary = Join-Path $root 'tools\cloudflared.exe'
$productionEnv = Join-Path $root '.env.production'
$portLine = if (Test-Path $productionEnv) { Get-Content $productionEnv -Encoding UTF8 | Where-Object { $_ -like 'PORT=*' } | Select-Object -First 1 }
$port = if ($portLine) { [int]$portLine.Substring(5) } else { 8787 }
$originUrl = "http://127.0.0.1:$port"

try {
    $health = Invoke-RestMethod "$originUrl/health" -TimeoutSec 3
    if ($health.status -ne 'ok') { throw 'Gateway health check failed.' }
} catch {
    throw 'Local gateway is not running. Run npm run prod:start first.'
}

$cloudflared = if (Test-Path $localBinary) { $localBinary } else { (Get-Command cloudflared -ErrorAction Stop).Source }
Write-Host 'Starting a temporary public URL. Keep this terminal open.'
& $cloudflared tunnel --no-autoupdate --url $originUrl
