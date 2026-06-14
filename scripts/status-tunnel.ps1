$root = Split-Path $PSScriptRoot -Parent
$pidFile = Join-Path $root '.runtime\tunnel.pid'
$tunnelPid = if (Test-Path $pidFile) { [int](Get-Content $pidFile -Raw) } else { 0 }
$running = $tunnelPid -gt 0 -and [bool](Get-Process -Id $tunnelPid -ErrorAction SilentlyContinue)
$urlFile = Join-Path $root '.runtime\quick-tunnel-url.txt'
[PSCustomObject]@{
    Running = $running
    ProcessId = if ($running) { $tunnelPid } else { $null }
    PublicUrl = if (Test-Path $urlFile) { Get-Content $urlFile -Raw } else { $null }
    Log = Join-Path $root '.runtime\tunnel.stderr.log'
} | Format-List
