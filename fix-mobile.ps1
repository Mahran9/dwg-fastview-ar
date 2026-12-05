$cssFile = "src/index.css"
if (-not (Test-Path $cssFile)) {
  $cssFile = Get-ChildItem -Path "src" -Filter "*.css" -Recurse | Select-Object -First 1 -ExpandProperty FullName
}

$mobileStyle = @"

/* === AUTO MOBILE RESPONSIVE FIX (DWG FastView AR) === */
html, body, #root {
  max-width: 100vw !important;
  overflow-x: hidden !important;
}

@media (max-width: 768px) {
  h1, .text-4xl, .text-5xl, .text-6xl {
    font-size: 1.65rem !important;
    line-height: 1.3 !important;
  }
  h2, .text-3xl {
    font-size: 1.35rem !important;
  }
  .grid, [class*="grid-cols"] {
    grid-template-columns: 1fr !important;
    gap: 0.75rem !important;
  }
  button, a, [role="button"] {
    max-width: 100%;
    white-space: normal;
  }
  aside, nav[class*="fixed"], [class*="sidebar"], [class*="drawer"] {
    max-width: 82vw !important;
    z-index: 50 !important;
  }
}
"@

if ($cssFile -and (Test-Path $cssFile)) {
  $currentCss = Get-Content -Path $cssFile -Raw -Encoding UTF8
  if ($currentCss -notmatch "AUTO MOBILE RESPONSIVE FIX") {
    Add-Content -Path $cssFile -Value $mobileStyle -Encoding UTF8
  }
}

$tsxFiles = Get-ChildItem -Path "src" -Filter "*.tsx" -Recurse
foreach ($file in $tsxFiles) {
  $content = Get-Content -Path $file.FullName -Raw -Encoding UTF8
  $updated = $content -replace 'className="([^"]*min-h-screen[^"]*)"', 'className="$1 max-w-full overflow-x-hidden"'
  if ($updated -ne $content) {
    Set-Content -Path $file.FullName -Value $updated -Encoding UTF8
  }
}

npm run build
if ($LASTEXITCODE -ne 0) { exit 1 }

git add .
git commit -m "fix: mobile responsive layout for dwg-fastview-ar"
git push origin main
