param(
  [string]$Blender = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script = Join-Path $PSScriptRoot 'build_showcase_assets.py'
$staging = Join-Path $env:LOCALAPPDATA 'Temp\opencode\apex-racing-model-build'
& $Blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P $script
if ($LASTEXITCODE -ne 0) { throw "Blender asset build failed with exit code $LASTEXITCODE" }
$destination = Join-Path $project 'public\assets\models'
$source = Join-Path $project 'assets\source'
New-Item -ItemType Directory -Path $destination,$source -Force | Out-Null
Copy-Item (Join-Path $staging '*.glb') $destination -Force
Copy-Item (Join-Path $staging 'Optional_Highway_and_Festival_Kit.blend') $source -Force
Copy-Item (Join-Path $staging 'Optional_Highway_and_Festival_Kit.validation.json') $source -Force
Get-ChildItem (Join-Path $destination '*.glb') | Select-Object Name,Length
