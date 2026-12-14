# Copies the tracked templates into the gitignored files Marquee reads:
# config.example/ to config/, and .env.example to .env. Leaves existing files alone.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

if (Test-Path config) {
    Write-Host 'config/ already exists; left it alone.'
} else {
    Copy-Item config.example config -Recurse
    Write-Host 'Created config/ from config.example/. Edit config/dashboard.yaml.'
}

if (Test-Path .env) {
    Write-Host '.env already exists; left it alone.'
} else {
    Copy-Item .env.example .env
    Write-Host 'Created .env from .env.example. Put API keys and passwords there.'
}
