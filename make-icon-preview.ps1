param(
  [string]$OutputPath = (Join-Path $PSScriptRoot 'icon-preview.png')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function New-RoundedPath([single]$x, [single]$y, [single]$width, [single]$height, [single]$diameter) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
  $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
  $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

$output = [IO.Path]::GetFullPath($OutputPath)
if ([IO.Path]::GetExtension($output) -ne '.png') { throw 'OutputPath must end in .png.' }

$large = New-Object System.Drawing.Bitmap 512, 512
$graphics = [System.Drawing.Graphics]::FromImage($large)
$note = New-Object System.Drawing.Bitmap 150, 160
$noteGraphics = [System.Drawing.Graphics]::FromImage($note)
try {
  $graphics.Clear([System.Drawing.Color]::FromArgb(0, 0, 0, 0))
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.ScaleTransform(2, 2)

  $tile = New-RoundedPath 8 8 240 240 42
  try {
    $blue = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(83, 151, 238))
    $graphics.FillPath($blue, $tile)
    $blue.Dispose()
    $highlight = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(38, 224, 247, 255))
    $graphics.FillEllipse($highlight, 30, 18, 160, 110)
    $highlight.Dispose()
  } finally {
    $tile.Dispose()
  }

  $noteGraphics.Clear([System.Drawing.Color]::FromArgb(0, 0, 0, 0))
  $noteGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $notePath = New-Object System.Drawing.Drawing2D.GraphicsPath
  try {
    $notePath.AddLine(18, 18, 108, 18)
    $notePath.AddLine(108, 18, 130, 40)
    $notePath.AddLine(130, 40, 130, 134)
    $notePath.AddLine(130, 134, 18, 134)
    $notePath.CloseFigure()
    $paper = New-Object System.Drawing.Drawing2D.LinearGradientBrush (
      [System.Drawing.Point]::new(20, 18)), ([System.Drawing.Point]::new(126, 136)),
      ([System.Drawing.Color]::FromArgb(255, 247, 182)), ([System.Drawing.Color]::FromArgb(255, 213, 87))
    $noteGraphics.FillPath($paper, $notePath)
    $paper.Dispose()
    $edge = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(218, 176, 53)), 1.3
    $noteGraphics.DrawPath($edge, $notePath)
    $edge.Dispose()

    $fold = New-Object System.Drawing.Drawing2D.GraphicsPath
    try {
      $fold.AddLine(108, 18, 108, 40)
      $fold.AddLine(108, 40, 130, 40)
      $fold.CloseFigure()
      $foldBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 226, 118))
      $noteGraphics.FillPath($foldBrush, $fold)
      $foldBrush.Dispose()
      $foldPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(224, 183, 63)), 1
      $noteGraphics.DrawPath($foldPen, $fold)
      $foldPen.Dispose()
    } finally {
      $fold.Dispose()
    }

    $plus = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(42, 121, 229)), 6
    $plus.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $plus.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $noteGraphics.DrawLine($plus, 42, 56, 72, 56)
    $noteGraphics.DrawLine($plus, 57, 41, 57, 71)
    $plus.Dispose()
  } finally {
    $notePath.Dispose()
  }

  $graphics.TranslateTransform(130, 130)
  $graphics.RotateTransform(-12)
  $shadowOuter = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(22, 19, 48, 100))
  $shadowInner = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(36, 19, 48, 100))
  $graphics.FillEllipse($shadowOuter, -58, 50, 128, 30)
  $graphics.FillEllipse($shadowInner, -50, 55, 110, 18)
  $shadowOuter.Dispose()
  $shadowInner.Dispose()
  $graphics.DrawImage($note, -75, -80, 150, 160)
  $graphics.ResetTransform()

  $small = New-Object System.Drawing.Bitmap 256, 256
  $smallGraphics = [System.Drawing.Graphics]::FromImage($small)
  try {
    $smallGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $smallGraphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $smallGraphics.DrawImage($large, 0, 0, 256, 256)
    $parent = Split-Path -Parent $output
    if ($parent) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    $small.Save($output, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $smallGraphics.Dispose()
    $small.Dispose()
  }
} finally {
  $noteGraphics.Dispose()
  $note.Dispose()
  $graphics.Dispose()
  $large.Dispose()
}

Write-Output "Icon preview written: $output"
