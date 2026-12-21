# Generates localized before/after resume presentation PNGs for Meta ads.
# Local asset generation only; no paid tools or external calls.
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path (Get-Location) 'public\meta-ads'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$languages = @(
  @{
    code = 'en'
    beforeTitle = 'BEFORE'
    afterTitle = 'AFTER'
    before = @('Generic copy-paste resume', 'Job words not tailored', 'Hard to scan for ATS')
    after = @('Tailored to each job', 'ATS-safe, honest bullets', 'EN / FR / ES ready')
    cta = 'LAUNCH20 - 20% off first 20'
  },
  @{
    code = 'fr'
    beforeTitle = 'AVANT'
    afterTitle = 'APRES'
    before = @('CV generique copie-colle', 'Offre non adaptee', 'Difficile a lire pour ATS')
    after = @('Adapte a chaque offre', 'Compatible ATS, honnete', 'Pret en FR / EN / ES')
    cta = 'LAUNCH20 - -20 % pour les 20 premiers'
  },
  @{
    code = 'es'
    beforeTitle = 'ANTES'
    afterTitle = 'DESPUES'
    before = @('CV generico copiado', 'Oferta sin adaptar', 'Dificil de leer para ATS')
    after = @('Adaptado a cada oferta', 'Compatible ATS, honesto', 'Listo en ES / EN / FR')
    cta = 'LAUNCH20 - -20 % para los primeros 20'
  }
)

function Color-Hex([string]$hex) {
  return [System.Drawing.ColorTranslator]::FromHtml($hex)
}

function Draw-GradientBackground([System.Drawing.Graphics]$g, [int]$w, [int]$h) {
  $rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, (Color-Hex '#0b1220'), (Color-Hex '#1a2338'), 55)
  $g.FillRectangle($brush, $rect)
  $brush.Dispose()
}

function Draw-Panel([System.Drawing.Graphics]$g, [int]$x, [int]$y, [int]$w, [int]$h, [string]$fillHex, [string]$borderHex) {
  $brush = New-Object System.Drawing.SolidBrush((Color-Hex $fillHex))
  $pen = New-Object System.Drawing.Pen((Color-Hex $borderHex), 3)
  $g.FillRectangle($brush, $x, $y, $w, $h)
  $g.DrawRectangle($pen, $x, $y, $w, $h)
  $brush.Dispose()
  $pen.Dispose()
}

function Draw-Text([System.Drawing.Graphics]$g, [string]$text, [single]$x, [single]$y, [single]$size, [string]$colorHex, [bool]$bold = $false) {
  $style = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
  $font = New-Object System.Drawing.Font('Segoe UI', $size, $style, [System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush((Color-Hex $colorHex))
  $g.DrawString($text, $font, $brush, $x, $y)
  $brush.Dispose()
  $font.Dispose()
}

function Draw-Card {
  param(
    [int]$width,
    [int]$height,
    [hashtable]$lang,
    [bool]$vertical,
    [string]$outPath
  )
  $bmp = New-Object System.Drawing.Bitmap($width, $height)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  Draw-GradientBackground $g $width $height

  $pad = [int]($width * 0.055)
  $headerSize = [single]($width * 0.075)
  Draw-Text $g 'Resumora' $pad $pad $headerSize '#d4af37' $true
  Draw-Text $g 'Tailored resumes that get read' ([single]($width * 0.48)) ([single]($pad + $width * 0.018)) ([single]($width * 0.032)) '#f5e6b8' $false

  if ($vertical) {
    $panelW = $width - 2 * $pad
    $panelH = [int](($height - 3.2 * $pad) / 2.35)
    $beforeY = [int]($pad * 3.1)
    $afterY = $beforeY + $panelH + $pad
    $arrowX = [int]($width / 2 - 28)
    $arrowY = $afterY - $pad + 4
    $beforeFont = [single]($width * 0.048)
    $bulletFont = [single]($width * 0.034)
    $titleFont = [single]($width * 0.055)
    Draw-Panel $g $pad $beforeY $panelW $panelH '#1d263b' '#5b6475'
    Draw-Text $g $lang.beforeTitle ([single]($pad + 28)) ([single]($beforeY + 24)) $titleFont '#9aa4b2' $true
    $yy = $beforeY + 24 + [int]($titleFont * 1.5)
    foreach ($line in $lang.before) {
      Draw-Text $g "- $line" ([single]($pad + 30)) ([single]$yy) $bulletFont '#c9d1dc' $false
      $yy += [int]($bulletFont * 1.75)
    }
    Draw-Text $g 'v' $arrowX $arrowY ([single]($width * 0.075)) '#d4af37' $true
    Draw-Panel $g $pad $afterY $panelW $panelH '#132a2a' '#d4af37'
    Draw-Text $g $lang.afterTitle ([single]($pad + 28)) ([single]($afterY + 24)) $titleFont '#d4af37' $true
    $yy = $afterY + 24 + [int]($titleFont * 1.5)
    foreach ($line in $lang.after) {
      Draw-Text $g "- $line" ([single]($pad + 30)) ([single]$yy) $bulletFont '#f5e6b8' $false
      $yy += [int]($bulletFont * 1.75)
    }
    Draw-Text $g $lang.cta ([single]($pad + 6)) ([single]($height - $pad - $width * 0.06)) ([single]($width * 0.04)) '#d4af37' $true
    Draw-Text $g 'resumora.net/pricing' ([single]($width - $pad - $width * 0.36)) ([single]($height - $pad - $width * 0.05)) ([single]($width * 0.032)) '#c9d1dc' $false
  } else {
    $gap = [int]($width * 0.035)
    $panelW = [int](($width - 2 * $pad - $gap) / 2)
    $panelH = [int]($height * 0.66)
    $panelY = [int]($height * 0.16)
    $titleFont = [single]($width * 0.05)
    $bulletFont = [single]($width * 0.031)
    Draw-Panel $g $pad $panelY $panelW $panelH '#1d263b' '#5b6475'
    Draw-Text $g $lang.beforeTitle ([single]($pad + 22)) ([single]($panelY + 20)) $titleFont '#9aa4b2' $true
    $yy = $panelY + 20 + [int]($titleFont * 1.7)
    foreach ($line in $lang.before) {
      Draw-Text $g "- $line" ([single]($pad + 24)) ([single]$yy) $bulletFont '#c9d1dc' $false
      $yy += [int]($bulletFont * 2.0)
    }
    $rightX = $pad + $panelW + $gap
    Draw-Panel $g $rightX $panelY $panelW $panelH '#132a2a' '#d4af37'
    Draw-Text $g $lang.afterTitle ([single]($rightX + 22)) ([single]($panelY + 20)) $titleFont '#d4af37' $true
    $yy = $panelY + 20 + [int]($titleFont * 1.7)
    foreach ($line in $lang.after) {
      Draw-Text $g "- $line" ([single]($rightX + 24)) ([single]$yy) $bulletFont '#f5e6b8' $false
      $yy += [int]($bulletFont * 2.0)
    }
    Draw-Text $g '>' ([single]($pad + $panelW + 4)) ([single]($panelY + $panelH / 2 - 24)) ([single]($width * 0.055)) '#d4af37' $true
    Draw-Text $g $lang.cta ([single]$pad) ([single]($height * 0.885)) ([single]($width * 0.036)) '#d4af37' $true
    Draw-Text $g 'Resumora.net' ([single]($width - $pad - $width * 0.23)) ([single]($height * 0.89)) ([single]($width * 0.03)) '#c9d1dc' $false
  }
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

foreach ($lang in $languages) {
  Draw-Card -width 1080 -height 1080 -lang $lang -vertical $false -outPath (Join-Path $outDir ("before-after-{0}.png" -f $lang.code))
  Draw-Card -width 1080 -height 1920 -lang $lang -vertical $true -outPath (Join-Path $outDir ("before-after-story-{0}.png" -f $lang.code))
}
Write-Output 'Generated Meta before/after creative assets in public/meta-ads.'
