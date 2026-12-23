# loan-portal-web

> Work in progress. CI builds and pushes an image to ECR from `main`, but nothing has been deployed to a cluster. Locally it runs on a laptop with stubs. Nothing here is a measured result.

Customer-facing web pages of the synthetic loan-portal application (Node.js, no framework, no npm dependencies). The only service of the application with an ingress.

Part of a synthetic lending example on a multi-team EKS platform. Related repos:
`eks-platform-infra` (cloud and cluster) and `eks-platform-gitops` (platform services, policies, tenancy).
All data is synthetic.

## What it does

| Path | Purpose |
|---|---|
| `GET /` | Home page: what the site is, links to apply and to check a status. |
| `GET /apply`, `POST /apply` | Application form with a message under each field that needs fixing. Sends the application to `applications-api` and shows the confirmation page (application id, copy button, link to the status page). |
| `GET /status`, `GET /status?id=<uuid>` | Status lookup. Asks `status-api` and shows a status card: in review, approved or rejected, with decision time and reason. |
| `GET /static/*` | The stylesheet, a small script and the icon, from the `public/` folder. Cached for a year; the page links carry a version in the query string that changes with the files. |
| `GET /healthz` | Liveness. |
| `GET /readyz` | Readiness. Does not depend on the other services; turns 503 while the pod shuts down. |
| `GET /metrics` | Prometheus text format (request count and duration by route). |

## Screens

The site is for a made-up lender ("Fernbrook Lending"). Pages are rendered on the server ([src/pages.js](src/pages.js)); the look is one plain stylesheet ([public/site.css](public/site.css)). No framework, no build step, no fonts or images downloaded: system fonts only. Light and dark mode follow the browser setting. On a laptop or desktop the main content and a help card sit side by side; on a phone they stack in one column.

- Home: short explanation, "Apply" and "Check status" buttons, three steps.
- Apply: name, email (demo: `@example.com` only), amount in whole dollars, term (a list), purpose. Errors appear in a summary at the top and under each field; what was typed stays in the form.
- Confirmation: the application id with a "Copy id" button (needs the small script; without it the id can still be selected) and a link to its status.
- Status: id lookup, then a card. Each state has a word, a symbol and a colour, so it does not depend on colour alone.
- Errors: friendly 404, 413, 500 and 502 pages. They show a reference (the request id) and nothing about the inside of the system.

Screenshots are not committed. To see the pages, run it as described below.

### Security headers

Every response carries a Content-Security-Policy that allows only this origin (`default-src 'none'`, scripts, styles and images from `'self'`, no inline scripts or styles), plus `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, cross-origin and permissions policies. HTML pages are `no-store`. All user text and all text from other services is escaped. HSTS is left to the load balancer.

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

Open <http://localhost:8080/>. The stubs keep applications in memory; looking up the same id a second time shows a decision.

```bash
npm test
```

The Dockerfile copies `public/` into the image next to `src/`. The app reads those files once at start and writes nothing, so a read-only root filesystem is fine.

Settings (environment variables): `PORT` (8080), `APPLICATIONS_API_URL`, `STATUS_API_URL`, `REQUEST_TIMEOUT_MS`, `REQUEST_RETRIES`.

## Logs

One JSON line per request on stdout: time, level, request id, method, route, status, duration. Form values are never logged. A request id comes in as `x-request-id` (or is generated), goes out to the other services, and is returned in the response header.

## Image and deployment

- [Dockerfile](Dockerfile): two stages, base images pinned by digest, numeric user 10001, no shell in the final image, port 8080, works with a read-only root filesystem. The build stage runs on the builder's own CPU because it only copies text files, so the arm64 image needs no emulation. Not built yet (no Docker on the author's machine); the first build will run in CI.
- Deploy values for the gitops `charts/app` chart live in the `loan-portal-deploy` repository (folder `web/`), not here. The image name is `loan-portal-web`.

## Build and release

The workflow is [.github/workflows/ci.yml](.github/workflows/ci.yml); the shared checks are in [scripts/check.sh](scripts/check.sh) (needs Docker with buildx: `bash scripts/check.sh`).

- **Pull request** (job `ci`): unit tests, then the image is built for `linux/amd64` and `linux/arm64` and each is scanned with Trivy; any HIGH or CRITICAL finding that has a fix available fails the job (findings with no fix yet are ignored, for example a glibc issue in the base image on 2026-12-22). Nothing is pushed and the job never logs in to AWS.
- **Main** (job `release`, on push or a manual run): the same checks, then a login to AWS with GitHub OIDC (no stored keys), and a push of one multi-platform image to the ECR repository `loan-portal-web` in us-east-1. If the tag already exists in ECR the job stops without pushing. The job summary shows the digest of the pushed image index.
- **Tag**: `git-<full commit sha>`, one per commit and nothing else (no `latest`). Tags are immutable in ECR.
- **Not done yet**: image signing, an SBOM, and writing the digest into the deploy repository. The push job has run on `main` and pushed an image to ECR; nothing has been deployed to a cluster.

## Known limits

- Service-to-service traffic relies on network policy only; no service authentication yet.
- No CSRF token, no rate limiting and no login: the pages are anonymous and the data is synthetic. The WAF in front is the platform's job.
- A successful submit is answered with the confirmation page directly (no redirect), so reloading that page asks the browser to send the form again.
- The amount cap (10,000,000 dollars) in the form check is only a sanity limit; `applications-api` decides the real limits.
- The copy button has only been tried in one browser; where the clipboard is not allowed, it selects the id instead.
- No chart policy check in CI yet.
