<#
.SYNOPSIS
  Build local 1-clic pour Monority Companion :
  - Windows (.exe portable, -setup.exe NSIS, .msi) + SHA256SUMS-windows.txt
  - Linux (.AppImage, .deb, .tar.gz) via Docker Ubuntu 22.04 + SHA256SUMS-linux.txt
  - Génère latest.json et publie directement sur GitHub Releases via `gh` (0 minute GitHub Actions).

.EXAMPLE
  # À lancer depuis la racine du dépôt monority-companion :
  powershell -ExecutionPolicy Bypass -File .\release-companion.ps1 -Version 1.0.0

  # Sans Linux (Windows uniquement) :
  powershell -ExecutionPolicy Bypass -File .\release-companion.ps1 -Version 1.0.0 -SkipLinux

  # Build sans upload GitHub (test local uniquement) :
  powershell -ExecutionPolicy Bypass -File .\release-companion.ps1 -Version 1.0.0 -DryRun
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$Version,

  [string]$TargetRepo = "monority/monority-companion-releases",
  [switch]$SkipWindows,
  [switch]$SkipLinux,
  [switch]$Draft,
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

Write-Host "`n=== Monority Companion — Release locale $Tag (cible : $TargetRepo) ===" -ForegroundColor Cyan

# 1. Build Windows natif
if (-not $SkipWindows) {
  Write-Host "`n[1/3] Build Windows (NSIS + MSI + portable)..." -ForegroundColor Yellow

  if (Get-Command bun -ErrorAction SilentlyContinue) {
    bun install --frozen-lockfile
  } else {
    npm install
  }

  npm run build:tauri
  npx @tauri-apps/cli@^2 build --bundles nsis,msi

  Copy-Item "src-tauri/target/release/universal-desktop-companion.exe" "$OutDir/Monority.Companion_${CleanVersion}_x64-portable.exe"

  $nsis = Get-ChildItem "src-tauri/target/release/bundle/nsis/*.exe" | Select-Object -First 1
  if (-not $nsis) { throw "Installateur NSIS introuvable." }
  Copy-Item $nsis.FullName "$OutDir/Monority.Companion_${CleanVersion}_x64-setup.exe"

  $msi = Get-ChildItem "src-tauri/target/release/bundle/msi/*.msi" | Select-Object -First 1
  if (-not $msi) { throw "Installateur MSI introuvable." }
  Copy-Item $msi.FullName "$OutDir/Monority.Companion_${CleanVersion}_x64_en-US.msi"

  Push-Location $OutDir
  $winFiles = Get-ChildItem -File | Where-Object { $_.Name -match '\.(exe|msi)$' } | Sort-Object Name
  $winSums = $winFiles | ForEach-Object {
    $h = (Get-FileHash $_.Name -Algorithm SHA256).Hash.ToLower()
    "$h  $($_.Name)"
  }
  Set-Content -Path "SHA256SUMS-windows.txt" -Value $winSums -Encoding ascii
  Pop-Location
  Write-Host "Windows OK." -ForegroundColor Green
}

# 2. Build Linux via Docker Ubuntu 22.04
if (-not $SkipLinux) {
  Write-Host "`n[2/3] Build Linux (.AppImage + .deb + .tar.gz) dans Docker..." -ForegroundColor Yellow

  $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
  $dockerfile = Join-Path $scriptDir "Dockerfile.linux-build"
  if (-not (Test-Path $dockerfile)) {
    throw "Dockerfile.linux-build introuvable à côté de release-companion.ps1 ($dockerfile)."
  }

  docker build -f $dockerfile -t monority-tauri-linux:22.04 $scriptDir

  $envArgs = @()
  foreach ($varName in @(
    "UDC_LICENSE_PUBLIC_KEY_B64",
    "UDC_CHECKOUT_PRO_URL",
    "UDC_CHECKOUT_SUPPORTER_URL",
    "UDC_CHECKOUT_SUPPORTER_UPGRADE_URL",
    "UDC_DONATION_URL",
    "VITE_FEEDBACK_ENDPOINT",
    "VITE_UPDATE_CHECK_URL"
  )) {
    $val = [Environment]::GetEnvironmentVariable($varName)
    if ($val) { $envArgs += @("-e", "$varName=$val") }
  }

  $linuxCmd = @"
set -e
cp -r /src /tmp/build-src
rm -rf /tmp/build-src/node_modules /tmp/build-src/src-tauri/target /tmp/build-src/dist-release
cd /tmp/build-src
bun install --frozen-lockfile
npm run build:tauri
npx @tauri-apps/cli@^2 build --bundles deb,appimage
appimage=\$(find src-tauri/target/release/bundle/appimage -maxdepth 1 -name '*.AppImage' | head -n 1)
deb=\$(find src-tauri/target/release/bundle/deb -maxdepth 1 -name '*.deb' | head -n 1)
cp "\$appimage" "/out/Monority.Companion_${CleanVersion}_amd64.AppImage"
cp "\$deb" "/out/Monority.Companion_${CleanVersion}_amd64.deb"
if [ -f src-tauri/target/release/universal-desktop-companion ]; then
  tar -czf "/out/Monority.Companion_${CleanVersion}_linux-amd64.tar.gz" -C src-tauri/target/release universal-desktop-companion
fi
cd /out
sha256sum Monority.Companion_${CleanVersion}_amd64.* Monority.Companion_${CleanVersion}_linux-* 2>/dev/null | sort -k2 > SHA256SUMS-linux.txt
"@

  $repoPath = (Get-Location).Path
  docker run --rm @envArgs `
    -v "${repoPath}:/src:ro" `
    -v "${OutDir}:/out" `
    monority-tauri-linux:22.04 `
    bash -lc $linuxCmd

  Write-Host "Linux OK." -ForegroundColor Green
}

# 3. Générer latest.json + Upload GitHub Release via gh (0 minute Actions)
$winSha = ""
$winSumFile = Join-Path $OutDir "SHA256SUMS-windows.txt"
if (Test-Path $winSumFile) {
  $portableLine = Get-Content $winSumFile | Where-Object { $_ -match '-portable\.exe$' } | Select-Object -First 1
  if ($portableLine) { $winSha = ($portableLine -split '\s+')[0] }
}

$latestJson = @{
  version     = $CleanVersion
  downloadUrl = "https://monority.dev/companion/download"
  sha256      = $winSha
  notesFr     = "Monority Companion $Tag disponible."
  notesEn     = "Monority Companion $Tag available."
  publishedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
} | ConvertTo-Json -Depth 3

Set-Content -Path (Join-Path $OutDir "latest.json") -Value $latestJson -Encoding utf8

Write-Host "`nFichiers générés dans $OutDir :" -ForegroundColor Cyan
Get-ChildItem $OutDir | Select-Object Name, Length | Format-Table -AutoSize

if ($DryRun) {
  Write-Host "Mode -DryRun actif : aucun envoi sur GitHub." -ForegroundColor Yellow
  exit 0
}

Write-Host "`n[3/3] Publication sur GitHub Releases ($TargetRepo @ $Tag)..." -ForegroundColor Yellow
$files = (Get-ChildItem -File $OutDir).FullName

$existing = gh release view $Tag --repo $TargetRepo 2>$null
if ($LASTEXITCODE -eq 0) {
  gh release upload $Tag $files --repo $TargetRepo --clobber
} else {
  $draftFlag = if ($Draft) { "--draft" } else { "" }
  if ($draftFlag) {
    gh release create $Tag $files --repo $TargetRepo --title "Monority Companion $Tag" --generate-notes --draft
  } else {
    gh release create $Tag $files --repo $TargetRepo --title "Monority Companion $Tag" --generate-notes
  }
}

Write-Host "`nRelease $Tag publiée avec succès sur $TargetRepo (0 minute GitHub Actions utilisée)." -ForegroundColor Green
