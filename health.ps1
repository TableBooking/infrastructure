param(
    [switch]$Once,
    [ValidateRange(3, 300)][int]$Interval = 5,
    [string]$LogPath
)
$ErrorActionPreference = 'Stop'

function Write-HealthLine([string]$Line, [string]$Color = 'Gray') {
    Write-Host $Line -ForegroundColor $Color
    if ($LogPath) { Add-Content -LiteralPath $LogPath -Value $Line -Encoding UTF8 }
}

# Use an already-running Node container for internal DNS. No host ports, keys
# or extra containers are required. Every request is read-only.
$probe = @'
const nextDay = new Date(Date.now() + (24 + 7) * 3600000).toISOString().slice(0, 10);
const targets = [
  ['gateway',8080], ['auth',3001], ['booking',3002],
  ['operations',3003,'/api/operations/health/ready'],
  ['tracking',3004], ['notification',3005], ['payment',3006],
  ['web',8080,'/healthz'], ['mailpit',8025,'/readyz'],
  ['web',8080,'/api/restaurants/current'],
  ['web',8080,'/api/payments/policy'],
  ['web',8080,'/api/availability?date='+nextDay+'&slotCode=dinner&partySize=4']
];
const results = await Promise.all(targets.map(async ([service,port,path='/health/ready']) => {
  const start = performance.now();
  const result = {service,port,path,api:path.startsWith('/api/') && service==='web'};
  try {
    const r = await fetch('http://'+service+':'+port+path, {
      signal:AbortSignal.timeout(3500),redirect:'manual',headers:{'cache-control':'no-cache'}
    });
    result.status = r.status;
    if (r.ok && result.api) {
      const data = await r.json();
      if (path.startsWith('/api/availability')) {
        if (data.date!==nextDay || data.partySize!==4 || data.slotCode!=='dinner' || typeof data.available!=='boolean')
          throw Error('unexpected availability response');
        result.detail = nextDay+' dinner, 4 guests | available='+data.available+
          (Number.isInteger(data.availableTableCount)?' | tables='+data.availableTableCount:'');
      }
    } else await r.body?.cancel();
  } catch(e) {
    result.error = e.cause?.code || (e.name==='TimeoutError'?'TIMEOUT':result.status?'BAD RESPONSE':'NO RESPONSE');
  }
  result.ms = Math.round(performance.now()-start);
  return result;
}));
console.log(JSON.stringify(results));
'@

function Show-HealthSnapshot {
    $rows = docker ps -a --filter 'label=com.docker.compose.project=dinnerdeserve' --format '{{.Names}}|{{.State}}|{{.Status}}'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read Docker status.' }
    $containers = @{}
    foreach ($row in $rows) {
        $name, $state, $status = $row -split '\|', 3
        if ($name -match '^dinnerdeserve-(.+)-1$') {
            $containers[$Matches[1]] = @{ Name=$name; State=$state; Status=$status }
        }
    }
    $worker = 'gateway','booking','auth','operations','tracking','payment','notification' |
        Where-Object { $containers[$_].State -eq 'running' } | Select-Object -First 1
    if (!$worker) { throw 'No running Node service found in dinnerdeserve.' }
    $json = $probe | docker exec -i $containers[$worker].Name node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw 'Could not run the HTTP checks. Retrying on the next refresh.' }
    $results = $json | ConvertFrom-Json
    $time = Get-Date -Format 'HH:mm:ss'
    if (!$Once) { Clear-Host }
    Write-HealthLine ("TABLEBOOKING  |  $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')  |  dinnerdeserve_backend") Cyan
    Write-HealthLine ('TIME       SERVICE           DOCKER      RESULT             ENDPOINT')
    foreach ($r in $results | Where-Object { !$_.api }) {
        $container = $containers[$r.service]
        $state = if (!$container) { 'MISSING' } elseif ($container.State -ne 'running') { 'STOPPED' }
            elseif ($container.Status -match '\((healthy|unhealthy|health: starting)\)') { $Matches[1] -replace 'health: ','' }
            else { 'running' }
        $result = if ($r.error) { $r.error } else { "HTTP $($r.status) $($r.ms)ms" }
        $color = if ($r.error -or $r.status -ne 200 -or $state -in 'STOPPED','MISSING','unhealthy') { 'Red' }
            elseif ($state -eq 'starting') { 'Yellow' } else { 'Green' }
        Write-HealthLine ('{0}   {1,-17} {2,-11} {3,-18} {4}{5}' -f $time,$r.service,$state,$result,$r.port,$r.path) $color
    }
    foreach ($name in 'rabbitmq','sepay-webhook-relay') {
        if (!$containers[$name] -and $name -eq 'sepay-webhook-relay') { continue }
        $status = if ($containers[$name]) { $containers[$name].Status } else { 'MISSING' }
        $color = if ($status -match '\(healthy\)') { 'Green' } else { 'Yellow' }
        Write-HealthLine ('{0}   {1,-20} Docker    {2}' -f $time,$name,$status) $color
    }
    Write-HealthLine ''
    Write-HealthLine 'LIVE REQUESTS  |  Web -> Gateway -> Service' Cyan
    foreach ($r in $results | Where-Object { $_.api }) {
        $result = if ($r.error) { $r.error } else { "HTTP $($r.status) $($r.ms)ms" }
        $color = if ($r.error -or $r.status -ne 200) { 'Red' } else { 'Green' }
        Write-HealthLine ('{0}   GET {1,-30} {2}' -f $time,($r.path -split '\?')[0],$result) $color
        if ($r.detail) { Write-HealthLine "               $($r.detail)" $color }
    }
    if (!$Once) { Write-Host "`nRefresh every $Interval seconds  |  Ctrl+C to stop monitor" -ForegroundColor Gray }
}
do {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    try { Show-HealthSnapshot }
    catch {
        if ($Once) { throw }
        Write-HealthLine "$(Get-Date -Format 'HH:mm:ss')  CHECK FAILED  $($_.Exception.Message)" Red
    }
    if (!$Once) { Start-Sleep -Milliseconds ([Math]::Max(500, [int]($Interval * 1000 - $timer.ElapsedMilliseconds))) }
} until ($Once)
