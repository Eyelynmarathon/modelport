$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$runtime = Join-Path $root '.runtime'
$pidFile = Join-Path $runtime 'gateway.pid'
$stdoutLog = Join-Path $runtime 'gateway.stdout.log'
$stderrLog = Join-Path $runtime 'gateway.stderr.log'
$envFile = Join-Path $root '.env.production'

if (-not (Test-Path -LiteralPath $envFile)) {
    throw '.env.production does not exist. Run npm run setup:production first.'
}

New-Item -ItemType Directory -Path $runtime -Force | Out-Null
$portLine = Get-Content -LiteralPath $envFile -Encoding UTF8 | Where-Object { $_ -like 'PORT=*' } | Select-Object -First 1
$port = if ($portLine) { [int]$portLine.Substring(5) } else { 8787 }
$localUrl = "http://127.0.0.1:$port"

if (Test-Path -LiteralPath $pidFile) {
    $existingPid = [int](Get-Content -LiteralPath $pidFile -Raw)
    if (Get-Process -Id $existingPid -ErrorAction SilentlyContinue) {
        Write-Host "Gateway is already running (PID $existingPid)."
        exit 0
    }
    Remove-Item -LiteralPath $pidFile -Force
}

$node = Get-Command node -ErrorAction Stop
$process = Start-Process `
    -FilePath $node.Source `
    -ArgumentList '--env-file=.env.production', 'src/index.js' `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -PassThru

Set-Content -LiteralPath $pidFile -Value $process.Id -Encoding ASCII -NoNewline

for ($attempt = 1; $attempt -le 15; $attempt++) {
    Start-Sleep -Milliseconds 400
    if (-not (Get-Process -Id $process.Id -ErrorAction SilentlyContinue)) {
        $errorText = if (Test-Path $stderrLog) { Get-Content -LiteralPath $stderrLog -Raw } else { '' }
        Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
        throw "Gateway exited during startup. $errorText"
    }
    try {
        $health = Invoke-RestMethod "$localUrl/health" -TimeoutSec 2
        if ($health.status -eq 'ok') {
            Write-Host "Gateway started (PID $($process.Id))."
            Write-Host "Local URL: $localUrl"
            exit 0
        }
    } catch {
        # Retry while Node initializes.
    }
}

Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
throw "Gateway did not become healthy. See $stderrLog"
