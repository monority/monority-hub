<#
.SYNOPSIS
  Release locale 1-clic pour Monority Memory (monomory) :
  - npm run lint + npm run build:dist + smoke-test CLI
  - npm pack (.tgz) + SHA256SUMS-monomory.txt
  - Upload GitHub Release via `gh` (0 minute GitHub Actions)
  - Optionnel : build & push Docker multi-arch (linux/amd64,linux/arm64)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\release-memory.ps1 -Version 0.2.6
  powershell -ExecutionPolicy Bypass -File .\release-memory.ps1 -Version 0.2.6 -PushDocker
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$Version,

  [string]$TargetRepo = "monority/monority-memory-releases",
  [string]$DockerImage = "ghcr.io/monority/monomory",
  [switch]$PushDocker,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$Tag = if ($Version.StartsWith("v")) { $Version } else { "v$Version" }
$CleanVersion = $Version.TrimStart("v")
$PkgVersion = (Get-Content "package.json" -Raw | ConvertFrom-Json).version
if ($PkgVersion -and $CleanVersion -ne $PkgVersion) {
  throw "Version cible ($CleanVersion) différente de package.json ($PkgVersion). Mets à jour package.json ou -Version."
}
$OutDir = Join-Path (Get-Location) "dist-release"

if (Test-Path $OutDir) { Remove-Item -Recurse -Force $OutDir }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Write-Host "`n=== Monority Memory (monomory) — Release locale $Tag (cible : $TargetRepo) ===" -ForegroundColor Cyan

npm run lint
npm run build:dist

# Smoke-test propre sans toucher à l'autostart ni aux configs clients MCP
$env:MONOMORY_NO_AUTOSTART = "1"
$env:MONOMORY_NO_AUTO_SETUP = "1"
node dist/cli/monomory.mjs --help | Out-Null

npm pack --pack-destination $OutDir

Push-Location $OutDir
$tgz = Get-ChildItem -File "*.tgz" | Select-Object -First 1
if (-not $tgz) { throw "Tarball .tgz introuvable." }
$hash = (Get-FileHash $tgz.Name -Algorithm SHA256).Hash.ToLower()
Set-Content -Path "SHA256SUMS-monomory.txt" -Value "$hash  $($tgz.Name)" -Encoding ascii
Pop-Location

if ($PushDocker) {
  Write-Host "`nBuild & push Docker multi-arch (${DockerImage}:${CleanVersion})..." -ForegroundColor Yellow
  docker buildx inspect monority-multiarch 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) {
    docker buildx create --name monority-multiarch --driver docker-container --use | Out-Null
  } else {
    docker buildx use monority-multiarch | Out-Null
  }
  docker buildx build --platform linux/amd64,linux/arm64 `
    -t "${DockerImage}:${CleanVersion}" `
    -t "${DockerImage}:latest" `
    --label "org.opencontainers.image.source=https://github.com/${TargetRepo}" `
    --label "org.opencontainers.image.version=${CleanVersion}" `
    --push .
}

if ($DryRun) {
  Write-Host "Mode -DryRun actif : aucun envoi sur GitHub." -ForegroundColor Yellow
  exit 0
}

$files = (Get-ChildItem -File $OutDir).FullName
$existing = gh release view $Tag --repo $TargetRepo 2>$null
if ($LASTEXITCODE -eq 0) {
  gh release upload $Tag $files --repo $TargetRepo --clobber
} else {
  gh release create $Tag $files --repo $TargetRepo --title "Monority Memory (monomory) $Tag" --generate-notes
}

Write-Host "`nRelease $Tag publiée avec succès sur $TargetRepo (0 minute GitHub Actions utilisée)." -ForegroundColor Green
