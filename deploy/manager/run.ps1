param([ValidateSet('up','setup','pull','status','logs','stop')][string]$Action='up')
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$imageRepository = if ($env:DINNER_IMAGE_REPOSITORY) { $env:DINNER_IMAGE_REPOSITORY } else { 'tientran05/dinnerdeserve' }
$imageVersion = if ($env:DINNER_IMAGE_VERSION) { $env:DINNER_IMAGE_VERSION } else { (Get-Content -Raw -LiteralPath 'VERSION').Trim() }
$setupImage = if ($env:DINNER_SETUP_IMAGE) { $env:DINNER_SETUP_IMAGE } else { "${imageRepository}:setup-${imageVersion}" }
if (-not (Test-Path -LiteralPath 'settings.env')) {
    Copy-Item -LiteralPath 'settings.env.example' -Destination 'settings.env'
    Write-Host 'Fill the six Supabase service URLs and two observer migration URLs in settings.env, then run again.'
    exit 0
}
if ($Action -in @('up','setup')) {
    docker run --rm --entrypoint node --mount "type=bind,source=$PSScriptRoot,target=/deploy" `
        $setupImage /deploy/configure-supabase.mjs validate
    if ($LASTEXITCODE -ne 0) { throw 'Supabase settings are incomplete or invalid. No runtime configuration was changed.' }
    docker run --rm --mount "type=bind,source=$PSScriptRoot,target=/deploy" `
        -e "DINNER_IMAGE_REPOSITORY=$imageRepository" -e "DINNER_IMAGE_VERSION=$imageVersion" `
        $setupImage configure
    if ($LASTEXITCODE -ne 0) { throw 'Manager setup failed. settings.env was preserved.' }
    docker run --rm --entrypoint node --mount "type=bind,source=$PSScriptRoot,target=/deploy" `
        $setupImage /deploy/configure-supabase.mjs apply
    if ($LASTEXITCODE -ne 0) { throw 'Applying Supabase configuration failed.' }
    docker compose config --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Generated Compose configuration is invalid.' }
}
if ($Action -eq 'pull') {
    docker compose pull
    if ($LASTEXITCODE -ne 0) { throw 'Image pull failed.' }
}
switch ($Action) {
    'up' { docker compose up -d --no-build --pull missing --wait --wait-timeout 240 }
    'status' { docker compose ps -a }
    'logs' { docker compose logs --tail=80 }
    'stop' { docker compose stop }
}
if ($LASTEXITCODE -ne 0) { throw "Manager action $Action failed." }
if ($Action -eq 'up') { Write-Host 'Manager stack is ready. Check .env for the web port (default http://127.0.0.1:5174).' }
