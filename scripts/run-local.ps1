$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$envFile = Join-Path $root '.env.production'
if (-not (Test-Path -LiteralPath $envFile)) {
    Write-Host 'Production config is missing. Creating it now...' -ForegroundColor Yellow
    & node (Join-Path $root 'scripts\setup-production.js') 'rmxy-lyh.com'
}

$portLine = Get-Content -LiteralPath $envFile -Encoding UTF8 | Where-Object { $_ -like 'PORT=*' } | Select-Object -First 1
$port = if ($portLine) { [int]$portLine.Substring(5) } else { 8787 }
$url = "http://127.0.0.1:$port"

$browserHelper = @"
`$ErrorActionPreference = 'SilentlyContinue'
for (`$attempt = 1; `$attempt -le 30; `$attempt++) {
    Start-Sleep -Milliseconds 400
    try {
        `$health = Invoke-RestMethod '$url/health' -TimeoutSec 1
        if (`$health.status -eq 'ok') {
            Start-Process '$url'
            exit 0
        }
    } catch { }
}
"@

$encodedHelper = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($browserHelper))
Start-Process powershell `
    -ArgumentList '-NoProfile', '-EncodedCommand', $encodedHelper `
    -WindowStyle Hidden | Out-Null

Write-Host ''
Write-Host 'ModelPort is starting...' -ForegroundColor Cyan
Write-Host "Website: $url" -ForegroundColor Green
Write-Host 'Keep this terminal open. Press Ctrl+C to stop the website.' -ForegroundColor Yellow
Write-Host ''

Set-Location $root
& node '--env-file=.env.production' 'src/index.js'
if ($LASTEXITCODE -ne 0) {
    throw "ModelPort exited with code $LASTEXITCODE"
}
