param(
  [int]$Port = 3666,
  [string]$Wad = '',
  [string]$Exe = '',
  [int]$Fps = 60
)

$ErrorActionPreference = 'Stop'
$serverScript = Join-Path $PSScriptRoot 'server\server.mjs'
$nodeArgs = @($serverScript, '--port', "$Port", '--fps', "$Fps")

if ($Wad -ne '') {
  $nodeArgs += @('--wad', $Wad)
}
if ($Exe -ne '') {
  $nodeArgs += @('--exe', $Exe)
}

Write-Host "[DOOM] Starting compute server on http://127.0.0.1:$Port ..."
& node @nodeArgs
