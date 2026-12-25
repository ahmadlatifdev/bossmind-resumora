#Requires -Version 7.0
<#
.SYNOPSIS
  Save the Meta System User token to GCP Secret Manager (resumora-live) without
  ever putting the token in the shell history, the process command line, a
  gcloud --data-file=- pipe, or console output.

.DESCRIPTION
  Reads the token from a UTF-8 file (-TokenFile) or from the META_SYSTEM_USER_TOKEN
  environment variable, writes it to a temp UTF-8 (no BOM) file, then runs
  "gcloud secrets versions add META_SYSTEM_USER_TOKEN --data-file=<temp>".
  The secret is created automatically if it does not yet exist.

  The token value is never printed. Only a masked length is shown.

.EXAMPLE
  # Preferred: write the token to a file (Notepad), then:
  pwsh -NoProfile -File scripts/save-meta-token.ps1 -TokenFile C:\temp\meta-token.txt

.EXAMPLE
  # From an environment variable already set (NOT recommended interactively -
  # typing it into the shell can land in history):
  $env:META_SYSTEM_USER_TOKEN = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText
  pwsh -NoProfile -File scripts/save-meta-token.ps1

.EXAMPLE
  # Save and immediately re-validate scopes:
  pwsh -NoProfile -File scripts/save-meta-token.ps1 -TokenFile C:\temp\meta-token.txt -Validate
#>
[CmdletBinding()]
param(
    [string]$TokenFile = '',
    [string]$Project = 'resumora-live',
    [string]$Secret = 'META_SYSTEM_USER_TOKEN',
    [switch]$Validate
)

$ErrorActionPreference = 'Stop'

$token = $null
if ($TokenFile) {
    if (-not (Test-Path -LiteralPath $TokenFile)) {
        Write-Error "Token file not found: $TokenFile"
        exit 2
    }
    $token = [System.IO.File]::ReadAllText((Resolve-Path -LiteralPath $TokenFile)).Trim()
}
elseif ($env:META_SYSTEM_USER_TOKEN) {
    $token = $env:META_SYSTEM_USER_TOKEN.Trim()
}

if (-not $token) {
    Write-Error 'No token provided. Use -TokenFile <path> or set $env:META_SYSTEM_USER_TOKEN.'
    exit 2
}
if ($token.Length -lt 20) {
    Write-Error 'Token too short to be a valid Meta access token; refusing to save.'
    exit 2
}
if (-not $token.StartsWith('EAA')) {
    Write-Error ("Refusing to save: the provided value does not look like a Meta access token (must start with 'EAA', got prefix '" + $token.Substring(0, [Math]::Min(3, $token.Length)) + "'). Re-check -TokenFile / clipboard content.")
    exit 2
}

$tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ('save-meta-token-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
$tmpFile = Join-Path $tmpDir 'token.txt'

try {
    # UTF-8 without BOM, so gcloud reads the exact bytes.
    [System.IO.File]::WriteAllText($tmpFile, $token, [System.Text.UTF8Encoding]::new($false))

    # Create the secret if it does not already exist.
    $exists = $true
    try {
        & gcloud secrets describe $Secret --project $Project 2>$null | Out-Null
    }
    catch {
        $exists = $false
    }
    if (-not $exists) {
        Write-Host "Creating Secret Manager secret '$Secret' ..."
        & gcloud secrets create $Secret --project $Project --replication-policy automatic | Out-Null
    }

    Write-Host "Adding a new version of '$Secret' (token length $($token.Length)) ..."
    & gcloud secrets versions add $Secret --data-file $tmpFile --project $Project | Out-Null

    Write-Host "Saved. Secret '$Secret' now has a new version."
}
finally {
    # Always remove the temp file and directory.
    Remove-Item -LiteralPath $tmpFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $tmpDir -Force -ErrorAction SilentlyContinue
}

if ($Validate) {
    Write-Host 'Re-validating with scripts/meta-page-token.mjs ...'
    & node (Join-Path $PSScriptRoot 'meta-page-token.mjs') --json
    exit $LASTEXITCODE
}
