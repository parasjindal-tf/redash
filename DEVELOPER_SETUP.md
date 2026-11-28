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

### Step 4: Deploy split Docker images (when ready)

```bash
# Build both images
docker build -f Dockerfile.frontend -t 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-frontend:latest .
docker build -f Dockerfile.backend -t 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-backend:latest .

# Login to ECR
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin 864981728915.dkr.ecr.ap-south-1.amazonaws.com

# Create the new ECR repository for frontend
aws ecr create-repository --repository-name redash-frontend --region ap-south-1

# Push both images
docker push 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-frontend:latest
docker push 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-backend:latest

# On the server: swap compose file
ssh ubuntu@tf-3p-india-server
sudo cp /opt/redash/docker-compose.yml /opt/redash/docker-compose.yml.backup
# Copy docker-compose.production.yml to /opt/redash/docker-compose.yml
cd /opt/redash
docker compose pull
docker compose up -d

# Verify everything is running
docker compose ps
curl -s http://localhost/api/session | head -c 100

# If anything goes wrong — instant rollback:
sudo cp /opt/redash/docker-compose.yml.backup /opt/redash/docker-compose.yml
docker compose up -d
```

---

## Overview

This guide covers how to run Redash locally without Docker and deploy modular images to production.

```
Local Dev (zero Docker)                    Production (EC2)
───────────────────────                    ────────────────
pnpm start:mock (frontend)                redash-frontend (nginx + static)
bin/start-local server (Flask)             redash-backend (Python API)
  │                                        redash-backend (workers × 3)
  │  SSH tunnel                            redash-backend (scheduler)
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
- `Dockerfile.frontend` — Node build → nginx + static files (~50MB image)
- `Dockerfile.backend` — Python + deps only, no Node (~500MB image)
- `docker-compose.production.yml` — replaces current `/opt/redash/docker-compose.yml`

**Current (single image):**
```
Dockerfile → redash-tf-custom:latest (~2GB)
├── Node toolchain + frontend build
├── Python + all data source drivers
└── Used by: nginx proxy, server, scheduler, 3 workers
```

**Proposed (split images):**
```
Dockerfile.frontend → redash-frontend:latest (~50MB)
├── nginx + pre-built static files
├── Serves CSS/JS/images directly (faster than current setup)
└── Proxies /api/* to backend

Dockerfile.backend → redash-backend:latest (~500MB)
├── Python + all data source drivers
├── No Node.js, no frontend code
└── Used by: server, scheduler, 3 workers
```

**Impact:**
- Frontend-only change → rebuild ~50MB image in ~1 min (vs ~10 min today)
- Backend-only change → rebuild ~500MB image in ~3 min, frontend stays running
- Total image size: ~550MB (vs ~2GB today)
- Runtime behavior: identical — same APIs, same DB, same workers
- Static files served by nginx directly (currently everything proxies through Python)

**What does NOT change:**
- Postgres — same container, same bind mount, same data
- Redis — same container
- `/opt/redash/env` — same environment file
- API endpoints, authentication, workers — identical
- Database schema, migrations — identical

**Build and deploy:**
```bash
# Build (can run in parallel, or in CI)
docker build -f Dockerfile.frontend -t 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-frontend:latest .
docker build -f Dockerfile.backend -t 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-backend:latest .

# Push to ECR
docker push 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-frontend:latest
docker push 864981728915.dkr.ecr.ap-south-1.amazonaws.com/redash-backend:latest

# On server
cp docker-compose.production.yml /opt/redash/docker-compose.yml
docker compose pull
docker compose up -d
```

**Rollback:** Change compose file back to old single image and `docker compose up -d`.

---

## Summary

| Change | Type | Risk | Effort |
|--------|------|------|--------|
| Frontend mock mode | Local dev | Zero — prod unaffected | Done |
| Cryptography fix | Both | Low — stable version | Done |
| Dev database on EC2 | Server setup | Zero — separate DB | 2 minutes |
| `bin/start-local` script | Local dev | Zero — convenience script | 10 minutes |
| Split Docker images | Production | Low — same runtime behavior, easy rollback | 1 hour to test |
| `.gitignore` / `.dockerignore` | Housekeeping | Zero | Done |

### Daily workflow after all changes

```bash
# Frontend work (90% of time) — no Docker, no backend, no DB
pnpm start:mock

# Backend work (10% of time) — no Docker on Mac
ssh -NfL 5432:localhost:5432 -L 6379:localhost:6379 ubuntu@tf-3p-india-server
bin/start-local server

# Deploy frontend change — fast, backend stays running
docker build -f Dockerfile.frontend ...
docker push ...
# On server: docker compose pull nginx && docker compose up -d nginx

# Deploy backend change — frontend stays running
docker build -f Dockerfile.backend ...
docker push ...
# On server: docker compose pull && docker compose up -d
```

### Resource comparison

| Setup | RAM on Mac | Docker needed? |
|-------|-----------|----------------|
| Current (full Docker) | ~3-4 GB | Yes |
| `pnpm start:mock` only | ~200 MB | No |
| Mock + local backend | ~400 MB | No |
| Building images for deploy | Temporary | Yes (or use CI) |
