# GLEAM - local preview launcher (Windows PowerShell 5.1 compatible).
# ASCII only on purpose: Windows PowerShell 5.1 mis-reads UTF-8 files without a BOM.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\preview.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\preview.ps1 -Port 5000
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\preview.ps1 -LocalOnly
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\preview.ps1 -Window desktop|mobile
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\preview.ps1 -NoBrowser
#
# It finds a usable Node runtime automatically:
#   1. "node" on PATH
#   2. the Node runtime bundled with DSH, searched in BOTH:
#        %DSH_HOME%\dsh-runtimes\...        (set inside a DSH session)
#        %USERPROFILE%\.dsh\dsh-runtimes\... (same place by default, but this
#                                            one works when double-clicked,
#                                            because Explorer's environment
#                                            has no DSH_HOME)
#   3. common standalone Node install locations

[CmdletBinding()]
param(
  [int]$Port = 4173,
  # 默认 ::（双栈）—— 否则 localhost 解析到 ::1 时浏览器连不上，见 serve.mjs 顶部说明
  [string]$BindHost = '::',
  # 预览方式：auto 用默认浏览器；desktop / mobile 用固定尺寸的应用窗口
  [ValidateSet('auto', 'desktop', 'mobile')]
  [string]$Window = 'auto',
  [switch]$LocalOnly,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$serverScript = Join-Path $PSScriptRoot 'serve.mjs'

if (-not (Test-Path $serverScript)) {
  Write-Host "[gleam] Cannot find $serverScript" -ForegroundColor Red
  exit 1
}

function Find-NodeRuntime {
  $onPath = Get-Command node -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }

  $candidates = @()

  # --- DSH bundled runtime ------------------------------------------------
  # The critical detail: when this script is launched by double-clicking
  # preview.cmd, the environment comes from Explorer and does NOT contain
  # DSH_HOME. Search the default DSH home as well, otherwise the pattern
  # below resolves to an empty string and no runtime is ever found.
  #
  # NOTE ON NAMING: do NOT name the loop variable $home. PowerShell variable
  # names are case-insensitive, and $HOME is a read-only automatic variable,
  # so assigning to $home throws and (with ErrorActionPreference=Stop) kills
  # the script. Use $dshRoot instead.
  $dshHomes = @()
  if ($env:DSH_HOME) { $dshHomes += $env:DSH_HOME }
  if ($env:USERPROFILE) { $dshHomes += (Join-Path $env:USERPROFILE '.dsh') }

  foreach ($dshRoot in ($dshHomes | Select-Object -Unique)) {
    if (-not $dshRoot -or -not (Test-Path $dshRoot)) { continue }
    $pattern = Join-Path $dshRoot 'dsh-runtimes\*\dependencies\node\bin\node.exe'
    $found = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue |
             Select-Object -ExpandProperty FullName
    if ($found) { $candidates += $found }
  }

  # --- common standalone installs ----------------------------------------
  $candidates += @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'fnm_multishells\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Volta\bin\node.exe'),
    (Join-Path $env:APPDATA 'nvm\node.exe')
  )

  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) { return $candidate }
  }
  return $null
}

$node = Find-NodeRuntime

if (-not $node) {
  Write-Host ''
  Write-Host '[gleam] No Node.js runtime found.' -ForegroundColor Yellow
  Write-Host ''
  Write-Host '  Options:'
  Write-Host '    1. Install Node.js (LTS): https://nodejs.org/'
  Write-Host '    2. Or preview with Python instead (no HTTP Range support,'
  Write-Host '       so in-page video seeking may not work):'
  Write-Host '         python -m http.server 4173 --directory .'
  Write-Host ''
  exit 1
}

if ($LocalOnly) { $BindHost = '127.0.0.1' }

# Preview window: auto uses the default browser; desktop / mobile open a sized
# app window (1440x900 / 390x844), so both layouts can be checked without resizing.
function Open-PreviewWindow {
  param([string]$Url, [string]$Mode)

  if ($Mode -eq 'auto') {
    Start-Process $Url
    return
  }

  $bases = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
  $relatives = @(
    'Microsoft\Edge\Application\msedge.exe',
    'Google\Chrome\Application\chrome.exe'
  )
  $browser = $null
  foreach ($base in $bases) {
    foreach ($relative in $relatives) {
      $candidate = Join-Path $base $relative
      if (Test-Path -LiteralPath $candidate) { $browser = $candidate; break }
    }
    if ($browser) { break }
  }

  if (-not $browser) {
    Start-Process $Url
    return
  }

  $size = if ($Mode -eq 'mobile') { '--window-size=390,844' } else { '--window-size=1440,900' }
  Start-Process -FilePath $browser -ArgumentList "--app=$Url", $size | Out-Null
}

Write-Host ''
Write-Host '  GLEAM - starting local preview' -ForegroundColor Cyan
Write-Host "  node      : $node"
Write-Host "  project   : $projectRoot"
Write-Host "  window    : $Window"
Write-Host ''

if (-not $NoBrowser) {
  try {
    Open-PreviewWindow -Url ("http://127.0.0.1:{0}/" -f $Port) -Mode $Window
  } catch {
    Write-Host '[gleam] Could not open a browser automatically. Open the address above manually.' -ForegroundColor Yellow
  }
}

& $node $serverScript --port $Port --host $BindHost
exit $LASTEXITCODE
