# Developer Setup Guide

## Quick Start — Step by Step

### Step 1: Frontend-only dev (already done, works now)

```bash
pnpm start:mock
# Open http://localhost:8080
```

### Step 2: Set up dev database on EC2 (one-time, 2 minutes)

```bash
# SSH into production server
ssh ubuntu@tf-3p-india-server

# Create dev Postgres database (copy of production)
docker exec redash_postgres_1 psql -U postgres -c "CREATE DATABASE redash_dev WITH TEMPLATE postgres;"

# Verify it was created
docker exec redash_postgres_1 psql -U postgres -c "\l" | grep redash_dev

# Exit the server
exit
```

### Step 3: Set up local backend (one-time, 10 minutes)

```bash
# Install Python dependencies
uv sync --group all_ds --group dev

# Make start-local script executable
chmod +x bin/start-local

# Add SSH tunnel alias to your shell (one-time)
echo 'alias redash-tunnel="ssh -NfL 5432:localhost:5432 -L 6379:localhost:6379 ubuntu@tf-3p-india-server"' >> ~/.zshrc
source ~/.zshrc

# Test: open tunnel and start server
redash-tunnel
bin/start-local server
# → http://localhost:5000/api/session should return a response
# Press Ctrl+C to stop
```

### Step 4: Deploy (CI/CD pipeline)

Deploys are started from GitHub, not from your laptop. See [section 6](#6-cicd-pipeline-github-actions--codepipeline--codebuild--ec2) for the one-time AWS setup.

1. GitHub → **Actions → Trigger CodePipeline → Run workflow**
2. Pick `both`, `backend` or `frontend`, and the branch (default `master`)
3. Wait ~10–15 minutes, then check http://43.205.7.218:5000

Before the first deploy, test the split images locally:

```bash
docker compose -f docker-compose.split-test.yml build
docker compose -f docker-compose.split-test.yml run --rm server create_db
docker compose -f docker-compose.split-test.yml up -d
# → http://localhost:5000 (create an admin user on the setup page)
docker compose -f docker-compose.split-test.yml down -v   # clean up
```

---

## Overview

This guide covers how to run Redash locally without Docker and deploy modular images to production.

```
Local Dev (zero Docker)                    Production (EC2)
───────────────────────                    ────────────────
pnpm start:mock (frontend)                threadfactory-redash-frontend (nginx :5000)
bin/start-local server (Flask)             threadfactory-redash-backend (server)
  │                                        threadfactory-redash-backend (workers × 3)
  │  SSH tunnel                            threadfactory-redash-backend (scheduler)
  │                                          │
  ├──── postgresql://localhost/redash_dev ──► Postgres (same container, separate DB)
  └──── redis://localhost:6379/1 ──────────► Redis (same container, separate namespace)
```

---

## Local Development Changes

### 1. Frontend mock mode (done)

**Files changed:**
- `webpack.config.js` — added `MOCK_API` conditional, `setupMiddlewares` hook
- `package.json` — added `start:mock` script
- `client/mock/data.js` — seed data (queries, dashboards, MongoDB-style rows)
- `client/mock/middleware.js` — stateful Express middleware serving all API endpoints
- `.gitignore` — added `client/mock/store.json`
- `.dockerignore` — added `client/mock/`

**Impact:**
- Zero risk to production — `MOCK_API` is never set in production builds
- `pnpm run build` (production webpack) ignores mock code entirely
- Mock files excluded from Docker image via `.dockerignore`

**Usage:**
```bash
pnpm start:mock
# → http://localhost:8080
# → Full Redash UI with mock data, no backend needed
# → Can create queries, visualizations, dashboards from the UI
# → Data persists in client/mock/store.json (gitignored)
```

**When to use:** UI work, component development, styling, layout changes — anything that doesn't need real query execution.

---

### 2. Dev database on EC2 server (one-time setup)

**What to do on the server:**
```bash
ssh ubuntu@tf-3p-india-server

# Create dev Postgres database (copy of production)
docker exec redash_postgres_1 psql -U postgres -c "CREATE DATABASE redash_dev WITH TEMPLATE postgres;"

# Redis: no setup needed — database 1 is already available
```

**Impact:**
- Production database (`postgres`) is never touched by local dev
- Dev database (`redash_dev`) is a full copy, safe to break
- Redis database `1` is isolated from production database `0`
- No new containers, no config changes, no extra resources

**To refresh dev data from production:**
```bash
ssh ubuntu@tf-3p-india-server \
  "docker exec redash_postgres_1 psql -U postgres -c 'DROP DATABASE redash_dev;' && \
   docker exec redash_postgres_1 psql -U postgres -c 'CREATE DATABASE redash_dev WITH TEMPLATE postgres;'"
```

**To flush dev Redis:**
```bash
ssh ubuntu@tf-3p-india-server "docker exec redash_redis_1 redis-cli -n 1 FLUSHDB"
```

---

### 3. Local backend without Docker (one-time setup)

**Prerequisites:**
```bash
# Python deps (already have .venv and uv)
uv sync --group all_ds --group dev
```

**Files added:**
- `bin/start-local` — convenience script to run Flask, workers, scheduler

**Usage:**
```bash
# Terminal 1: SSH tunnel to EC2 databases (runs in background)
ssh -NfL 5432:localhost:5432 -L 6379:localhost:6379 ubuntu@tf-3p-india-server

# Terminal 2: Backend API
bin/start-local server
# → http://localhost:5000

# Terminal 3 (optional): Worker for query execution
bin/start-local worker

# Terminal 4: Frontend connecting to real backend
pnpm start
# → http://localhost:8080 (proxies API to localhost:5001)
```

**Environment variables** (set in `bin/start-local`):
```bash
REDASH_DATABASE_URL=postgresql://postgres@localhost/redash_dev
REDASH_REDIS_URL=redis://localhost:6379/1
REDASH_COOKIE_SECRET=dev_cookie_secret
REDASH_SECRET_KEY=dev_secret_key
```

**Impact:**
- Zero Docker on your Mac
- Flask runs natively in Python venv (~100MB RAM)
- Databases are on EC2 via SSH tunnel — no local DB management
- Production data untouched (separate database + Redis namespace)

---

### 4. Cryptography fix (done)

**Files changed:**
- `pyproject.toml` — `cryptography` 48.0.0 → 46.0.5
- `uv.lock` — regenerated

**Impact:**
- Fixes SIGILL crash on ARM (Apple Silicon) Docker
- Goes into production image — cryptography 46.0.5 is stable and compatible
- No API or behavior changes

---

## Production Deployment Changes

### 5. Split Docker images

**Files added:**
- `Dockerfile.frontend` — Node build → nginx serving the app and static files
- `Dockerfile.backend` — Python + deps only, no Node, no frontend build
- `docker-compose.production.yml` — replaces `/opt/redash/docker-compose.yml` on the server
- `docker-compose.split-test.yml` — builds both images locally and runs the production layout with a throwaway database

**Current (single image):**
```
Dockerfile → redash-tf-custom:latest
├── Frontend build (Node stage, not shipped) + Python + all data source drivers
└── Used by: server, scheduler, 3 workers (users hit gunicorn directly on :5000)
```

**Split images:**
```
Dockerfile.frontend → threadfactory-redash-frontend:latest
├── nginx + pre-built JS/CSS (+ index.html)
├── Serves the app and /static/* itself
└── Proxies /api, /login, /logout, /invite, /reset, /verify, /forgot, /setup,
    /oauth, /saml, /ldap, /remote_user, /ping, /status.json to the backend

Dockerfile.backend → threadfactory-redash-backend:latest
├── Python + all data source drivers
├── No frontend code
└── Used by: server, scheduler, 3 workers
```

**Impact:**
- Frontend-only change → only the frontend image is rebuilt and only `nginx` restarts
- Backend-only change → only the backend image is rebuilt, nginx keeps running
  (nginx re-resolves the backend through Docker DNS, so no nginx restart is needed)
- Backend image size is about the same as today's image (the old one already left Node out); the frontend image is small. Compare with `docker images`
- Runtime behavior: same APIs, same DB, same workers

**Ports (unchanged for users):**
- Public port stays **5000**: nginx now listens there (`"5000:80"`) instead of gunicorn
- `REDASH_HOST` and existing links stay valid; the backend is no longer published on the host
- Port 8080 is only the local webpack dev server, unrelated to production

**nginx details** (in `Dockerfile.frontend`):
- App routes (`/`, `/queries/1`, ...) are served from `index.html` by nginx
- `client_max_body_size 50m` — CSV upload allows up to 50 MB
- `server.css` is copied to an unhashed name, because the backend image has no `asset-manifest.json` and falls back to `/static/server.css` for the login/setup/reset pages
- Base images come from `public.ecr.aws` (avoids Docker Hub rate limits)

**What does NOT change:**
- Postgres — same container, same bind mount, same data
- Redis — same container
- `/opt/redash/env` — same environment file
- API endpoints, authentication, database schema, migrations

**Test locally first** (needs only Docker):
```bash
docker compose -f docker-compose.split-test.yml build
docker compose -f docker-compose.split-test.yml run --rm server create_db
docker compose -f docker-compose.split-test.yml up -d
# open http://localhost:5000, check: styled login/setup, queries run,
# refresh on /queries/new works, a >1MB CSV uploads
docker compose -f docker-compose.split-test.yml down -v
```

**Rollback:** restore the backed-up compose file (old single image) and `docker-compose up -d --remove-orphans`.

---

### 6. CI/CD pipeline (GitHub Actions → CodePipeline → CodeBuild → EC2)

Same shape as `thread-factory-service`, but the last step deploys to the EC2 host over SSM instead of ECS. Production only (no staging).

```
GitHub "Run workflow" (component + branch)
  → aws codepipeline start-pipeline-execution
    → CodePipeline: Source (GitHub) → Build (CodeBuild)
      → CodeBuild: docker build → push to ECR → SSM command to EC2
        → EC2: docker-compose pull / (migrate) / up -d / image prune
```

**Files:**
- `.github/workflows/trigger-pipeline.yml` — manual trigger; choose `both`, `backend` or `frontend` and a branch or commit SHA
- `buildspec/buildspec.backend.prod.yml` — builds `Dockerfile.backend`, pushes `threadfactory-redash-backend`, runs `manage db upgrade`, then deploys `server scheduler scheduled_worker adhoc_worker worker`
- `buildspec/buildspec.frontend.prod.yml` — builds `Dockerfile.frontend`, pushes `threadfactory-redash-frontend`, deploys `nginx` only
- `buildspec/deploy-ec2.sh` — sends the deploy command via SSM, waits for it, prints the host output and fails the build on failure

**Image tags:** `build-prod-<yyyymmdd-hhmm>-<commit7>` and `latest` (the server runs `latest`).

**AWS resources (one-time):**

| Resource | Name |
|---|---|
| ECR repositories | `threadfactory-redash-backend`, `threadfactory-redash-frontend` |
| CodeBuild projects | `threadfactory-redash-backend-prod`, `threadfactory-redash-frontend-prod` |
| CodePipelines | `threadfactory-redash-backend-prod-pipeline`, `threadfactory-redash-frontend-prod-pipeline` |
| EC2 instance role | `threadfactory-redash-ec2-role` (`AmazonSSMManagedInstanceCore`, `AmazonEC2ContainerRegistryReadOnly`) |

- CodeBuild: Ubuntu `aws/codebuild/standard:7.0`, privileged mode on, 4 vCPU / 8 GiB, env var `EC2_INSTANCE_ID`, buildspec path as above
- CodeBuild role: ECR push on both repos, `ssm:SendCommand` on the instance and `AWS-RunShellScript`, `ssm:GetCommandInvocation`
- CodePipeline: source action must be named `Source`; automatic trigger on push is **off**; no test or deploy stage
- GitHub repo secrets: `AWS_REGION`, `AWS_ROLE_TO_ASSUME`; that role's trust policy must allow `repo:parasjindal-tf/redash:*` and it needs permission to start the two pipelines

**First go-live (one time):**
1. Push to `master`, run the workflow with `both`. Images are pushed; the deploy step prints "Skipping deploy" because the server still has the old compose file. This is expected.
2. On the server, switch the compose file:
   ```bash
   cd /opt/redash
   sudo cp docker-compose.yml docker-compose.yml.backup
   # copy docker-compose.production.yml to /opt/redash/docker-compose.yml
   aws ecr get-login-password --region ap-south-1 | sudo docker login --username AWS --password-stdin 864981728915.dkr.ecr.ap-south-1.amazonaws.com
   sudo docker-compose pull
   sudo docker-compose up -d --remove-orphans
   sudo docker-compose ps
   ```
3. Check http://43.205.7.218:5000. From now on every deploy is the GitHub button.

**Notes:**
- The server runs old `docker-compose` 1.22 — use `docker-compose`, not `docker compose`
- Restarting the backend can interrupt queries running at that moment — avoid peak hours
- Rollback: re-run the workflow on an older commit, or restore `docker-compose.yml.backup` and run `docker-compose up -d --remove-orphans`
- Failed builds are visible in CodeBuild logs; the SSM output from the server is printed in the build log

---

## Summary

| Change | Type | Risk | Effort |
|--------|------|------|--------|
| Frontend mock mode | Local dev | Zero — prod unaffected | Done |
| Cryptography fix | Both | Low — stable version | Done |
| Dev database on EC2 | Server setup | Zero — separate DB | 2 minutes |
| `bin/start-local` script | Local dev | Zero — convenience script | 10 minutes |
| Split Docker images | Production | Low — same runtime behavior, easy rollback | Tested locally |
| CI/CD pipeline (GitHub → CodePipeline → EC2) | Production | Low — manual trigger, same flow as thread-factory-service | AWS setup once |
| `.gitignore` / `.dockerignore` | Housekeeping | Zero | Done |

### Daily workflow after all changes

```bash
# Frontend work (90% of time) — no Docker, no backend, no DB
pnpm start:mock

# Backend work (10% of time) — no Docker on Mac
ssh -NfL 5432:localhost:5432 -L 6379:localhost:6379 ubuntu@tf-3p-india-server
bin/start-local server

# Deploy: GitHub → Actions → "Trigger CodePipeline" → Run workflow
#   component: frontend  → only nginx restarts
#   component: backend   → migrations run, server/scheduler/workers restart
#   component: both      → both pipelines run
```

### Resource comparison

| Setup | RAM on Mac | Docker needed? |
|-------|-----------|----------------|
| Current (full Docker) | ~3-4 GB | Yes |
| `pnpm start:mock` only | ~200 MB | No |
| Mock + local backend | ~400 MB | No |
| Building images for deploy | None — CodeBuild builds them | No |
