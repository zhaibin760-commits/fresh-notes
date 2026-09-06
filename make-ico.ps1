param(
  [string]$InputPath = (Join-Path $PSScriptRoot 'icon-preview.png'),
  [string]$OutputPath = (Join-Path $PSScriptRoot 'icon.ico')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$input = [IO.Path]::GetFullPath($InputPath)
$output = [IO.Path]::GetFullPath($OutputPath)
if (!(Test-Path -LiteralPath $input)) { throw "Icon source was not found: $input" }
if ([IO.Path]::GetExtension($output) -ne '.ico') { throw 'OutputPath must end in .ico.' }

function ConvertTo-Dib([System.Drawing.Bitmap]$bitmap) {
  $width = $bitmap.Width
  $height = $bitmap.Height
  $rect = New-Object System.Drawing.Rectangle 0, 0, $width, $height
  $data = $bitmap.LockBits(
    $rect,
    [System.Drawing.Imaging.ImageLockMode]::ReadOnly,
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  )
  try {
    $xorStride = $width * 4
    $xorSize = $xorStride * $height
    $andStride = [int]([math]::Ceiling([math]::Ceiling($width / 8.0) / 4.0) * 4)
    $andSize = $andStride * $height
    $pixels = New-Object byte[] $xorSize
    $andPixels = New-Object byte[] $andSize
    for ($row = 0; $row -lt $height; $row++) {
      $sourceRow = [IntPtr]::Add($data.Scan0, $row * $data.Stride)
      [Runtime.InteropServices.Marshal]::Copy($sourceRow, $pixels, $row * $xorStride, $xorStride)
      for ($column = 0; $column -lt $width; $column++) {
        $alpha = $pixels[($row * $xorStride) + ($column * 4) + 3]
        if ($alpha -eq 0) {
          $maskRow = $height - 1 - $row
          $maskIndex = ($maskRow * $andStride) + [int][math]::Floor($column / 8)
          $andPixels[$maskIndex] = $andPixels[$maskIndex] -bor (1 -shl (7 - ($column % 8)))
        }
      }
    }
  } finally {
    $bitmap.UnlockBits($data)
  }

  $stream = New-Object IO.MemoryStream
  $writer = New-Object IO.BinaryWriter $stream
  try {
    $writer.Write([uint32]40)
    $writer.Write([int32]$width)
    $writer.Write([int32]($height * 2))
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]0)
    $writer.Write([uint32]($xorSize + $andSize))
    $writer.Write([int32]0)
    $writer.Write([int32]0)
    $writer.Write([uint32]0)
    $writer.Write([uint32]0)
    for ($row = $height - 1; $row -ge 0; $row--) {
      $writer.Write($pixels, $row * $xorStride, $xorStride)
    }
    $writer.Write($andPixels)
    $writer.Flush()
    return ,$stream.ToArray()
  } finally {
    $writer.Dispose()
    $stream.Dispose()
  }
}

function Normalize-Transparency(
  [System.Drawing.Bitmap]$bitmap,
  [int]$edgeWidth,
  [byte]$alphaCutoff = 12
) {
  $rect = New-Object System.Drawing.Rectangle 0, 0, $bitmap.Width, $bitmap.Height
  $data = $bitmap.LockBits(
    $rect,
    [System.Drawing.Imaging.ImageLockMode]::ReadWrite,
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  )
  try {
    $rowBytes = New-Object byte[] ([math]::Abs($data.Stride))
    for ($row = 0; $row -lt $bitmap.Height; $row++) {
      $rowPointer = [IntPtr]::Add($data.Scan0, $row * $data.Stride)
      [Runtime.InteropServices.Marshal]::Copy($rowPointer, $rowBytes, 0, $rowBytes.Length)
      for ($column = 0; $column -lt $bitmap.Width; $column++) {
        $offset = $column * 4
        $onEdge = $row -lt $edgeWidth -or $row -ge ($bitmap.Height - $edgeWidth) -or
          $column -lt $edgeWidth -or $column -ge ($bitmap.Width - $edgeWidth)
        if ($onEdge -or $rowBytes[$offset + 3] -le $alphaCutoff) {
          $rowBytes[$offset] = 0
          $rowBytes[$offset + 1] = 0
          $rowBytes[$offset + 2] = 0
          $rowBytes[$offset + 3] = 0
        }
      }
      [Runtime.InteropServices.Marshal]::Copy($rowBytes, 0, $rowPointer, $rowBytes.Length)
    }
  } finally {
    $bitmap.UnlockBits($data)
  }
}

function Assert-TransparentEdge([System.Drawing.Bitmap]$bitmap, [int]$edgeWidth) {
  for ($offset = 0; $offset -lt $edgeWidth; $offset++) {
    for ($position = 0; $position -lt $bitmap.Width; $position++) {
      if ($bitmap.GetPixel($position, $offset).A -ne 0 -or
          $bitmap.GetPixel($position, $bitmap.Height - 1 - $offset).A -ne 0 -or
          $bitmap.GetPixel($offset, $position).A -ne 0 -or
          $bitmap.GetPixel($bitmap.Width - 1 - $offset, $position).A -ne 0) {
        throw "The $($bitmap.Width)x$($bitmap.Height) icon does not have a transparent outer edge."
      }
    }
  }
}

$source = [System.Drawing.Image]::FromFile($input)
try {
  if ($source.Width -ne $source.Height) { throw 'The icon source must be square.' }
  $entries = @()
  foreach ($size in @(256, 128, 64, 48, 32, 16)) {
    $bitmap = New-Object System.Drawing.Bitmap $size, $size
    try {
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      try {
        $graphics.Clear([System.Drawing.Color]::FromArgb(0, 0, 0, 0))
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $padding = [math]::Max(1, [int][math]::Ceiling($size * 0.04))
        $contentSize = $size - ($padding * 2)
        $graphics.DrawImage($source, $padding, $padding, $contentSize, $contentSize)
      } finally {
        $graphics.Dispose()
      }

      $edgeWidth = [math]::Max(1, [int][math]::Floor($size / 64))
      Normalize-Transparency $bitmap $edgeWidth
      Assert-TransparentEdge $bitmap $edgeWidth

      if ($size -eq 256) {
        $stream = New-Object IO.MemoryStream
        try {
          $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
          $data = $stream.ToArray()
        } finally {
          $stream.Dispose()
        }
      } else {
        $data = ConvertTo-Dib $bitmap
      }
      $entries += ,@{ Size = $size; Data = $data }
    } finally {
      $bitmap.Dispose()
    }
  }
} finally {
  $source.Dispose()
}

$parent = Split-Path -Parent $output
if ($parent) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
$stream = New-Object IO.MemoryStream
$writer = New-Object IO.BinaryWriter $stream
try {
  $writer.Write([uint16]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]$entries.Count)
  $offset = 6 + (16 * $entries.Count)
  foreach ($entry in $entries) {
    $size = $entry.Size
    $writer.Write([byte]$(if ($size -eq 256) { 0 } else { $size }))
    $writer.Write([byte]$(if ($size -eq 256) { 0 } else { $size }))
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$entry.Data.Length)
    $writer.Write([uint32]$offset)
    $offset += $entry.Data.Length
  }
  foreach ($entry in $entries) { $writer.Write($entry.Data) }
  $writer.Flush()
  [IO.File]::WriteAllBytes($output, $stream.ToArray())
} finally {
  $writer.Dispose()
  $stream.Dispose()
}

Write-Output "Icon written: $output ($((Get-Item -LiteralPath $output).Length) bytes)"
