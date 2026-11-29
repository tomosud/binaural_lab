# Download full SADIE II HRIR sets (48 kHz SOFA, University of York, Apache-2.0) into hrtf/.
# Optional: the app runs with the bundled subset (hrtf/SADIE_II_D1_KU100_48k_subset.sofa).
# (ASCII only on purpose: Windows PowerShell 5.1 misreads UTF-8 files without BOM.)
#
# usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools\fetch-hrtf.ps1 [-Sets D1,D2,H3]
#   D1 = KU100, D2 = KEMAR, H3..H20 = human subjects
# source: https://www.york.ac.uk/sadie-project/database.html  /  https://zenodo.org/records/12092466
param(
  [string[]]$Sets = @('D1', 'D2')
)
$ErrorActionPreference = 'Stop'
# With -File, "-Sets D1,D2" arrives as one string; split on commas ourselves
$Sets = @($Sets | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$ProgressPreference = 'SilentlyContinue'  # Invoke-WebRequest is very slow with the progress bar
$root = Split-Path -Parent $PSScriptRoot
$hrtfDir = Join-Path $root 'hrtf'
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("binaural_lab_fetch_" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $tmp | Out-Null
try {
  foreach ($s in $Sets) {
    $url = "https://zenodo.org/records/12092466/files/${s}_HRIR_SOFA.zip?download=1"
    $zip = Join-Path $tmp "${s}_HRIR_SOFA.zip"
    Write-Host "Downloading $url"
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
    $ex = Join-Path $tmp $s
    Expand-Archive -Path $zip -DestinationPath $ex -Force
    $sofa = Get-ChildItem -Path $ex -Recurse -Filter '*48K*.sofa' | Select-Object -First 1
    if (-not $sofa) { throw "No 48 kHz SOFA found in the zip for $s" }
    $name = switch ($s) { 'D1' { 'SADIE_II_D1_KU100_48k.sofa' } 'D2' { 'SADIE_II_D2_KEMAR_48k.sofa' } default { "SADIE_II_${s}_48k.sofa" } }
    Copy-Item $sofa.FullName (Join-Path $hrtfDir $name) -Force
    Write-Host "  -> hrtf\$name"
  }
} finally {
  Remove-Item -Recurse -Force $tmp
}
Write-Host 'Done. D1 / D2 appear in the HRTF list; other subjects can be opened with the SOFA file button.'
