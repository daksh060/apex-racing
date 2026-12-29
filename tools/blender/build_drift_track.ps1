param([string]$Blender = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe')
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script = Join-Path $PSScriptRoot 'build_drift_track.py'
$staging = Join-Path $env:LOCALAPPDATA 'Temp\opencode\apex-drift-track-build'
& $Blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P $script
if ($LASTEXITCODE -ne 0) { throw "Blender track export failed with exit code $LASTEXITCODE" }
$destination = Join-Path $project 'public\assets\models'
$source = Join-Path $project 'assets\source'
Copy-Item (Join-Path $staging 'drift-track-free.glb') $destination -Force
Copy-Item (Join-Path $staging 'drift-track-free.validation.json') $source -Force
Get-Item (Join-Path $destination 'drift-track-free.glb') | Select-Object Name,Length
