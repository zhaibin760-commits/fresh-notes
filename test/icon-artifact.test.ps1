param(
  [string]$IconPath = (Join-Path (Split-Path -Parent $PSScriptRoot) 'icon.ico')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$path = [IO.Path]::GetFullPath($IconPath)
if (!(Test-Path -LiteralPath $path)) { throw "Icon was not found: $path" }
$bytes = [IO.File]::ReadAllBytes($path)
if ($bytes.Length -lt 6 -or [BitConverter]::ToUInt16($bytes, 0) -ne 0 -or
    [BitConverter]::ToUInt16($bytes, 2) -ne 1) {
  throw 'The file is not a valid ICO container.'
}

$count = [BitConverter]::ToUInt16($bytes, 4)
$expectedSizes = @(256, 128, 64, 48, 32, 16)
if ($count -ne $expectedSizes.Count) {
  throw "Expected $($expectedSizes.Count) icon frames; found $count."
}

for ($entryIndex = 0; $entryIndex -lt $count; $entryIndex++) {
  $entryOffset = 6 + ($entryIndex * 16)
  $width = if ($bytes[$entryOffset] -eq 0) { 256 } else { [int]$bytes[$entryOffset] }
  $height = if ($bytes[$entryOffset + 1] -eq 0) { 256 } else { [int]$bytes[$entryOffset + 1] }
  $planes = [BitConverter]::ToUInt16($bytes, $entryOffset + 4)
  $bits = [BitConverter]::ToUInt16($bytes, $entryOffset + 6)
  $frameLength = [BitConverter]::ToUInt32($bytes, $entryOffset + 8)
  $frameOffset = [BitConverter]::ToUInt32($bytes, $entryOffset + 12)

  if ($width -ne $expectedSizes[$entryIndex] -or $height -ne $width -or $planes -ne 1 -or $bits -ne 32) {
    throw "Unexpected ICO directory entry at index $entryIndex."
  }
  if (($frameOffset + $frameLength) -gt $bytes.Length) {
    throw "The ${width}x${height} icon frame is truncated."
  }

  if ($width -eq 256) {
    $frame = New-Object byte[] $frameLength
    [Array]::Copy($bytes, $frameOffset, $frame, 0, $frameLength)
    $stream = New-Object IO.MemoryStream(,$frame)
    $bitmap = New-Object System.Drawing.Bitmap $stream
    try {
      $hasContent = $false
      for ($position = 0; $position -lt $width; $position++) {
        if ($bitmap.GetPixel($position, 0).A -ne 0 -or
            $bitmap.GetPixel($position, $height - 1).A -ne 0 -or
            $bitmap.GetPixel(0, $position).A -ne 0 -or
            $bitmap.GetPixel($width - 1, $position).A -ne 0) {
          throw 'The 256x256 PNG frame has non-transparent pixels on its outer edge.'
        }
        if ($bitmap.GetPixel($position, [int]($height / 2)).A -gt 0) { $hasContent = $true }
      }
      if (!$hasContent) { throw 'The 256x256 PNG frame is blank.' }
    } finally {
      $bitmap.Dispose()
      $stream.Dispose()
    }
    continue
  }

  $headerSize = [BitConverter]::ToUInt32($bytes, $frameOffset)
  $dibWidth = [BitConverter]::ToInt32($bytes, $frameOffset + 4)
  $dibHeight = [BitConverter]::ToInt32($bytes, $frameOffset + 8)
  if ($headerSize -ne 40 -or $dibWidth -ne $width -or $dibHeight -ne ($height * 2)) {
    throw "The ${width}x${height} DIB header is invalid."
  }

  $xorStride = $width * 4
  $xorStart = $frameOffset + $headerSize
  $xorSize = $xorStride * $height
  $andStride = [int]([math]::Ceiling([math]::Ceiling($width / 8.0) / 4.0) * 4)
  $andStart = $xorStart + $xorSize
  $hasContent = $false
  for ($row = 0; $row -lt $height; $row++) {
    $storedRow = $height - 1 - $row
    for ($column = 0; $column -lt $width; $column++) {
      $alphaOffset = $xorStart + ($storedRow * $xorStride) + ($column * 4) + 3
      $alpha = $bytes[$alphaOffset]
      if ($alpha -gt 0) { $hasContent = $true }
      $onEdge = $row -eq 0 -or $row -eq ($height - 1) -or
        $column -eq 0 -or $column -eq ($width - 1)
      if ($onEdge) {
        if ($alpha -ne 0) { throw "The ${width}x${height} frame has a non-transparent outer edge." }
        $maskOffset = $andStart + ($storedRow * $andStride) + [int][math]::Floor($column / 8)
        $maskBit = 1 -shl (7 - ($column % 8))
        if (($bytes[$maskOffset] -band $maskBit) -eq 0) {
          throw "The ${width}x${height} frame has an opaque AND-mask edge."
        }
      }
    }
  }
  if (!$hasContent) { throw "The ${width}x${height} frame is blank." }
}

Write-Output "ICO transparency verified: $path"
