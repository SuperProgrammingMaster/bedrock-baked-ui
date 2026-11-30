$ErrorActionPreference = 'Stop'

$nativeDir = $PSScriptRoot
$serverDir = Split-Path -Parent $nativeDir
$buildRoot = Join-Path $nativeDir '.build'
$repoDir = Join-Path $buildRoot 'doomgeneric'
$srcDir = Join-Path $repoDir 'doomgeneric'
$objDir = Join-Path $srcDir 'build_headless60'
$patchPath = Join-Path $nativeDir 'doomgeneric-60fps.patch'
$headlessSrc = Join-Path $nativeDir 'doomgeneric_headless.c'
$outExe = Join-Path $serverDir 'doom_headless.exe'
$commit = 'e257a09527062bfb986b6e5e0780839b6cbd5b71'

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw 'git is required on PATH to clone ozkl/doomgeneric.'
}
if (-not (Get-Command gcc -ErrorAction SilentlyContinue)) {
  throw 'MinGW gcc is required on PATH to compile doom_headless.exe.'
}

if (-not (Test-Path (Join-Path $repoDir '.git'))) {
  New-Item -ItemType Directory -Force -Path $buildRoot | Out-Null
  & git clone https://github.com/ozkl/doomgeneric.git $repoDir
  if ($LASTEXITCODE -ne 0) { throw "git clone failed ($LASTEXITCODE)" }
}

& git -C $repoDir reset --hard $commit
if ($LASTEXITCODE -ne 0) { throw "git reset --hard $commit failed ($LASTEXITCODE)" }

& git -C $repoDir apply --whitespace=nowarn $patchPath
if ($LASTEXITCODE -ne 0) { throw "git apply $patchPath failed ($LASTEXITCODE)" }

Copy-Item $headlessSrc (Join-Path $srcDir 'doomgeneric_headless.c') -Force

New-Item -ItemType Directory -Force -Path $objDir | Out-Null

$sources = @(
  'am_map', 'd_event', 'd_items', 'd_iwad', 'd_loop', 'd_main', 'd_mode', 'd_net',
  'doomdef', 'doomgeneric', 'doomgeneric_headless', 'doomstat', 'dstrings', 'dummy',
  'f_finale', 'f_wipe', 'g_game', 'hu_lib', 'hu_stuff', 'i_cdmus', 'i_endoom',
  'i_input', 'i_joystick', 'i_scale', 'i_sound', 'i_system', 'i_timer', 'i_video',
  'info', 'm_argv', 'm_bbox', 'm_cheat', 'm_config', 'm_controls', 'm_fixed',
  'm_menu', 'm_misc', 'm_random', 'memio', 'p_ceilng', 'p_doors', 'p_enemy',
  'p_floor', 'p_inter', 'p_lights', 'p_map', 'p_maputl', 'p_mobj', 'p_plats',
  'p_pspr', 'p_saveg', 'p_setup', 'p_sight', 'p_spec', 'p_switch', 'p_telept',
  'p_tick', 'p_user', 'r_bsp', 'r_data', 'r_draw', 'r_main', 'r_plane', 'r_segs',
  'r_sky', 'r_things', 's_sound', 'sha1', 'sounds', 'st_lib', 'st_stuff',
  'statdump', 'tables', 'v_video', 'w_checksum', 'w_file', 'w_file_stdc',
  'w_main', 'w_wad', 'wi_stuff', 'z_zone'
)

$cflags = @('-O3', '-Wall', '-DSNDSERV', '-D_DEFAULT_SOURCE', '-DDOOMGENERIC_RESX=320', '-DDOOMGENERIC_RESY=200')
$objs = New-Object System.Collections.Generic.List[string]

Push-Location $srcDir
try {
  foreach ($name in $sources) {
    $cFile = "$name.c"
    $oFile = Join-Path $objDir "$name.o"
    $objs.Add($oFile)
    & gcc @cflags -c $cFile -o $oFile
    if ($LASTEXITCODE -ne 0) { throw "gcc failed compiling $cFile ($LASTEXITCODE)" }
  }

  & gcc -O3 -Wl,--gc-sections @($objs) -o $outExe -lm -lwinmm -lgdi32
  if ($LASTEXITCODE -ne 0) { throw "gcc link failed ($LASTEXITCODE)" }
} finally {
  Pop-Location
}

Write-Host "[doom-native] Built $outExe"
