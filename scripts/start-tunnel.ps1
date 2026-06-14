$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$runtime = Join-Path $root '.runtime'
$pidFile = Join-Path $runtime 'tunnel.pid'
$stdoutLog = Join-Path $runtime 'tunnel.stdout.log'
$stderrLog = Join-Path $runtime 'tunnel.stderr.log'
$tokenFile = Join-Path $root '.env.tunnel'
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

if (-not (Test-Path -LiteralPath $tokenFile)) {
    throw '.env.tunnel does not exist. Run npm run configure:tunnel first.'
}

$cloudflared = if (Test-Path -LiteralPath $localBinary) {
    $localBinary
} else {
    (Get-Command cloudflared -ErrorAction Stop).Source
}

$tokenLine = Get-Content -LiteralPath $tokenFile -Encoding UTF8 | Where-Object { $_ -like 'CLOUDFLARE_TUNNEL_TOKEN=*' } | Select-Object -First 1
$token = $tokenLine.Substring('CLOUDFLARE_TUNNEL_TOKEN='.Length).Trim()
if (-not $token) { throw 'Tunnel token is empty.' }

New-Item -ItemType Directory -Path $runtime -Force | Out-Null
if (Test-Path $pidFile) {
    $existingPid = [int](Get-Content $pidFile -Raw)
    if (Get-Process -Id $existingPid -ErrorAction SilentlyContinue) {
        Write-Host "Tunnel is already running (PID $existingPid)."
        exit 0
    }
    Remove-Item $pidFile -Force
}

$process = Start-Process `
    -FilePath $cloudflared `
    -ArgumentList 'tunnel', '--no-autoupdate', 'run', '--token', $token `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -PassThru

Set-Content -LiteralPath $pidFile -Value $process.Id -Encoding ASCII -NoNewline
Start-Sleep -Seconds 2
if (-not (Get-Process -Id $process.Id -ErrorAction SilentlyContinue)) {
    $errorText = if (Test-Path $stderrLog) { Get-Content $stderrLog -Raw } else { '' }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    throw "Tunnel exited during startup. $errorText"
}

Write-Host "Cloudflare Tunnel started (PID $($process.Id))."
Write-Host "Logs: $stderrLog"
