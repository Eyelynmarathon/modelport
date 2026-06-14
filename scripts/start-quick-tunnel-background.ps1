$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$runtime = Join-Path $root '.runtime'
$pidFile = Join-Path $runtime 'tunnel.pid'
$urlFile = Join-Path $runtime 'quick-tunnel-url.txt'
$stdoutLog = Join-Path $runtime 'tunnel.stdout.log'
$stderrLog = Join-Path $runtime 'tunnel.stderr.log'
$localBinary = Join-Path $root 'tools\cloudflared.exe'
$productionEnv = Join-Path $root '.env.production'
$portLine = Get-Content $productionEnv -Encoding UTF8 | Where-Object { $_ -like 'PORT=*' } | Select-Object -First 1
$port = if ($portLine) { [int]$portLine.Substring(5) } else { 8787 }
$originUrl = "http://127.0.0.1:$port"

try {
    $health = Invoke-RestMethod "$originUrl/health" -TimeoutSec 3
    if ($health.status -ne 'ok' -or $health.admin_api_enabled) {
        throw 'Gateway is unhealthy or the remote admin API is enabled.'
    }
} catch {
    throw 'Production gateway is not ready. Run npm run prod:start first.'
}

if (-not (Test-Path $localBinary)) { throw 'tools/cloudflared.exe is missing.' }
New-Item -ItemType Directory -Path $runtime -Force | Out-Null

if (Test-Path $pidFile) {
    $existingPid = [int](Get-Content $pidFile -Raw)
    if (Get-Process -Id $existingPid -ErrorAction SilentlyContinue) {
        $existingUrl = if (Test-Path $urlFile) { Get-Content $urlFile -Raw } else { '' }
        Write-Host "Tunnel is already running: $existingUrl"
        exit 0
    }
}

Remove-Item $stdoutLog, $stderrLog, $urlFile -Force -ErrorAction SilentlyContinue
$process = Start-Process `
    -FilePath $localBinary `
    -ArgumentList 'tunnel', '--no-autoupdate', '--url', $originUrl `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -PassThru
Set-Content $pidFile $process.Id -Encoding ASCII -NoNewline

for ($attempt = 1; $attempt -le 30; $attempt++) {
    Start-Sleep -Seconds 1
    if (-not (Get-Process -Id $process.Id -ErrorAction SilentlyContinue)) {
        $details = if (Test-Path $stderrLog) { Get-Content $stderrLog -Raw } else { '' }
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        throw "Quick Tunnel exited. $details"
    }
    $logs = if (Test-Path $stderrLog) { Get-Content $stderrLog -Raw } else { '' }
    $match = [regex]::Match($logs, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($match.Success) {
        Set-Content $urlFile $match.Value -Encoding UTF8 -NoNewline
        Write-Host "Quick Tunnel started (PID $($process.Id))."
        Write-Host "Public URL: $($match.Value)"
        exit 0
    }
}

Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
throw "Timed out waiting for Quick Tunnel URL. See $stderrLog"
