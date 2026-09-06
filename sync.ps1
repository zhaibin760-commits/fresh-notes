param(
  [switch]$SkipTests,
  [string]$NodePath = $env:FRESH_NOTES_NODE
)

# Backwards-compatible alias. Packaging now performs a clean, complete rebuild.
& (Join-Path $PSScriptRoot 'pack.ps1') -SkipTests:$SkipTests -NodePath $NodePath
exit $LASTEXITCODE
