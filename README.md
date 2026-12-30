# Containerized Service with Automated CI/CD & Health Observability

[![CI/CD Pipeline](https://github.com/AKASH1904-PANDEY/containerized-observability-service/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/AKASH1904-PANDEY/containerized-observability-service/actions/workflows/ci-cd.yml)
![Node.js](https://img.shields.io/badge/Node.js-24%20LTS-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-RED%20Metrics-E6522C?logo=prometheus&logoColor=white)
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
    Logs["Container Logs (json-file rotation)"] <-- "JSON lines + requestId" --- Logger

    subgraph CI["GitHub Actions CI/CD"]
        LintTest["Lint + node --test (coverage)"] --> Build["Buildx Multi-Stage Image"]
        Build --> Smoke["Hardened Smoke Test + SIGTERM Check"]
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
├── .github/workflows/
│   └── ci-cd.yml                          # Lint, tests, Docker build, smoke + SIGTERM check
├── monitoring/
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

## Docker & Prometheus Stack

Start the service and Prometheus together:

```powershell
docker compose up -d --build
```

Run the automated end-to-end verification script (checks health probes, non-root user, CRUD + `X-Request-Id`, `/metrics`, Prometheus scrape target `up`, and ingested series):

```powershell
.\scripts\verify-stack.ps1
# Optional: tear down containers and volumes after verification
.\scripts\verify-stack.ps1 -TearDown
```

- **Service**: `http://127.0.0.1:3000`
- **Prometheus UI**: `http://127.0.0.1:9090` (Targets: `/targets`)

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

Every push or pull request to `main` triggers [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml):

1. **Lint & Unit/Integration Tests** (`ubuntu-latest`, Node 24):
   - Runs `npm ci`, `npm run lint`, and `npm run test:coverage`.
2. **Docker Build & Container Smoke Test** (`needs: lint-and-test`):
   - Validates `docker-compose.yml` via `docker compose config --quiet`.
   - Builds the multi-stage image with Buildx and GitHub Actions layer caching.
   - Confirms the image runs as non-root `node` user.
   - Runs the container with production hardening flags (`--read-only`, `--cap-drop ALL`, `no-new-privileges:true`, `--tmpfs /tmp`).
   - Waits for Docker `HEALTHCHECK` (`healthy`), verifies `/health/live`, `/health/ready`, `X-Request-Id` echo, `/api/v1/items` CRUD, and `/metrics` output.
   - Executes `docker stop --time 15` and asserts exit code `0` with graceful shutdown log verification.

---

## Future Enhancements

- Add container vulnerability scanning (e.g., Trivy) and optional GHCR image publishing on version tags.
- Provision a local Grafana service with pre-built RED dashboards.
- Migrate `prom-client` to `@prometheus-io/client`.
- Replace the in-memory item store with a persistent database and wire its connectivity check into `/health/ready`.
