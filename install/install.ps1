# 按 dsh 版本安装 dsh-skill-review（Windows / PowerShell）
#
#   .\install\install.ps1                       # 自动探测 dsh 版本并安装到 $env:DSH_PROFILE 或 web
#   .\install\install.ps1 -Profile web -DryRun  # 只打印计划
#   .\install\install.ps1 -DshVersion 0.2.1     # 手动指定 dsh 版本
#
# 所有未识别的参数原样转给 install/install.mjs。
param(
  [string]$Profile = '',
  [string]$DshVersion = '',
  [string]$Dsh = '',
  [switch]$DryRun,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$Rest
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$argsList = @((Join-Path $scriptDir 'install.mjs'))

if ($Profile) { $argsList += @('--profile', $Profile) }
if ($DshVersion) { $argsList += @('--dsh-version', $DshVersion) }
if ($Dsh) { $argsList += @('--dsh', $Dsh) }
if ($DryRun) { $argsList += '--dry-run' }
if ($Rest) { $argsList += $Rest }

& node @argsList
exit $LASTEXITCODE
