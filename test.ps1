param(
  [string]$NodePath = $env:FRESH_NOTES_NODE
)

$ErrorActionPreference = 'Stop'

if (!$NodePath) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCommand) { $NodePath = $nodeCommand.Source }
}
if (!$NodePath -or !(Test-Path -LiteralPath $NodePath)) {
  throw 'Node.js 20 or newer was not found. Install Node.js or set FRESH_NOTES_NODE to node.exe.'
}

$versionText = & $NodePath -p "process.versions.node"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$majorVersion = [int]($versionText.Split('.')[0])
if ($majorVersion -lt 20) { throw "Node.js 20 or newer is required; found $versionText" }

$tests = Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'test') -File -Filter '*.test.mjs' |
  Sort-Object Name
if (!$tests.Count) { throw 'No test files were found.' }

$testPaths = @($tests | ForEach-Object FullName)
Write-Output "Running $($tests.Count) test files with Node.js $versionText..."
& $NodePath --test @testPaths
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$temporaryPreview = Join-Path ([IO.Path]::GetTempPath()) ("fresh-notes-preview-{0}.png" -f [guid]::NewGuid())
$temporaryIcon = Join-Path ([IO.Path]::GetTempPath()) ("fresh-notes-icon-{0}.ico" -f [guid]::NewGuid())
try {
  & (Join-Path $PSScriptRoot 'make-icon-preview.ps1') -OutputPath $temporaryPreview | Out-Null
  $expectedPreviewHash = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'icon-preview.png') -Algorithm SHA256).Hash
  $actualPreviewHash = (Get-FileHash -LiteralPath $temporaryPreview -Algorithm SHA256).Hash
  if ($actualPreviewHash -ne $expectedPreviewHash) {
    throw 'icon-preview.png is out of date. Run make-icon-preview.ps1 and commit the regenerated preview.'
  }
  & (Join-Path $PSScriptRoot 'make-ico.ps1') -InputPath $temporaryPreview -OutputPath $temporaryIcon | Out-Null
  & (Join-Path $PSScriptRoot 'test\icon-artifact.test.ps1') -IconPath $temporaryIcon | Out-Null
  $expectedHash = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'icon.ico') -Algorithm SHA256).Hash
  $actualHash = (Get-FileHash -LiteralPath $temporaryIcon -Algorithm SHA256).Hash
  if ($actualHash -ne $expectedHash) {
    throw 'icon.ico is out of date. Run make-ico.ps1 and commit the regenerated icon.'
  }
} finally {
  if (Test-Path -LiteralPath $temporaryPreview) { Remove-Item -LiteralPath $temporaryPreview -Force }
  if (Test-Path -LiteralPath $temporaryIcon) { Remove-Item -LiteralPath $temporaryIcon -Force }
}

Write-Output "All $($tests.Count) test files passed."
Write-Output 'Icon generation and transparency checks passed.'
