[CmdletBinding()]
param(
  [string]$AppUrl = 'http://127.0.0.1:3000',
  [string]$PrometheusUrl = 'http://127.0.0.1:9090',
  [string]$GrafanaUrl = 'http://127.0.0.1:3001',
  [int]$TimeoutSeconds = 90,
  [switch]$SkipBuild,
  [switch]$TearDown
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Write-Step {
  param([string]$Message)
  Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Assert-Condition {
  param(
    [bool]$Condition,
    [string]$Message
  )
  if (-not $Condition) {
    throw "Verification failed: $Message"
  }
  Write-Host "  [OK] $Message" -ForegroundColor Green
}

function Wait-ForHttp200 {
  param(
    [string]$Url,
    [int]$TimeoutSec,
    [string]$Label
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    try {
      $resp = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 5
      if ($resp.StatusCode -eq 200) {
        return $resp
      }
    } catch {
      Start-Sleep -Seconds 2
      continue
    }
    Start-Sleep -Seconds 2
  }
  throw "Timed out after ${TimeoutSec}s waiting for $Label ($Url) to return HTTP 200."
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
  Write-Step 'Checking Docker daemon availability'
  docker info --format '{{.ServerVersion}}' | Out-Null
  Assert-Condition ($LASTEXITCODE -eq 0) 'Docker daemon is reachable'

  Write-Step 'Starting Compose stack'
  if ($SkipBuild) {
    docker compose up -d
  } else {
    docker compose up -d --build
  }
  Assert-Condition ($LASTEXITCODE -eq 0) 'docker compose up succeeded'

  Write-Step 'Waiting for service health probes'
  $liveResp = Wait-ForHttp200 -Url "$AppUrl/health/live" -TimeoutSec $TimeoutSeconds -Label 'liveness probe'
  Assert-Condition ($liveResp.StatusCode -eq 200) 'GET /health/live returned 200'

  $readyResp = Wait-ForHttp200 -Url "$AppUrl/health/ready" -TimeoutSec $TimeoutSeconds -Label 'readiness probe'
  Assert-Condition ($readyResp.StatusCode -eq 200) 'GET /health/ready returned 200'

  Write-Step 'Verifying container security and health metadata'
  $containerUser = (docker inspect observability-service --format '{{.Config.User}}').Trim()
  Assert-Condition ($containerUser -eq 'node') "Container runs as non-root user '$containerUser'"

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $healthStatus = 'starting'
  while ((Get-Date) -lt $deadline) {
    $healthStatus = (docker inspect observability-service --format '{{.State.Health.Status}}').Trim()
    if ($healthStatus -eq 'healthy') {
      break
    }
    Start-Sleep -Seconds 2
  }
  Assert-Condition ($healthStatus -eq 'healthy') "Docker HEALTHCHECK status is '$healthStatus'"

  Write-Step 'Exercising /api/v1/items and X-Request-Id propagation'
  $correlationId = "verify-stack-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
  $listResp = Invoke-WebRequest -UseBasicParsing -Uri "$AppUrl/api/v1/items" -Headers @{ 'X-Request-Id' = $correlationId } -TimeoutSec 5
  Assert-Condition ($listResp.StatusCode -eq 200) 'GET /api/v1/items returned 200'
  Assert-Condition ($listResp.Headers['X-Request-Id'] -eq $correlationId) "X-Request-Id echoed ($correlationId)"

  $payload = @{ name = 'Compose Smoke Check'; description = 'Created by verify-stack.ps1' } | ConvertTo-Json
  $createResp = Invoke-WebRequest -UseBasicParsing -Uri "$AppUrl/api/v1/items" -Method Post -ContentType 'application/json' -Body $payload -TimeoutSec 5
  Assert-Condition ($createResp.StatusCode -eq 201) 'POST /api/v1/items returned 201'
  $createdId = ($createResp.Content | ConvertFrom-Json).data.id
  Assert-Condition (-not [string]::IsNullOrWhiteSpace($createdId)) "Created item id returned ($createdId)"

  $deleteResp = Invoke-WebRequest -UseBasicParsing -Uri "$AppUrl/api/v1/items/$createdId" -Method Delete -TimeoutSec 5
  Assert-Condition ($deleteResp.StatusCode -eq 204) 'DELETE /api/v1/items/:id returned 204'

  Write-Step 'Verifying /metrics Prometheus exposition output'
  $metricsResp = Invoke-WebRequest -UseBasicParsing -Uri "$AppUrl/metrics" -TimeoutSec 5
  Assert-Condition ($metricsResp.StatusCode -eq 200) 'GET /metrics returned 200'
  Assert-Condition ($metricsResp.Headers['Content-Type'] -match 'text/plain') 'GET /metrics Content-Type is text/plain'
  Assert-Condition ($metricsResp.Content -match 'http_requests_total\{') 'http_requests_total counter exposed'
  Assert-Condition ($metricsResp.Content -match 'http_request_duration_seconds_bucket\{') 'http_request_duration_seconds histogram exposed'
  Assert-Condition ($metricsResp.Content -match 'service_ready\{[^}]*\} 1') 'service_ready gauge equals 1'

  Write-Step 'Waiting for Prometheus readiness and active scrape target'
  $promReady = Wait-ForHttp200 -Url "$PrometheusUrl/-/ready" -TimeoutSec $TimeoutSeconds -Label 'Prometheus readiness'
  Assert-Condition ($promReady.StatusCode -eq 200) 'Prometheus /-/ready returned 200'

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $targetUp = $false
  while ((Get-Date) -lt $deadline) {
    $targetsJson = (Invoke-WebRequest -UseBasicParsing -Uri "$PrometheusUrl/api/v1/targets" -TimeoutSec 5).Content | ConvertFrom-Json
    $appTarget = $targetsJson.data.activeTargets | Where-Object { $_.labels.job -eq 'observability-service' } | Select-Object -First 1
    if ($null -ne $appTarget -and $appTarget.health -eq 'up') {
      $targetUp = $true
      break
    }
    Start-Sleep -Seconds 3
  }
  Assert-Condition $targetUp 'Prometheus scrape target "observability-service" is up'

  $queryResp = (Invoke-WebRequest -UseBasicParsing -Uri "$PrometheusUrl/api/v1/query?query=http_requests_total" -TimeoutSec 5).Content | ConvertFrom-Json
  Assert-Condition ($queryResp.status -eq 'success' -and $queryResp.data.result.Count -gt 0) "Prometheus ingested $($queryResp.data.result.Count) http_requests_total series"

  Write-Step 'Verifying Prometheus alert rules loaded'
  $rulesResp = (Invoke-WebRequest -UseBasicParsing -Uri "$PrometheusUrl/api/v1/rules" -TimeoutSec 5).Content | ConvertFrom-Json
  $alertGroup = $rulesResp.data.groups | Where-Object { $_.name -eq 'observability_service_alerts' } | Select-Object -First 1
  Assert-Condition ($null -ne $alertGroup -and $alertGroup.rules.Count -ge 6) "Loaded $($alertGroup.rules.Count) alert rules in 'observability_service_alerts'"

  Write-Step 'Waiting for Grafana health'
  $grafanaHealthResp = Wait-ForHttp200 -Url "$GrafanaUrl/api/health" -TimeoutSec $TimeoutSeconds -Label 'Grafana health'
  $grafanaHealth = $grafanaHealthResp.Content | ConvertFrom-Json
  Assert-Condition ($grafanaHealth.database -eq 'ok') "Grafana /api/health database is '$($grafanaHealth.database)'"

  Write-Host "`nAll stack checks passed." -ForegroundColor Green
} finally {
  if ($TearDown) {
    Write-Step 'Tearing down Compose stack'
    docker compose down -v
  }
  Pop-Location
}
