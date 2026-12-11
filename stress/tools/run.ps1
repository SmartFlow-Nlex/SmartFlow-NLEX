<#
.SYNOPSIS
  Runs one k6 scenario end to end: safety check, warm-up, resource sampling, the k6 run, and the STC report.

.DESCRIPTION
  Files written to stress/results/ (yyyy-MM-dd_HHmm = when the run started):
    <date>_<test>_summary.json      full k6 end-of-test summary (every threshold and sub-metric)
    <date>_<test>_raw.csv.gz        every request and metric sample (skipped with -NoRaw)
    <date>_<test>_resources.csv     CPU/memory samples every 2 s (STC-05) and the server pid (STC-04)
    <date>_<test>_k6.log            k6 warnings: timeouts, refused connections
    <date>_<test>_stc.csv / .txt    per-test-case values and verdicts, from tools/report.mjs
    <date>_<test>_endpoints.csv     per-endpoint latency and errors (needs the raw file)
    <date>_<test>_server_anomalies.log   server log lines about database connections and 5xx, during the run

.EXAMPLE
  .\tools\run.ps1 -Test smoke
  .\tools\run.ps1 -Test stress -DbContainer smartflow-stress-db
  .\tools\run.ps1 -Test smoke -K6Args '-e','SKIP_AUTH=1'
#>
param(
  [Parameter(Mandatory = $true)][ValidateSet('smoke', 'load', 'stress', 'soak')][string]$Test,
  [string]$BaseUrl = 'http://127.0.0.1:4000',
  [string]$DbContainer = '',
  [switch]$NoRaw,
  [switch]$SkipWarmup,
  [switch]$Quiet,
  [string[]]$K6Args = @()
)
$ErrorActionPreference = 'Stop'
$stressDir = Split-Path -Parent $PSScriptRoot
$results = Join-Path $stressDir 'results'
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
$prefix = "${stamp}_${Test}"

$k6 = (Get-Command k6 -ErrorAction SilentlyContinue).Source
if (-not $k6) { $k6 = 'C:\Program Files\k6\k6.exe' }

# Test-account settings (SF_* lines only) from the git-ignored stress/.env.local, so they never go on a command line.
$loadedKeys = @()
$localEnv = Join-Path $stressDir '.env.local'
if (Test-Path $localEnv) {
  foreach ($line in Get-Content $localEnv) {
    if ($line -match '^\s*(SF_[A-Z0-9_]+)\s*=\s*(.*?)\s*$') {
      [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim('"'), 'Process')
      $loadedKeys += $Matches[1]
    }
  }
  if ($loadedKeys.Count -gt 0) { Write-Host "Loaded from stress/.env.local: $($loadedKeys -join ', ')" }
}

# --- Safety: only the server tools/start-server.ps1 started (it refuses the shared RDS database) -----------------
$port = ([uri]$BaseUrl).Port
$stateFile = Join-Path $results '.server.json'
if (-not (Test-Path $stateFile)) {
  throw 'No stress/results/.server.json. Start the API with tools/start-server.ps1 first; it refuses the shared RDS database.'
}
$state = Get-Content $stateFile -Raw | ConvertFrom-Json
$listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $listener -or [int]$listener.OwningProcess -ne [int]$state.pid) {
  throw "The process on port $port is not the API that tools/start-server.ps1 started (pid $($state.pid)). Refusing to run."
}
Write-Host "Target: $BaseUrl (pid $($state.pid), database host $($state.dbHost))"

# --- Let the server's warmer finish, then warm the public URLs ------------------------------------------------
if (-not $SkipWarmup) {
  $age = ((Get-Date) - [datetime]$state.startedAt).TotalSeconds
  if ($state.warmer -and $age -lt 120) {
    $wait = [int](120 - $age)
    Write-Host "Waiting $wait s for the server's cache warmer..."
    Start-Sleep -Seconds $wait
  }
  Write-Host 'Warm-up (not measured):'
  & $k6 run -q --no-summary -e "BASE_URL=$BaseUrl" @K6Args (Join-Path $PSScriptRoot 'warmup.js')
  if ($LASTEXITCODE -ne 0) { throw 'Warm-up failed: a URL in the mix does not answer 200. Fix that before measuring.' }
}

# --- Resource sampler (STC-05, and the pid for STC-04) ------------------------------------------------------
# The test database container from tools/test-db.ps1 is picked up automatically when it is running.
if (-not $DbContainer) {
  $prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  $found = & docker ps --filter 'name=^/smartflow-stress-db$' --format '{{.Names}}' 2>$null
  $ErrorActionPreference = $prevEap
  if ($found) { $DbContainer = "$found".Trim(); Write-Host "Database container for STC-05: $DbContainer" }
}
$cpuName = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name.Trim()
$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
$machine = "$cpuName, $([Environment]::ProcessorCount) logical cores, $ramGb GB RAM"
$resCsv = Join-Path $results "${prefix}_resources.csv"
$stopFile = Join-Path $results ".stop_$prefix"
$samplerArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $PSScriptRoot 'sample-resources.ps1')`"",
  '-Port', $port, '-OutCsv', "`"$resCsv`"", '-StopFile', "`"$stopFile`"")
if ($DbContainer) { $samplerArgs += @('-DbContainer', $DbContainer) }
$sampler = Start-Process powershell -ArgumentList $samplerArgs -PassThru -WindowStyle Hidden

$outStart = (Get-Item $state.outLog).Length
$errStart = (Get-Item $state.errLog).Length

# --- The run ------------------------------------------------------------------------------------------------
$k6Exit = -1
Push-Location $stressDir
try {
  $env:RUN_STAMP = $stamp
  $env:BASE_URL = $BaseUrl
  $runArgs = @('run', "--log-output=file=results/${prefix}_k6.log")
  if ($Quiet) { $runArgs += '--quiet' }   # no per-second progress lines
  if (-not $NoRaw) { $runArgs += @('--out', "csv=results/${prefix}_raw.csv.gz") }
  $runArgs += $K6Args
  $runArgs += "$Test.js"
  & $k6 @runArgs
  $k6Exit = $LASTEXITCODE
}
finally {
  Pop-Location
  Remove-Item Env:RUN_STAMP, Env:BASE_URL -ErrorAction SilentlyContinue
  foreach ($k in $loadedKeys) { [Environment]::SetEnvironmentVariable($k, $null, 'Process') }
  New-Item -ItemType File -Path $stopFile -Force | Out-Null
  $sampler | Wait-Process -Timeout 30 -ErrorAction SilentlyContinue
  Remove-Item $stopFile -ErrorAction SilentlyContinue
}

# --- Report -------------------------------------------------------------------------------------------------
$summary = Join-Path $results "${prefix}_summary.json"
if (-not (Test-Path $summary)) { throw "k6 wrote no summary ($summary); exit code $k6Exit." }
$reportArgs = @((Join-Path $PSScriptRoot 'report.mjs'), '--summary', $summary, '--resources', $resCsv,
  '--out-log', $state.outLog, '--out-start', $outStart, '--err-log', $state.errLog, '--err-start', $errStart,
  '--prefix', (Join-Path $results $prefix), '--server-pid', $state.pid, '--machine', $machine)
$raw = Join-Path $results "${prefix}_raw.csv.gz"
if (Test-Path $raw) { $reportArgs += @('--raw', $raw) }
& node @reportArgs

# k6 exits 99 when a threshold fails; that is a result, not a broken run.
if ($k6Exit -eq 99) { Write-Host 'k6 exit 99: at least one threshold failed (see the report above).' }
elseif ($k6Exit -ne 0) { Write-Host "k6 exit code $k6Exit" }
