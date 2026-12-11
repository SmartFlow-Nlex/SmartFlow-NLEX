<#
.SYNOPSIS
  The isolated test database: a local Docker copy of the SmartFlow warehouse, so stress tests never touch RDS.

.DESCRIPTION
  Actions, in order:

    check    READS RDS (a few catalog queries, seconds). Prints the server and PostGIS versions, the database size,
             the extensions and the largest tables; saves them to stress/db/rds-info.json. Run it before dumping.
    dump     READS RDS (every table once, single connection). Run off-peak and tell the team first.
             Writes stress/db/smartflow.dump (pg_dump custom format, compressed, no owners or grants).
    restore  LOCAL ONLY. Creates the container smartflow-stress-db on 127.0.0.1:5433, restores the dump into a
             clean database "smartflow", runs ANALYZE, then caps the container at -DbCpus / -DbMemory (default
             2 CPUs and 1 GB, the size of an RDS micro instance) and restarts it.
    url      Prints the local connection URL to give tools/start-server.ps1.
    start / stop / remove
             Start or stop the container, or delete it (the dump file is kept).

  RDS credentials are read from Back-End/.env (POSTGRES_URL or the PG_* parts) and handed to the client container
  through environment variables: they are never printed or put on a command line. stress/db/ is git-ignored; the
  dump holds real data, so keep it on this machine.

.EXAMPLE
  .\tools\test-db.ps1 check
  .\tools\test-db.ps1 dump
  .\tools\test-db.ps1 restore
  .\tools\test-db.ps1 url
#>
param(
  [Parameter(Mandatory = $true, Position = 0)][ValidateSet('check', 'dump', 'restore', 'url', 'start', 'stop', 'remove')][string]$Action,
  [string]$Image = 'postgis/postgis:17-3.5',
  [string]$Container = 'smartflow-stress-db',
  [int]$Port = 5433,
  [double]$DbCpus = 2,
  [string]$DbMemory = '1g',
  [string]$DbDir = '',
  [string]$SourceEnvFile = '',
  [switch]$Recreate
)
$ErrorActionPreference = 'Stop'
$stressDir = Split-Path -Parent $PSScriptRoot
if (-not $DbDir) { $DbDir = Join-Path $stressDir 'db' }
if (-not $SourceEnvFile) { $SourceEnvFile = Join-Path (Split-Path -Parent $stressDir) 'Back-End\.env' }
New-Item -ItemType Directory -Force -Path $DbDir | Out-Null
$infoFile = Join-Path $DbDir 'rds-info.json'
$stateFile = Join-Path $DbDir 'state.json'
$pwFile = Join-Path $DbDir '.password'
$dumpFile = Join-Path $DbDir 'smartflow.dump'

# --- helpers ------------------------------------------------------------------------------------------------

# Native commands: never let a line on stderr abort the script (Windows PowerShell 5.1 turns redirected stderr
# into errors); check the exit code instead.
# A plain function (no param block), so docker flags such as -e reach docker instead of PowerShell's own
# parameter binder.
function Invoke-Docker {
  $dockerArgs = $args
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & docker @dockerArgs } finally { $ErrorActionPreference = $prev }
  $script:LastDockerExit = $LASTEXITCODE
  return $out
}

function Confirm-DockerRunning {
  $null = Invoke-Docker info --format '{{.ServerVersion}}' 2>$null
  if ($script:LastDockerExit -eq 0) { return }
  $exe = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
  if (-not (Test-Path $exe)) { throw 'Docker is not running and Docker Desktop was not found.' }
  Write-Host 'Starting Docker Desktop...'
  Start-Process -FilePath $exe | Out-Null
  $deadline = (Get-Date).AddMinutes(4)
  do {
    Start-Sleep -Seconds 5
    $null = Invoke-Docker info --format '{{.ServerVersion}}' 2>$null
  } while ($script:LastDockerExit -ne 0 -and (Get-Date) -lt $deadline)
  if ($script:LastDockerExit -ne 0) { throw 'Docker Desktop did not start within 4 minutes.' }
}

function Read-SourceDb {
  if (-not (Test-Path $SourceEnvFile)) { throw "No $SourceEnvFile" }
  $vars = @{}
  foreach ($line in Get-Content $SourceEnvFile) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$' -and $line -notmatch '^\s*#') {
      $vars[$Matches[1]] = $Matches[2].Trim('"').Trim("'")
    }
  }
  $ssl = switch ($vars['PG_SSL_MODE']) { 'disable' { 'disable' } default { 'require' } }
  if ($vars['POSTGRES_URL']) {
    $u = [uri]($vars['POSTGRES_URL'] -replace '^postgres(ql)?://', 'http://')
    $userInfo = $u.UserInfo.Split(':', 2)
    return @{
      PGHOST = $u.Host; PGPORT = "$(if ($u.Port -gt 0) { $u.Port } else { 5432 })"; PGDATABASE = $u.AbsolutePath.TrimStart('/')
      PGUSER = [uri]::UnescapeDataString($userInfo[0]); PGPASSWORD = $(if ($userInfo.Count -gt 1) { [uri]::UnescapeDataString($userInfo[1]) } else { '' })
      PGSSLMODE = $ssl
    }
  }
  if (-not $vars['PG_HOST'] -or -not $vars['PG_DATABASE'] -or -not $vars['PG_USER']) { throw "No database settings in $SourceEnvFile" }
  return @{
    PGHOST = $vars['PG_HOST']; PGPORT = $(if ($vars['PG_PORT']) { $vars['PG_PORT'] } else { '5432' }); PGDATABASE = $vars['PG_DATABASE']
    PGUSER = $vars['PG_USER']; PGPASSWORD = "$($vars['PG_PASSWORD'])"; PGSSLMODE = $ssl
  }
}

# Run a client tool against the SOURCE database in a throwaway container. Credentials travel as environment
# variables of this process (docker run -e NAME with no value copies it), never on the command line.
function Invoke-SourceClient {
  param([string[]]$ToolArgs, [string[]]$Mount = @())
  $src = Read-SourceDb
  $saved = @{}
  foreach ($k in $src.Keys) { $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process'); [Environment]::SetEnvironmentVariable($k, $src[$k], 'Process') }
  try {
    $dockerArgs = @('run', '--rm')
    foreach ($k in $src.Keys) { $dockerArgs += @('-e', $k) }
    $dockerArgs += $Mount
    $dockerArgs += $Image
    $dockerArgs += $ToolArgs
    return Invoke-Docker @dockerArgs
  }
  finally {
    foreach ($k in $src.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process') }
  }
}

function Get-Password {
  if (-not (Test-Path $pwFile)) {
    $chars = [char[]]'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    $pw = -join (1..24 | ForEach-Object { $chars[(Get-Random -Maximum $chars.Length)] })
    Set-Content -Path $pwFile -Value $pw -NoNewline -Encoding ASCII
  }
  return (Get-Content $pwFile -Raw).Trim()
}

function Wait-Ready {
  $deadline = (Get-Date).AddMinutes(2)
  do {
    Start-Sleep -Seconds 2
    # Over TCP: during first-time init the image runs a temporary server on the socket only.
    $null = Invoke-Docker exec $Container pg_isready -h 127.0.0.1 -U postgres -q
  } while ($script:LastDockerExit -ne 0 -and (Get-Date) -lt $deadline)
  if ($script:LastDockerExit -ne 0) { throw "$Container did not become ready." }
}

function Invoke-LocalSql([string]$Sql, [string]$Db = 'smartflow') {
  return Invoke-Docker exec $Container psql -U postgres -d $Db -X -A -t -F '|' -c $Sql
}

function Get-ImageMajor { if ($Image -match ':(\d+)') { return [int]$Matches[1] } else { return 0 } }

$relCountSql = "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','m','v','p') AND n.nspname NOT IN ('pg_catalog','information_schema','topology','tiger','tiger_data') AND n.nspname NOT LIKE 'pg_toast%'"

# --- actions ------------------------------------------------------------------------------------------------

switch ($Action) {
  'check' {
    Confirm-DockerRunning
    $src = Read-SourceDb
    Write-Host "Reading catalog information from $($src.PGHOST) (database $($src.PGDATABASE))..."
    $ver = Invoke-SourceClient -ToolArgs @('psql', '-X', '-A', '-t', '-F', '|', '-c',
      "SELECT current_setting('server_version'), current_setting('server_version_num'), pg_database_size(current_database()), pg_size_pretty(pg_database_size(current_database()))")
    if ($script:LastDockerExit -ne 0 -or -not $ver) { throw 'Could not query the source database (see the error above).' }
    $v = "$ver".Trim().Split('|')
    $ext = Invoke-SourceClient -ToolArgs @('psql', '-X', '-A', '-t', '-F', '|', '-c', 'SELECT extname, extversion FROM pg_extension ORDER BY 1')
    $top = Invoke-SourceClient -ToolArgs @('psql', '-X', '-A', '-t', '-F', '|', '-c',
      "SELECT n.nspname || '.' || c.relname, pg_size_pretty(pg_total_relation_size(c.oid)) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','m','p') AND n.nspname NOT IN ('pg_catalog','information_schema') ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 10")
    $rel = Invoke-SourceClient -ToolArgs @('psql', '-X', '-A', '-t', '-c', $relCountSql)
    $extensions = @{}
    foreach ($l in @($ext)) { if ("$l".Contains('|')) { $p = "$l".Split('|'); $extensions[$p[0]] = $p[1] } }
    $major = [int][math]::Floor([int]$v[1] / 10000)
    $info = [ordered]@{
      checkedAt = (Get-Date).ToString('o'); serverVersion = $v[0]; major = $major; sizeBytes = [int64]$v[2]; size = $v[3]
      extensions = $extensions; relations = [int]("$rel".Trim())
    }
    $info | ConvertTo-Json -Depth 4 | Set-Content -Path $infoFile -Encoding UTF8
    Write-Host ''
    Write-Host "Server version : $($v[0]) (major $major)"
    Write-Host "Database size  : $($v[3])"
    Write-Host "Relations      : $($info.relations) tables, views and materialized views"
    Write-Host "Extensions     : $(($extensions.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name) $($_.Value)" }) -join ', ')"
    Write-Host 'Largest tables :'
    foreach ($l in @($top)) { if ("$l".Contains('|')) { $p = "$l".Split('|'); Write-Host ("  {0,-60} {1}" -f $p[0], $p[1]) } }
    $imgMajor = Get-ImageMajor
    if ($imgMajor -lt $major) {
      Write-Host "`nThe image $Image (Postgres $imgMajor) is older than the server: pass -Image postgis/postgis:$major-<postgis version> to dump and restore." -ForegroundColor Yellow
    }
    elseif ($imgMajor -gt $major) {
      Write-Host "`nNote: $Image is Postgres $imgMajor and RDS is $major. A newer pg_dump reads an older server fine; for a closer copy pass -Image postgis/postgis:$major-3.5 to dump and restore." -ForegroundColor Yellow
    }
    Write-Host "`nSaved to $infoFile. Next, off-peak: .\tools\test-db.ps1 dump"
  }

  'dump' {
    if (-not (Test-Path $infoFile)) { throw 'Run .\tools\test-db.ps1 check first.' }
    $info = Get-Content $infoFile -Raw | ConvertFrom-Json
    if ((Get-ImageMajor) -lt [int]$info.major) { throw "pg_dump in $Image is older than the server (Postgres $($info.major)). Pass -Image postgis/postgis:$($info.major)-<postgis version>." }
    Confirm-DockerRunning
    if (Test-Path $dumpFile) { Move-Item $dumpFile "$dumpFile.previous" -Force }
    $src = Read-SourceDb
    Write-Host "Dumping $($src.PGDATABASE) from $($src.PGHOST) ($($info.size)) with one connection. This reads every table once."
    $started = Get-Date
    $mountDir = (Resolve-Path $DbDir).Path
    $null = Invoke-SourceClient -Mount @('-v', "${mountDir}:/dump") -ToolArgs @('pg_dump', '-Fc', '-Z', '6', '--no-owner', '--no-privileges', '--verbose', '-f', '/dump/smartflow.dump')
    $exit = $script:LastDockerExit
    $took = (Get-Date) - $started
    if ($exit -ne 0 -or -not (Test-Path $dumpFile)) { throw "pg_dump failed (exit $exit) after $([int]$took.TotalMinutes) min." }
    $mb = [math]::Round((Get-Item $dumpFile).Length / 1MB, 1)
    [ordered]@{ dumpedAt = $started.ToString('o'); minutes = [math]::Round($took.TotalMinutes, 1); image = $Image; dumpMb = $mb; sourceVersion = $info.serverVersion } |
      ConvertTo-Json | Set-Content -Path $stateFile -Encoding UTF8
    Write-Host "Dump written: $dumpFile ($mb MB) in $([math]::Round($took.TotalMinutes, 1)) min. RDS is no longer needed."
    Write-Host 'Next: .\tools\test-db.ps1 restore'
  }

  'restore' {
    if (-not (Test-Path $dumpFile)) { throw "No dump at $dumpFile. Run check and dump first." }
    if (Test-Path $stateFile) {
      $state = Get-Content $stateFile -Raw | ConvertFrom-Json
      if (-not $PSBoundParameters.ContainsKey('Image') -and $state.image) { $Image = $state.image }
    }
    Confirm-DockerRunning
    $exists = Invoke-Docker ps -a --filter "name=^/$Container$" --format '{{.Names}}'
    if ($exists) {
      if (-not $Recreate) { throw "Container $Container already exists. Pass -Recreate to replace it (its data is lost; the dump is kept)." }
      $null = Invoke-Docker rm -f $Container
    }
    $pw = Get-Password
    $mountDir = (Resolve-Path $DbDir).Path
    [Environment]::SetEnvironmentVariable('POSTGRES_PASSWORD', $pw, 'Process')
    try {
      $null = Invoke-Docker run -d --name $Container -e POSTGRES_PASSWORD -p "127.0.0.1:${Port}:5432" -v "${mountDir}:/dump" $Image
    }
    finally { [Environment]::SetEnvironmentVariable('POSTGRES_PASSWORD', $null, 'Process') }
    if ($script:LastDockerExit -ne 0) { throw "Could not start $Container from $Image." }
    Wait-Ready
    $null = Invoke-Docker exec $Container createdb -U postgres -T template0 smartflow
    if ($script:LastDockerExit -ne 0) { throw 'createdb failed.' }

    Write-Host "Restoring $dumpFile into $Container (4 parallel jobs)..."
    $started = Get-Date
    $null = Invoke-Docker exec $Container sh -c 'pg_restore -U postgres -d smartflow --no-owner --no-privileges -j 4 /dump/smartflow.dump > /dump/restore.log 2>&1; echo $? > /dump/restore.exit'
    $restoreExit = (Get-Content (Join-Path $DbDir 'restore.exit') -Raw).Trim()
    $log = Join-Path $DbDir 'restore.log'
    $errLines = @(Select-String -Path $log -Pattern 'pg_restore: error:' -SimpleMatch)
    Write-Host "pg_restore finished in $([math]::Round(((Get-Date) - $started).TotalMinutes, 1)) min, exit $restoreExit, $($errLines.Count) error(s) (log: $log)."
    $errLines | Select-Object -First 15 | ForEach-Object { Write-Host "  $($_.Line)" }

    Write-Host 'ANALYZE (planner statistics, as RDS would have them)...'
    $null = Invoke-Docker exec $Container vacuumdb -U postgres -d smartflow --analyze-only -j 4 -q

    $restored = "$(Invoke-LocalSql $relCountSql)".Trim()
    if (Test-Path $infoFile) {
      $info = Get-Content $infoFile -Raw | ConvertFrom-Json
      Write-Host "Relations: $restored restored, $($info.relations) on RDS at check time."
    }
    else { Write-Host "Relations restored: $restored" }

    Write-Host "Capping the container at $DbCpus CPUs and $DbMemory (an RDS micro instance) and restarting it..."
    $null = Invoke-Docker update --cpus $DbCpus --memory $DbMemory --memory-swap $DbMemory $Container
    $null = Invoke-Docker restart $Container
    Wait-Ready
    Write-Host "Ready. Start the API with:"
    Write-Host "  .\tools\start-server.ps1 -DbUrl `"postgresql://postgres:$pw@127.0.0.1:$Port/smartflow`""
  }

  'url' {
    $pw = Get-Password
    Write-Output "postgresql://postgres:$pw@127.0.0.1:$Port/smartflow"
  }

  'start' { Confirm-DockerRunning; $null = Invoke-Docker start $Container; Wait-Ready; Write-Host "$Container running on 127.0.0.1:$Port" }
  'stop' { $null = Invoke-Docker stop $Container; Write-Host "$Container stopped (data kept)." }
  'remove' { $null = Invoke-Docker rm -f $Container; Write-Host "$Container removed. The dump is still at $dumpFile." }
}
