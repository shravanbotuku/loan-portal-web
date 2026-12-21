# loan-portal-web

> Work in progress. Phase 1: runs on a laptop with stubs, no AWS, not deployed anywhere. Nothing here is a measured result.

Customer-facing web pages of the synthetic loan-portal application (Node.js, no framework, no npm dependencies). The only service of the application with an ingress.

Part of a synthetic lending example on a multi-team EKS platform. Related repos:
`eks-platform-infra` (cloud and cluster) and `eks-platform-gitops` (platform services, policies, tenancy).
All data is synthetic.

## What it does

| Path | Purpose |
|---|---|
| `GET /apply`, `POST /apply` | Application form. Sends the application to `applications-api` and shows the application id. |
| `GET /status`, `GET /status?id=<uuid>` | Status lookup. Asks `status-api` and shows the answer. |
| `GET /healthz` | Liveness. |
| `GET /readyz` | Readiness. Does not depend on the other services; turns 503 while the pod shuts down. |
| `GET /metrics` | Prometheus text format (request count and duration by route). |

It never calls `loan-review`. The form takes whole dollars and sends cents, as the API contract says.

### Endpoints it calls (agreed with the applications-api and status-api repos)

- `applications-api`: `POST /v1/applications` with the application JSON; expects `202 {"applicationId": "<uuid>"}` (or `400 {"error": "..."}`).
- `status-api`: `GET /v1/applications/{id}/status`; expects the status JSON (`404` for an unknown id).

Both paths are constants in [src/clients.js](src/clients.js).

Outbound calls have a timeout per attempt (`REQUEST_TIMEOUT_MS`, default 2000). Status lookups (GET) are retried (`REQUEST_RETRIES`, default 2); an application submit (POST) is never retried, because a timed-out submit may already have been accepted.

## Run locally

Needs Node.js 26 (current LTS). In Git Bash, from the repo root, in three terminals or with `&`:

```bash
npm run stubs
```

```bash
APPLICATIONS_API_URL=http://127.0.0.1:9001 STATUS_API_URL=http://127.0.0.1:9002 npm start
```

Open <http://localhost:8080/apply>. The stubs keep applications in memory; looking up the same id a second time shows a decision.

```bash
npm test
```

Settings (environment variables): `PORT` (8080), `APPLICATIONS_API_URL`, `STATUS_API_URL`, `REQUEST_TIMEOUT_MS`, `REQUEST_RETRIES`.

## Logs

One JSON line per request on stdout: time, level, request id, method, route, status, duration. Form values are never logged. A request id comes in as `x-request-id` (or is generated), goes out to the other services, and is returned in the response header.

## Image and deployment

- [Dockerfile](Dockerfile): two stages, base images pinned by digest, numeric user 10001, no shell in the final image, port 8080, works with a read-only root filesystem. Not built yet (no Docker on the author's machine); the first build will run in CI.
- Deploy values for the gitops `charts/app` chart live in the `loan-portal-deploy` repository (folder `web/`), not here. The image name is `loan-portal/web`.

## Known limits (phase 1)

- Service-to-service traffic relies on network policy only; no service authentication yet.
- No CSRF token, no rate limiting and no login: the pages are anonymous and the data is synthetic. The WAF in front is the platform's job.
- Pages have no styling on purpose.
- No image build, scan or chart policy check in CI yet.
