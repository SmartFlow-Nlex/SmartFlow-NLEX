<#
.SYNOPSIS
  Starts the SmartFlow API for a stress run, pointed at an ISOLATED test database, with its output logged.

.DESCRIPTION
  - Refuses any database URL on the shared AWS RDS host.
  - Overrides POSTGRES_URL (and PG_SSL_MODE) for the server process only. Back-End/.env is not edited, and the
    variables are removed from this PowerShell session again once the server has started.
  - Runs the server without a file watcher (node --import tsx src/server.ts), so nothing restarts it mid-test.
  - Logs stdout and stderr to stress/results/server_<date>.out.log / .err.log; tools/report.mjs reads them for
    database connection errors.
  - Writes stress/results/.server.json (pid, port, logs). tools/run.ps1 refuses to run against any other process.

.EXAMPLE
  .\tools\start-server.ps1 -DbUrl "postgresql://postgres:secret@127.0.0.1:5433/smartflow"
#>
param(
  [Parameter(Mandatory = $true)][string]$DbUrl,
  [int]$Port = 4000,
  [ValidateSet('auto', 'disable', 'relaxed', 'verify')][string]$PgSslMode = 'auto',
  [switch]$NoWarmer
)
$ErrorActionPreference = 'Stop'

if ($DbUrl -match 'rds\.amazonaws\.com') {
  throw 'Refusing: that is the shared AWS RDS database. Stress tests run against an isolated copy only.'
}
$dbHost = ([uri]($DbUrl -replace '^postgres(ql)?://', 'http://')).Host
if ($PgSslMode -eq 'auto') {
  if ($dbHost -in @('127.0.0.1', 'localhost', '::1')) { $PgSslMode = 'disable' } else { $PgSslMode = 'relaxed' }
}

if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
  throw "Something is already listening on port $Port. Stop it first (a dev server started with npm run dev reads the shared RDS database)."
}

$stressDir = Split-Path -Parent $PSScriptRoot
$backend = Join-Path (Split-Path -Parent $stressDir) 'Back-End'
$results = Join-Path $stressDir 'results'
New-Item -ItemType Directory -Force -Path $results | Out-Null
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
$outLog = Join-Path $results "server_$stamp.out.log"
$errLog = Join-Path $results "server_$stamp.err.log"

# Process-level overrides win over Back-End/.env (dotenv never overwrites a variable that is already set).
$overrides = @{
  POSTGRES_URL = $DbUrl
  PG_SSL_MODE  = $PgSslMode
  PORT         = "$Port"
  NODE_ENV     = 'development'
  LISTEN_HOST  = '127.0.0.1'
}
if ($NoWarmer) { $overrides.CACHE_WARMER = 'off' }
$saved = @{}
foreach ($k in $overrides.Keys) { $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process') }
try {
  foreach ($k in $overrides.Keys) { [Environment]::SetEnvironmentVariable($k, $overrides[$k], 'Process') }
  $proc = Start-Process -FilePath 'node' -ArgumentList @('--import', 'tsx', 'src/server.ts') `
    -WorkingDirectory $backend -RedirectStandardOutput $outLog -RedirectStandardError $errLog `
    -PassThru -WindowStyle Hidden
}
finally {
  foreach ($k in $overrides.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process') }
}

$deadline = (Get-Date).AddSeconds(90)
$listener = $null
while ((Get-Date) -lt $deadline -and -not $proc.HasExited) {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) { break }
  Start-Sleep -Milliseconds 500
}
if (-not $listener) {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -Confirm:$false }
  throw "The server did not start listening on port $Port. See $errLog"
}
if ([int]$listener.OwningProcess -ne $proc.Id) {
  throw "Port $Port is held by pid $($listener.OwningProcess), not the server just started (pid $($proc.Id))."
}

# Prove which database it opened, without relying on the application: wait for its boot line, then look at the
# process's own TCP connections. Any connection to a Postgres port on another machine (the RDS host) stops it.
$deadline = (Get-Date).AddSeconds(60)
$bootLine = $null
while ((Get-Date) -lt $deadline -and -not $bootLine) {
  Start-Sleep -Milliseconds 500
  $bootLine = Select-String -Path $outLog, $errLog -Pattern '\[db\] (connected to|CONNECTION FAILED)' -ErrorAction SilentlyContinue | Select-Object -First 1
}
if (-not $bootLine) {
  Stop-Process -Id $proc.Id -Force -Confirm:$false
  throw "No '[db] connected' line within 60 s; stopped the server. See $outLog and $errLog."
}
if ($bootLine.Line -match 'CONNECTION FAILED') {
  Stop-Process -Id $proc.Id -Force -Confirm:$false
  throw "The server could not connect to the test database: $($bootLine.Line)"
}
# The pool closes idle connections, so make it open one: /api/health runs SELECT 1 (database only, no outside
# service). Then every Postgres connection the process holds must go to the test database.
$dbUri = [uri]($DbUrl -replace '^postgres(ql)?://', 'http://')
$dbPort = if ($dbUri.Port -gt 0) { $dbUri.Port } else { 5432 }
$isLocalDb = $dbHost -in @('127.0.0.1', 'localhost', '::1')
$seenLocal = 0
$remotePg = @()
for ($i = 0; $i -lt 3 -and $seenLocal -eq 0; $i++) {
  try { $null = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 15 } catch { }
  $conns = @(Get-NetTCPConnection -OwningProcess $proc.Id -State Established -ErrorAction SilentlyContinue)
  $remotePg += @($conns | Where-Object { $_.RemotePort -in @(5432, $dbPort) -and $_.RemoteAddress -notin @('127.0.0.1', '::1') })
  $seenLocal = @($conns | Where-Object { $_.RemotePort -eq $dbPort -and $_.RemoteAddress -in @('127.0.0.1', '::1') }).Count
}
if ($isLocalDb -and $remotePg.Count -gt 0) {
  Stop-Process -Id $proc.Id -Force -Confirm:$false
  throw "Stopped the server: it opened a Postgres connection to $($remotePg[0].RemoteAddress):$($remotePg[0].RemotePort), not the local test database."
}
if ($isLocalDb -and $seenLocal -eq 0) {
  Stop-Process -Id $proc.Id -Force -Confirm:$false
  throw "Stopped the server: no connection to the test database at 127.0.0.1:$dbPort could be seen."
}
Write-Host "Database check: $($bootLine.Line.Trim()); connected to 127.0.0.1:$dbPort, no connection to a remote Postgres."

[ordered]@{
  pid       = $proc.Id
  port      = $Port
  startedAt = (Get-Date).ToString('o')
  dbHost    = $dbHost
  sslMode   = $PgSslMode
  warmer    = -not $NoWarmer
  outLog    = $outLog
  errLog    = $errLog
} | ConvertTo-Json | Set-Content -Path (Join-Path $results '.server.json') -Encoding UTF8

Write-Host "API started: pid $($proc.Id), http://127.0.0.1:$Port, database host $dbHost (TLS: $PgSslMode)."
Write-Host "Logs: $outLog"
Write-Host "      $errLog"
if (-not $NoWarmer) { Write-Host 'The cache warmer fills every page record over the next minute or two; tools/run.ps1 waits for it.' }
Write-Host "Stop it afterwards with: Stop-Process -Id $($proc.Id)"
