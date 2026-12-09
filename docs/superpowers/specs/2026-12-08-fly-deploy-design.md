# Fly.io Production Deploy — Design Spec

**Date:** 2026-12-08
**Status:** approved by the user on 2026-12-08, at about US$ 16.57/month.
**App name (user):** `impulsa`, served at `https://impulsa.fly.dev`.

## 1. What it is and why

Put this fork (`italojosedev/postiz-app`) online in production on Fly.io, at the lowest monthly
cost Fly allows for a stack that still runs, and deploy it automatically on every push to `main`.

The Fly account (`personal` org) is empty: the two old apps were deleted on 2026-12-08.

## 2. Goals, non-goals, anti-goals

**Goals**

- The whole stack runs on Fly for about US$ 16.50/month (the user's target is "around 16").
- A push to `main` builds and deploys the app with no manual step.
- Scheduled posts keep firing: the app, Temporal, Postgres and Redis stay up 24/7.

**Non-goals (can be added later without redoing this)**

- Custom domain. Start on `impulsa.fly.dev`; a domain later is `fly certs add` plus three URL variables.
- High availability, a second machine, a staging environment.
- Temporal UI and Elasticsearch. The UI can be opened on demand through `fly proxy`.
- Cloudflare R2. Uploads go to a Fly volume.
- Backups beyond Fly's automatic daily volume snapshots (kept 5 days).

**Anti-goals**

- A secret committed to the repository. The fork is public.
- A local `.env` copied into an image.
- Changing or breaking the upstream workflows in `.github/workflows`.

## 3. Constraints found in the code and on Fly

- The app is one container (`Dockerfile.dev`): nginx on port 5000 in front of frontend (4200),
  backend (3000) and orchestrator, started by pm2. On boot it runs `prisma db push`.
- It needs Postgres, Redis and a Temporal server. Temporal stores its state in Postgres;
  Elasticsearch is optional. The backend registers its own Temporal search attributes at boot.
- Redis holds only short-lived state (OAuth state, caches). Losing it on a restart is acceptable.
- Fly bills machines mostly by RAM: shared-cpu-1x costs $2.19/month with 256 MB and about
  $6.00/month per extra GB. `iad` and `ewr` are Fly's lowest-priced regions. Volumes cost
  $0.15/GB/month. Shared IPv4 and IPv6 are free.
- Fly's Free plan ($5 of usage a month, at most 3 machines) does not help: once a month's usage
  passes $5 the organization moves to Pay As You Go, which bills the whole month without the $5.
- Redis cannot be dropped. The code falls back to an in-memory mock when `REDIS_URL` is unset,
  but the mock is for tests: the API rate limiter needs real Redis and keys never expire in it.
- Fly's private network between apps is IPv6 only (`impulsa.internal`).
- `main` is 311 commits behind `dev`. A workflow only runs on pushes to `main` once the workflow
  file itself is on `main`.
- `.env` is in `.gitignore` but not in `.dockerignore`.

## 4. Approaches

| | Approach | Cost | Verdict |
|---|---|---|---|
| A | Four small machines in `iad`, one per service, all run by us, 2.25 GB of RAM in total | ~US$ 16.50/month | **Picked** |
| A' | Same as A with 3.25 GB in total (app at 2 GB) | ~US$ 23/month | Rejected by the user on cost |
| B | One 2 GB machine running everything, sharing the memory | ~US$ 14/month | Not picked now, kept as the fallback (see below) |
| C | Fly Managed Postgres (Basic) for the data | ~US$ 57/month or more | Rejected by the user on cost |
| D | Same as A in `gru` (São Paulo) | higher; the `gru` price could not be read from Fly's docs | Rejected on cost. Trade-off accepted: roughly 120 to 150 ms more latency for users in Brazil |

Fly Managed Postgres "Developer" ($4/month, 256 MB) costs the same as our own 512 MB Postgres,
but Temporal must create its own databases and 256 MB is too little for Postiz and Temporal
together, so the database stays on a machine we run.

The user asked for the cheapest machines Fly has and then for a total near US$ 16. All four
machines use shared-cpu-1x, the cheapest type. Since the bill is RAM, US$ 16.50 buys 2.25 GB in
total. The first split gives the app 1 GB, which is less than three Node processes want, so the
app leans on swap.

Approach B uses a small memory budget better, because the services share one pool instead of each
reserving its own. It is not picked now because it needs a hand-made image that also runs
Postgres, Redis and Temporal (Fly's multi-container Machines take one volume and the docs do not
say that a second container can mount it), and every deploy would restart the database. It is the
next step if the app does not hold at 1 GB and the user does not want to pay for more memory.

## 5. The design

### 5.1 Fly apps (region `iad`, all shared-cpu-1x, one machine each)

| App | Runs | RAM | Volume | Public | Est. $/month |
|---|---|---|---|---|---|
| `impulsa` | image built from `Dockerfile.dev` | 1024 MB + 2048 MB swap | `uploads` 1 GB at `/uploads` | HTTPS, port 5000 | 6.85 |
| `impulsa-db` | Fly Postgres (`fly postgres create`, single node) | 512 MB + 512 MB swap | 1 GB | no | 3.84 |
| `impulsa-temporal` | `temporalio/auto-setup:1.28.1`, Elasticsearch off | 512 MB + 512 MB swap | none | no | 3.69 |
| `impulsa-redis` | `redis:7-alpine`, no persistence, password required | 256 MB | none | no | 2.19 |
| | | | | **Total** | **~16.57** |

The memory budget is 2304 MB in total. Memory moves between machines in 256 MB steps at
$1.50/month each, so the split can change after measuring without changing the total. Volumes
start at 1 GB: they can grow later and can never shrink.

- `impulsa-db` holds three databases: the Postiz one, `temporal` and `temporal_visibility`.
  Postiz and Temporal each get their own Postgres user.
- The app reaches the others at `impulsa-db.internal:5432`, `impulsa-redis.internal:6379` and
  `impulsa-temporal.internal:7233`.
- Machines never auto-stop.

### 5.2 Files added to the repository

- `fly.toml` (root): the app. Build from `Dockerfile.dev`, `http_service` on port 5000 with
  `force_https`, the `/uploads` mount, VM size, swap, a health check with a long grace period
  (boot runs `prisma db push` and starts three processes), and the non-secret variables in `[env]`.
- `var/fly/temporal.fly.toml` and `var/fly/redis.fly.toml`: the two infra apps, next to the
  existing `var/docker/`. Postgres is created by `fly postgres create` and needs no file.
- `.github/workflows/deploy-fly.yml`: see 5.4.
- `.dockerignore`: add `.env`.

### 5.3 Configuration

- `[env]` in `fly.toml`: `MAIN_URL` and `FRONTEND_URL` = `https://impulsa.fly.dev`,
  `NEXT_PUBLIC_BACKEND_URL` = `https://impulsa.fly.dev/api`, `BACKEND_INTERNAL_URL` =
  `http://localhost:3000`, `TEMPORAL_ADDRESS`, `IS_GENERAL=true`, `STORAGE_PROVIDER=local`,
  `UPLOAD_DIRECTORY=/uploads`, `NEXT_PUBLIC_UPLOAD_DIRECTORY=/uploads`, `NX_ADD_PLUGINS=false`.
- Fly secrets on `impulsa`: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET` (generated), and every
  provider key (Stripe, Meta, OpenAI and the rest).
- The provider keys are set by the user with one `fly secrets import` from a file of their
  production values. The builder does not read the local `.env`.

### 5.4 CI/CD

`.github/workflows/deploy-fly.yml`, written like the existing `deploy-aws.yml`:

- Runs on push to `main` with the same `paths-ignore` list, and on `workflow_dispatch`.
- Guarded by `if: github.repository == 'italojosedev/postiz-app'`.
- One job: checkout, set up flyctl, `flyctl deploy --remote-only`. One deploy at a time.
- Uses the repository secret `FLY_API_TOKEN`, a deploy token limited to `impulsa`
  (`fly tokens create deploy`), stored with `gh secret set`.
- It deploys only `impulsa`. Postgres, Redis and Temporal are created once by hand and change rarely.
- Each deploy restarts the single machine: a few minutes of downtime per deploy.

### 5.5 Order of work

1. Create `impulsa-db`, its users and databases, then `impulsa-temporal`, then `impulsa-redis`.
2. Create `impulsa`, its volume and its secrets. Deploy once by hand from the branch that carries
   these files (cut from `dev`) to prove the stack works: the site opens, a user can register,
   a scheduled post creates a Temporal workflow.
3. Read the real memory and swap use of the four machines and move memory between them inside
   the 2304 MB budget. Going over the budget is the user's decision, never the builder's:
   report the numbers and what each extra 256 MB would cost.
4. Add the GitHub secret. Merge the files into `dev` the usual way. The first automatic deploy
   happens when `dev` reaches `main`.

Billing starts at step 1, at about US$ 0.55/day.

## 6. Risks accepted for the price

- One Postgres machine with no replica. If its volume is lost, the restore is the last daily
  snapshot: up to 24 hours of data gone.
- The app has 1 GB for three Node processes and one shared vCPU, so part of it lives on swap:
  slower pages and boots of several minutes. Whether it holds is only known after the first
  deploy. If it does not, the choices are more memory at $1.50/month per 256 MB (2 GB for the
  app brings the total back to about US$ 23) or approach B.
- Postgres and Temporal at 512 MB are estimates, to be corrected after the first deploy.

## 7. Calls made by the designer (not decided by the user)

- Region `iad`, not `gru`.
- The first memory split: app 1024 MB, Postgres 512 MB, Temporal 512 MB, Redis 256 MB.
- Four standard machines now, with the single shared machine (approach B) only as the fallback.
- Uploads on a Fly volume, not R2.
- Start on `impulsa.fly.dev`, no custom domain.
- Create the infrastructure now and validate with a manual deploy, so billing starts now.
- Redis with no persistence.

## 8. Left to the builder

- How Temporal listens on Fly's IPv6 private network (`BIND_ON_IP`, `TEMPORAL_BROADCAST_ADDRESS`),
  verified by connecting from the app machine before going on.
- How the Temporal dynamic config (`limit.maxIDLength: 255`) reaches the machine: a `[[files]]`
  entry in the toml or a two-line Dockerfile.
- Health check path and timings, deploy strategy, exact Redis flags.
- Building in GitHub's runner and pushing the image, if Fly's remote builder cannot build
  the image (the build needs a 4 GB Node heap).
