# Containerized Service with Automated CI/CD & Health Observability

[![CI/CD Pipeline](https://github.com/AKASH1904-PANDEY/containerized-observability-service/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/AKASH1904-PANDEY/containerized-observability-service/actions/workflows/ci-cd.yml)
![Node.js](https://img.shields.io/badge/Node.js-24%20LTS-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-RED%20Metrics%20%26%20Alerts-E6522C?logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-Provisioned%20Dashboard-F46800?logo=grafana&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Multi--Stage%20Alpine-2496ED?logo=docker&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue.svg)

A production-minded, zero-cost, local-first Node.js + Express microservice showcasing cloud-native observability, container hardening, graceful shutdown handling, and automated CI/CD with GitHub Actions.

---

## Architecture

```mermaid
flowchart LR
    Client["HTTP Client / Load Balancer"] --> Express["Express 5 Service (app:3000)"]

    subgraph Container["Hardened Non-Root Alpine Container (USER node)"]
        Express --> ReqID["X-Request-Id Middleware"]
        ReqID --> Logger["Structured JSON Logger (stdout/stderr)"]
        Logger --> MetricsMW["RED Metrics Middleware"]
        MetricsMW --> Health["/health/live & /health/ready"]
        MetricsMW --> Items["/api/v1/items"]
        MetricsMW --> Scrape["/metrics (prom-client)"]
        Lifecycle["Lifecycle Manager (SIGTERM/SIGINT)"] -.-> Health
        Lifecycle -.-> Scrape
    end

    Prometheus["Prometheus (prometheus:9090)"] -- "GET /metrics (10s)" --> Scrape
    Alerts["Alert Rules (alerts.yml)"] --> Prometheus
    Grafana["Grafana (grafana:3001)"] -- "PromQL" --> Prometheus
    Logs["Container Logs (json-file rotation)"] <-- "JSON lines + requestId" --- Logger

    subgraph CI["GitHub Actions DevSecOps CI/CD"]
        LintTest["Lint + npm audit + node --test"] --> Build["Buildx Image + Trivy Scan"]
        Static["Hadolint + actionlint + promtool"] --> Build
        Build --> Smoke["Hardened Smoke Test + SIGTERM Check"]
        Smoke --> Publish["Multi-Arch Push to GHCR (SBOM + Provenance)"]
    end
```

---

## Key Engineering Highlights

- **Kubernetes-Style Probes**:
  - `GET /health/live` returns `200` when the process event loop is responsive (used by Docker `HEALTHCHECK`).
  - `GET /health/ready` returns `200` when accepting traffic and flips immediately to `503` during initialization or shutdown.
- **Graceful Shutdown (`SIGTERM` / `SIGINT`)**:
  - Idempotent signal handling flips `/health/ready` to `503` and `service_ready` gauge to `0`.
  - Sets `Connection: close` on draining responses and closes idle HTTP/1.1 keep-alive sockets after in-flight requests finish, with a hard `SHUTDOWN_TIMEOUT_MS` fallback.
- **Structured JSON Logging & Correlation IDs**:
  - Single-line JSON logs to `stdout` (`debug`/`info`) and `stderr` (`warn`/`error`) ready for container log aggregation.
  - Validates incoming `X-Request-Id` headers against unsafe/oversized values and generates UUID v4 when absent, propagating `requestId` across responses and logs.
- **Prometheus RED Metrics (`prom-client`)**:
  - Isolated Prometheus registry exposing default Node.js/process metrics plus:
    - `http_requests_total` (Counter — **Rate**)
    - `http_request_errors_total` (Counter — **Errors**, with `error_type="client"|"server"`)
    - `http_request_duration_seconds` (Histogram — **Duration**)
    - `http_requests_in_flight` (Gauge — saturation / draining visibility)
    - `service_ready` (Gauge — readiness mirror)
  - Low-cardinality route labels (`/api/v1/items/:id`, `unmatched` for 404s) prevent metric cardinality explosion.
- **Container Hardening**:
  - Multi-stage `node:24-alpine` build with production-only dependencies (`npm ci --omit=dev`).
  - Unprivileged `USER node`, `STOPSIGNAL SIGTERM`, exec-form `CMD`, built-in Node.js `HEALTHCHECK` (no `curl`/`wget` added), `read_only: true`, `tmpfs: [/tmp]`, `cap_drop: [ALL]`, and `no-new-privileges:true`.

---

## Repository Structure

```text
containerized-observability-service/
├── .github/
│   ├── dependabot.yml                     # Weekly npm, Docker, and Actions updates
│   └── workflows/
│       └── ci-cd.yml                      # DevSecOps lint, tests, scan, smoke, and GHCR publish
├── monitoring/
│   ├── grafana/
│   │   ├── dashboards/
│   │   │   └── service-red.json           # Pre-built RED, health, and alerts dashboard
│   │   └── provisioning/
│   │       ├── dashboards/
│   │       │   └── dashboards.yml         # Auto-loads dashboard folder
│   │       └── datasources/
│   │           └── prometheus.yml         # Auto-provisions Prometheus datasource
│   ├── alerts.test.yml                    # promtool unit tests for alert rules
│   ├── alerts.yml                         # Prometheus alerting rules
│   └── prometheus.yml                     # Local Prometheus scrape configuration
├── scripts/
│   └── verify-stack.ps1                   # End-to-end Docker Compose verification script
├── src/
│   ├── config/
│   │   └── env.js                         # Validated environment config loader
│   ├── metrics/
│   │   └── registry.js                    # Isolated Prometheus registry & RED metrics
│   ├── middleware/
│   │   ├── errorHandler.js                # Structured 404 and centralized error handler
│   │   ├── metrics.js                     # RED metrics & baseUrl preservation middleware
│   │   ├── requestId.js                   # X-Request-Id validation & UUID fallback
│   │   └── requestLogger.js               # Correlation-scoped JSON request logger
│   ├── routes/
│   │   ├── health.js                      # /health/live and /health/ready probes
│   │   ├── items.js                       # Sample /api/v1/items CRUD endpoints
│   │   └── metrics.js                     # /metrics Prometheus scrape endpoint
│   ├── services/
│   │   ├── itemService.js                 # In-memory domain service & ServiceError
│   │   ├── lifecycle.js                   # Readiness / shutdown state manager
│   │   └── logger.js                      # Structured JSON logger
│   ├── app.js                             # Express app factory (dependency-injected)
│   └── server.js                          # HTTP server bootstrap & graceful shutdown
├── tests/
│   ├── app.test.js                        # HTTP endpoints & graceful shutdown drain tests
│   ├── config.test.js                     # Config validation unit tests
│   ├── itemService.test.js                # Domain service unit tests
│   ├── lifecycle.test.js                  # Lifecycle transition unit tests
│   ├── logger.test.js                     # Structured logger unit tests
│   ├── metrics.test.js                    # Registry & RED middleware unit tests
│   ├── middleware.test.js                 # Request ID & error handler unit tests
│   └── observability.integration.test.js  # Probes & /metrics format integration tests
├── .dockerignore
├── .env.example
├── .gitignore
├── .hadolint.yaml
├── Dockerfile
├── docker-compose.yml
├── eslint.config.js
└── package.json
```

---

## Local Setup (Windows PowerShell)

### Prerequisites
- Node.js `>= 20` (developed on `v24.11.0`)
- Docker Desktop with Docker Compose v2+

### Run Locally Without Docker
```powershell
npm ci
Copy-Item .env.example .env   # optional; defaults work out of the box
npm run dev                   # starts with --watch on http://127.0.0.1:3000
```

### Lint & Tests
```powershell
npm run lint
npm test
npm run test:coverage
```

---

## Docker, Prometheus & Grafana Stack

Start the service, Prometheus, and Grafana together:

```powershell
docker compose up -d --build
```

Run the automated end-to-end verification script (checks health probes, non-root user, CRUD + `X-Request-Id`, `/metrics`, Prometheus scrape target `up`, loaded alert rules, and Grafana health):

```powershell
.\scripts\verify-stack.ps1
# Optional: tear down containers and volumes after verification
.\scripts\verify-stack.ps1 -TearDown
```

- **Service**: `http://127.0.0.1:3000`
- **Prometheus UI**: `http://127.0.0.1:9090` (Targets: `/targets`, Alerts: `/alerts`)
- **Grafana UI**: `http://127.0.0.1:3001` (default `admin` / `admin`; override via `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`) — lands directly on **Observability Service — RED & Health**

### Prometheus Alert Rules ([`monitoring/alerts.yml`](monitoring/alerts.yml))

| Alert | Severity | Condition | For |
| :--- | :--- | :--- | :--- |
| `ServiceDown` | `critical` | `up{job="observability-service"} == 0` | `30s` |
| `ServiceNotReady` | `warning` | `service_ready{job="observability-service"} == 0` | `30s` |
| `HighErrorRate` | `critical` | 5xx error rate `> 5%` (with traffic `> 0.1` req/s) | `1m` |
| `HighClientErrorRate` | `warning` | 4xx error rate `> 20%` (with traffic `> 0.2` req/s) | `2m` |
| `HighLatencyP95` | `warning` | Per-route p95 latency `> 500ms` | `2m` |
| `HighInFlightRequests` | `warning` | Concurrent in-flight requests `> 50` | `1m` |
| `HighProcessMemory` | `warning` | Node.js RSS memory `> 256 MiB` | `2m` |

Validate and unit-test alert rules locally with `promtool`:

```powershell
docker run --rm --entrypoint promtool -v "${PWD}/monitoring:/etc/prometheus:ro" prom/prometheus:v3.2.1 check config /etc/prometheus/prometheus.yml
docker run --rm --entrypoint promtool -v "${PWD}/monitoring:/etc/prometheus:ro" prom/prometheus:v3.2.1 check rules /etc/prometheus/alerts.yml
docker run --rm --entrypoint promtool -v "${PWD}/monitoring:/etc/prometheus:ro" prom/prometheus:v3.2.1 test rules /etc/prometheus/alerts.test.yml
```

### Sample PromQL Queries (RED)
- **Request Rate (req/s per route)**:
  ```promql
  sum by (method, route) (rate(http_requests_total[5m]))
  ```
- **Error Rate (%)**:
  ```promql
  100 * sum(rate(http_request_errors_total[5m])) / sum(rate(http_requests_total[5m]))
  ```
- **p95 Request Duration (seconds)**:
  ```promql
  histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket[5m])))
  ```

---

## API & Observability Endpoints

| Method | Path | Purpose | Status Codes |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Service metadata and endpoint discovery | `200` |
| `GET` | `/health/live` | Liveness probe (event loop check) | `200` |
| `GET` | `/health/ready` | Readiness probe (flips during shutdown) | `200`, `503` |
| `GET` | `/metrics` | Prometheus text exposition metrics | `200` |
| `GET` | `/api/v1/items` | List all items | `200` |
| `GET` | `/api/v1/items/:id` | Fetch a single item | `200`, `404` |
| `POST` | `/api/v1/items` | Create an item (`{ name, description? }`) | `201`, `400` |
| `DELETE` | `/api/v1/items/:id` | Delete an item | `204`, `404` |

---

## Environment Configuration

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Runtime mode (`development`, `test`, `production`) |
| `PORT` | `3000` | Listening HTTP port (`1`–`65535`) |
| `LOG_LEVEL` | `info` (`silent` in `test`) | Log threshold (`debug`, `info`, `warn`, `error`, `silent`) |
| `SERVICE_NAME` | `containerized-observability-service` | Service label in logs, probes, and metrics |
| `SERVICE_VERSION` | `1.0.0` | Version label in logs, probes, and metrics |
| `REQUEST_ID_HEADER` | `x-request-id` | Correlation ID HTTP header name |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Graceful shutdown drain timeout in ms (`100`–`120000`) |

---

## CI/CD Pipeline

Every push (`main` / `v*` tags) or pull request to `main` triggers [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml):

1. **Lint, Audit & Tests** (`ubuntu-latest`, Node 24):
   - Runs `npm ci`, `npm run lint`, `npm audit --omit=dev --audit-level=high`, and `npm run test:coverage`.
2. **Static Config, Dockerfile & Alert Rule Checks** (parallel with job 1):
   - Lints `Dockerfile` with **Hadolint** (`.hadolint.yaml`) and workflows with **actionlint**.
   - Validates `docker-compose.yml` (`docker compose config --quiet`), Grafana dashboard JSON, and Prometheus config/alert rules (`promtool check config`, `check rules`, `test rules`).
3. **Docker Build, Trivy Scan & Smoke Test** (`needs: [lint-and-test, static-checks]`):
   - Builds the multi-stage image with Buildx and GitHub Actions layer caching.
   - Scans OS packages and Node dependencies with **Trivy** (`CRITICAL`/`HIGH`, fixable CVEs fail the build).
   - Confirms non-root `node` user, runs the container with full hardening flags (`--read-only`, `--cap-drop ALL`, `no-new-privileges:true`, `--tmpfs /tmp`), verifies Docker `HEALTHCHECK`, `/health/live`, `/health/ready`, `X-Request-Id` echo, `/api/v1/items` CRUD, `/metrics` output, and clean `SIGTERM` exit `0`.
4. **Publish Multi-Arch Image to GHCR** (`main` pushes and `v*` tags only, `packages: write`):
   - Publishes `linux/amd64` and `linux/arm64` images to `ghcr.io/akash1904-pandey/containerized-observability-service` with **SBOM** and **SLSA provenance** attestations via the built-in `GITHUB_TOKEN`.

---

## Future Enhancements

- Add Kubernetes manifests (`k8s/`: `Deployment`, `Service`, `ServiceMonitor`, `PodDisruptionBudget`) validated with `kubeconform`.
- Add Alertmanager routing for firing Prometheus alerts (Slack/email/webhook).
- Add OpenTelemetry distributed tracing exported to Jaeger.
- Migrate `prom-client` to `@prometheus-io/client`.
- Replace the in-memory item store with a persistent database and wire its connectivity check into `/health/ready`.
