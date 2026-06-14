$ErrorActionPreference = 'Stop'

$envPath = Join-Path (Get-Location) '.env'
if (-not (Test-Path -LiteralPath $envPath)) {
    throw '.env does not exist. Run npm run setup first.'
}

$secureKey = Read-Host 'Enter the newly rotated MiMo API key' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)

try {
    $plainKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    if ([string]::IsNullOrWhiteSpace($plainKey) -or $plainKey.Length -lt 20) {
        throw 'The MiMo API key appears to be invalid.'
    }

    $content = Get-Content -Raw -LiteralPath $envPath -Encoding UTF8
    if ($content -match '(?m)^MIMO_API_KEY=') {
        $content = $content -replace '(?m)^MIMO_API_KEY=.*$', "MIMO_API_KEY=$plainKey"
    } else {
        $content = $content.TrimEnd() + "`r`nMIMO_API_KEY=$plainKey`r`n"
    }

    # The token-plan key is not enabled for the public gateway by this script.
    if ($content -match '(?m)^ENABLE_MIMO_TOOL_MODE=') {
        $content = $content -replace '(?m)^ENABLE_MIMO_TOOL_MODE=.*$', 'ENABLE_MIMO_TOOL_MODE=false'
    } else {
        $content = $content.TrimEnd() + "`r`nENABLE_MIMO_TOOL_MODE=false`r`n"
    }

    Set-Content -LiteralPath $envPath -Value $content -Encoding UTF8 -NoNewline
    Write-Host 'MiMo key saved to .env without printing it.'
    Write-Host 'ENABLE_MIMO_TOOL_MODE remains false because the token plan is not licensed for an application backend.'
} finally {
    if ($bstr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    $plainKey = $null
    $secureKey = $null
}
