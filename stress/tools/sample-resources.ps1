<#
.SYNOPSIS
  STC-05: samples CPU and memory of the API server process, the whole machine, k6 itself and (optionally) the test
  database container, every -IntervalSec seconds, until -StopFile appears. tools/run.ps1 starts and stops it.

.DESCRIPTION
  How each column is measured (Windows, no extra software):
    server_pid               owner of the listening socket on -Port (a change, or 0, means the server restarted or died)
    server_cpu_pct_machine   process CPU time used since the last sample / wall time / logical cores x 100
                             (the same basis as Task Manager's per-process CPU column)
    server_cpu_pct_one_core  the same, as a share of ONE core (can pass 100: Node's GC and zlib threads run alongside
                             the JavaScript thread). Near or over 100 means the event loop is saturated.
    server_ws_mb / _pct_ram  working set (resident memory) of the process, and as a share of installed RAM
    server_private_mb        private bytes (memory committed to the process alone)
    system_cpu_pct           Win32_PerfFormattedData_PerfOS_Processor(_Total).PercentProcessorTime -- whole machine,
                             k6 included, because k6 runs on this machine too
    system_mem_pct           1 - FreePhysicalMemory / TotalVisibleMemorySize -- whole machine
    k6_cpu_pct_machine       all k6 processes, same basis as server_cpu_pct_machine
    db_cpu_pct / db_mem_pct  docker stats for -DbContainer. Docker reports CPU per core (200% = two cores);
                             db_cpu_pct_of_limit divides by the container's CPU cap (tools/test-db.ps1 sets 2), or by
                             the cores Docker's VM has when there is no cap. Memory is against the container's limit.
#>
param(
  [int]$Port = 4000,
  [Parameter(Mandatory = $true)][string]$OutCsv,
  [double]$IntervalSec = 2,
  [string]$DbContainer = '',
  [string]$StopFile = ''
)
$ErrorActionPreference = 'Continue'
$cores = [Environment]::ProcessorCount
$ramBytes = [double](Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
$dbCpuBasis = 0
if ($DbContainer) {
  $nano = [double](docker inspect --format '{{.HostConfig.NanoCpus}}' $DbContainer 2>$null)
  if ($nano -gt 0) { $dbCpuBasis = $nano / 1e9 } else { $dbCpuBasis = [double](docker info --format '{{.NCPU}}' 2>$null) }
}

$header = 'timestamp,epoch_ms,server_pid,server_cpu_pct_machine,server_cpu_pct_one_core,server_ws_mb,server_ws_pct_ram,' +
  'server_private_mb,system_cpu_pct,system_mem_pct,k6_cpu_pct_machine,db_cpu_pct,db_cpu_pct_of_limit,db_mem_pct,db_mem_usage'
Set-Content -Path $OutCsv -Value $header -Encoding UTF8

$prevServer = $null
$prevK6 = $null

function Get-ListenerPid([int]$p) {
  $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return [int]$c.OwningProcess }
  return 0
}

while ($true) {
  if ($StopFile -and (Test-Path $StopFile)) { break }
  $loopStart = Get-Date
  $epoch = [DateTimeOffset]::new($loopStart).ToUnixTimeMilliseconds()

  $serverPid = Get-ListenerPid $Port
  $sMachine = ''; $sCore = ''; $wsMb = ''; $wsPct = ''; $privMb = ''
  if ($serverPid -gt 0) {
    $proc = Get-Process -Id $serverPid -ErrorAction SilentlyContinue
    if ($proc) {
      $cpu = $proc.TotalProcessorTime.TotalSeconds
      $at = Get-Date
      if ($prevServer -and $prevServer.Pid -eq $serverPid) {
        $dt = ($at - $prevServer.At).TotalSeconds
        if ($dt -gt 0) {
          $used = ($cpu - $prevServer.Cpu) / $dt
          $sCore = [math]::Round(100 * $used, 2)
          $sMachine = [math]::Round(100 * $used / $cores, 2)
        }
      }
      $prevServer = @{ Pid = $serverPid; Cpu = $cpu; At = $at }
      $wsMb = [math]::Round($proc.WorkingSet64 / 1MB, 1)
      $wsPct = [math]::Round(100 * $proc.WorkingSet64 / $ramBytes, 2)
      $privMb = [math]::Round($proc.PrivateMemorySize64 / 1MB, 1)
    }
  }

  $k6Machine = ''
  $k6procs = @(Get-Process -Name k6 -ErrorAction SilentlyContinue)
  if ($k6procs.Count -gt 0) {
    $k6cpu = 0.0
    foreach ($p in $k6procs) { $k6cpu += $p.TotalProcessorTime.TotalSeconds }
    $at = Get-Date
    if ($prevK6) {
      $dt = ($at - $prevK6.At).TotalSeconds
      if ($dt -gt 0 -and $k6cpu -ge $prevK6.Cpu) { $k6Machine = [math]::Round(100 * ($k6cpu - $prevK6.Cpu) / $dt / $cores, 2) }
    }
    $prevK6 = @{ Cpu = $k6cpu; At = $at }
  }

  $sysCpu = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
  $os = Get-CimInstance Win32_OperatingSystem
  $sysMem = [math]::Round(100 * (1 - $os.FreePhysicalMemory / $os.TotalVisibleMemorySize), 2)

  $dbCpu = ''; $dbCpuVm = ''; $dbMem = ''; $dbUsage = ''
  if ($DbContainer) {
    $line = docker stats --no-stream --format '{{.CPUPerc}};{{.MemPerc}};{{.MemUsage}}' $DbContainer 2>$null
    if ($line) {
      $parts = "$line".Split(';')
      $dbCpu = $parts[0].TrimEnd('%')
      $dbMem = $parts[1].TrimEnd('%')
      $dbUsage = '"' + $parts[2] + '"'
      if ($dbCpuBasis -gt 0 -and $dbCpu -match '^[\d.]+$') { $dbCpuVm = [math]::Round([double]$dbCpu / $dbCpuBasis, 2) }
    }
  }

  $row = @($loopStart.ToString('o'), $epoch, $serverPid, $sMachine, $sCore, $wsMb, $wsPct, $privMb, $sysCpu, $sysMem,
    $k6Machine, $dbCpu, $dbCpuVm, $dbMem, $dbUsage) -join ','
  Add-Content -Path $OutCsv -Value $row -Encoding UTF8

  $left = $IntervalSec - ((Get-Date) - $loopStart).TotalSeconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([int]($left * 1000)) }
}
