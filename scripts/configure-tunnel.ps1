$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$target = Join-Path $root '.env.tunnel'
$secureToken = Read-Host 'Enter the Cloudflare Tunnel token' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)

try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    if ([string]::IsNullOrWhiteSpace($token) -or $token.Length -lt 40) {
        throw 'The Tunnel token appears to be invalid.'
    }
    Set-Content -LiteralPath $target -Value "CLOUDFLARE_TUNNEL_TOKEN=$token" -Encoding UTF8 -NoNewline
    Write-Host 'Tunnel token saved to .env.tunnel without printing it.'
} finally {
    if ($bstr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    $token = $null
    $secureToken = $null
}
