param(
  [switch]$SkipTests,
  [string]$NodePath = $env:FRESH_NOTES_NODE
)

$ErrorActionPreference = 'Stop'

$source = [IO.Path]::GetFullPath($PSScriptRoot)
$workspace = [IO.Path]::GetFullPath((Join-Path $source '..'))
$release = [IO.Path]::GetFullPath((Join-Path $workspace 'release'))
$staging = [IO.Path]::GetFullPath((Join-Path $workspace '.release-building'))
$previous = [IO.Path]::GetFullPath((Join-Path $workspace '.release-previous'))
$workspacePrefix = $workspace.TrimEnd('\') + '\'

foreach ($target in @($release, $staging, $previous)) {
  if (!$target.StartsWith($workspacePrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to modify a path outside the workspace: $target"
  }
}

$electronDist = Join-Path $source 'node_modules\electron\dist'
$koffiSource = Join-Path $source 'node_modules\koffi'
$koffiNativeSource = Join-Path $source 'node_modules\@koromix\koffi-win32-x64'
$electronExe = Join-Path $electronDist 'electron.exe'
$resourceEditor = Join-Path $source 'tools\rcedit-x64.exe'
$resourceEditorSha256 = '3E7801DB1A5EDBEC91B49A24A094AAD776CB4515488EA5A4CA2289C400EADE2A'

# npm places the optional native package at the root; pnpm keeps it beside the
# physical koffi package. Support both layouts without copying pnpm junctions.
$koffiItem = Get-Item -LiteralPath $koffiSource -ErrorAction SilentlyContinue
if ($koffiItem -and $koffiItem.LinkType -and $koffiItem.Target) {
  $koffiSource = [IO.Path]::GetFullPath([string]$koffiItem.Target[0])
}
if (!(Test-Path -LiteralPath $koffiNativeSource)) {
  $nativeCandidate = Get-ChildItem -LiteralPath (Join-Path $source 'node_modules\.pnpm') -Directory -ErrorAction SilentlyContinue |
    Where-Object Name -Like '@koromix+koffi-win32-x64@*' |
    Select-Object -First 1
  if ($nativeCandidate) {
    $koffiNativeSource = Join-Path $nativeCandidate.FullName 'node_modules\@koromix\koffi-win32-x64'
  }
}

$missingDependencies = @($electronExe, $koffiSource, $koffiNativeSource, $resourceEditor) |
  Where-Object { !(Test-Path -LiteralPath $_) }
if ($missingDependencies.Count) {
  throw 'Build dependencies are missing. Run "npm ci" in 工程备份, then run pack.ps1 again.'
}
if ((Get-FileHash -LiteralPath $resourceEditor -Algorithm SHA256).Hash -ne $resourceEditorSha256) {
  throw 'The bundled rcedit build tool failed its SHA-256 integrity check.'
}
& (Join-Path $source 'make-icon-preview.ps1') | Out-Null
& (Join-Path $source 'make-ico.ps1') | Out-Null

if (!$SkipTests) {
  & (Join-Path $source 'test.ps1') -NodePath $NodePath
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

foreach ($temporary in @($staging, $previous)) {
  if (Test-Path -LiteralPath $temporary) {
    Remove-Item -LiteralPath $temporary -Recurse -Force
  }
}
New-Item -ItemType Directory -Path $staging | Out-Null

try {
  foreach ($entry in Get-ChildItem -LiteralPath $electronDist -Force) {
    Copy-Item -LiteralPath $entry.FullName -Destination $staging -Recurse -Force
  }

  $stagedElectron = Join-Path $staging 'electron.exe'
  $stagedExecutable = Join-Path $staging 'fresh-notes.exe'
  Move-Item -LiteralPath $stagedElectron -Destination $stagedExecutable

  & $resourceEditor $stagedExecutable `
    --set-icon (Join-Path $source 'icon.ico') `
    --set-version-string FileDescription 'Fresh Notes' `
    --set-version-string ProductName 'Fresh Notes' `
    --set-version-string InternalName 'fresh-notes' `
    --set-version-string OriginalFilename 'fresh-notes.exe' `
    --set-file-version '1.0.0' `
    --set-product-version '1.0.0'
  if ($LASTEXITCODE -ne 0) { throw "Failed to apply executable resources (exit $LASTEXITCODE)" }

  $appTarget = Join-Path $staging 'resources\app'
  New-Item -ItemType Directory -Path $appTarget -Force | Out-Null
  $defaultApp = Join-Path $staging 'resources\default_app.asar'
  if (Test-Path -LiteralPath $defaultApp) { Remove-Item -LiteralPath $defaultApp -Force }

  foreach ($name in @('main.js', 'preload.js', 'index.html', 'picker.html', 'icon.ico', 'package.json')) {
    Copy-Item -LiteralPath (Join-Path $source $name) -Destination (Join-Path $appTarget $name) -Force
  }
  foreach ($directory in @('r', 'main')) {
    Copy-Item -LiteralPath (Join-Path $source $directory) -Destination (Join-Path $appTarget $directory) -Recurse -Force
  }

  $modulesTarget = Join-Path $appTarget 'node_modules'
  $nativeScopeTarget = Join-Path $modulesTarget '@koromix'
  New-Item -ItemType Directory -Path $nativeScopeTarget -Force | Out-Null
  Copy-Item -LiteralPath $koffiSource -Destination (Join-Path $modulesTarget 'koffi') -Recurse -Force
  Copy-Item -LiteralPath $koffiNativeSource -Destination (Join-Path $nativeScopeTarget 'koffi-win32-x64') -Recurse -Force

  $required = @(
    'fresh-notes.exe',
    'resources\app\main.js',
    'resources\app\preload.js',
    'resources\app\r\main.js',
    'resources\app\main\notes-store.js',
    'resources\app\node_modules\koffi\package.json',
    'resources\app\node_modules\@koromix\koffi-win32-x64\package.json'
  )
  $missing = $required | Where-Object { !(Test-Path -LiteralPath (Join-Path $staging $_)) }
  if ($missing.Count) { throw 'Incomplete release: ' + ($missing -join ', ') }

  $sourceRuntime = @('main.js', 'preload.js', 'index.html', 'picker.html', 'icon.ico', 'package.json')
  $sourceRuntime += Get-ChildItem -LiteralPath (Join-Path $source 'r') -File -Recurse |
    ForEach-Object { 'r\' + $_.FullName.Substring((Join-Path $source 'r').Length + 1) }
  $sourceRuntime += Get-ChildItem -LiteralPath (Join-Path $source 'main') -File -Recurse |
    ForEach-Object { 'main\' + $_.FullName.Substring((Join-Path $source 'main').Length + 1) }
  foreach ($relative in $sourceRuntime) {
    $sourceHash = (Get-FileHash -LiteralPath (Join-Path $source $relative) -Algorithm SHA256).Hash
    $releaseHash = (Get-FileHash -LiteralPath (Join-Path $appTarget $relative) -Algorithm SHA256).Hash
    if ($sourceHash -ne $releaseHash) { throw "Release verification failed for $relative" }
  }

  if (Test-Path -LiteralPath $release) {
    Move-Item -LiteralPath $release -Destination $previous
  }
  try {
    Move-Item -LiteralPath $staging -Destination $release
  } catch {
    if (Test-Path -LiteralPath $previous) {
      Move-Item -LiteralPath $previous -Destination $release
    }
    throw
  }
  if (Test-Path -LiteralPath $previous) {
    Remove-Item -LiteralPath $previous -Recurse -Force
  }

  Write-Output "Built and verified $release"
  Write-Output "Runtime source files: $($sourceRuntime.Count)"
} catch {
  if (Test-Path -LiteralPath $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force
  }
  throw
}
