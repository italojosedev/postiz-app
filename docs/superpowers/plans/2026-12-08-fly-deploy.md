# Fly.io Production Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run this fork on Fly.io as `impulsa` for about US$ 16.57/month and deploy it on every push to `main`.

**Architecture:** Four Fly apps in `iad`, one shared-cpu-1x machine each: the app (existing `Dockerfile.dev` image), unmanaged Fly Postgres, Temporal `auto-setup` storing its state in that Postgres, and Redis. They talk over Fly's private IPv6 network. A GitHub Actions workflow deploys only the app.

**Tech Stack:** flyctl 0.5.20, Fly Machines, `temporalio/auto-setup:1.28.1`, `redis:7-alpine`, Fly Postgres (Flex), GitHub Actions, `gh`.

**Spec:** `docs/superpowers/specs/2026-12-08-fly-deploy-design.md`

## Global Constraints

- Fly org `personal`, region `iad`, every machine `shared-cpu-1x`, one machine per app (`--ha=false`).
- Memory budget: 2304 MB in total. First split: `impulsa` 1024, `impulsa-db` 512, `impulsa-temporal` 512, `impulsa-redis` 256. Never exceed the budget without the user's answer.
- The repository is public. No secret value in any committed file, commit message or command text.
- No secret value in tool output either. Commands read secrets from `~/.config/impulsa-fly/secrets.env` through shell variables, and commands that print a secret write to a file in that folder (mode 600), never to the terminal.
- Never read the repository's `.env`.
- Do not edit existing files under `.github/workflows`. Do not edit `Dockerfile.dev`.
- Work in the worktree `.claude/worktrees/fly-deploy`, branch `chore/fly-deploy`, cut from `dev`. Never push. Never run git against the main checkout.
- The GitHub repository is `italojosedev/postiz-app`. Every `gh` command passes `-R italojosedev/postiz-app` (the fork's default target is the upstream repository).
- Pull request text, if one is written, follows `.github/PULL_REQUEST_TEMPLATE.md` with a `# QA` section.

## Review Focus

- Boot takes longer than the health check's grace period (1 GB, one shared vCPU, `prisma db push` on every boot): the deploy is reported as failed while the app is fine. Measured in Task 4, step 7.
- A Node process dies with "heap out of memory" or the kernel kills one: pm2 restarts it silently and users see errors. Checked in Task 4, step 6 and Task 6, step 2.
- The machine restarts: uploads must survive (volume) and the app must come back with an empty Redis. Tested in Task 6, step 3.
- The backend cannot register its two Text search attributes because Temporal's SQL visibility allows only three per namespace: the backend fails to start. Prevented by `SKIP_ADD_CUSTOM_SEARCH_ATTRIBUTES`, checked in Task 4, step 5.
- A `main` commit whose schema change `prisma db push` refuses (data loss): the single machine is already replaced, so the site is down until a fix is pushed. Not testable here; written into the handoff in Task 7, step 3.

---

### Task 0: Workspace

**Files:**
- Create: `~/.config/impulsa-fly/secrets.env` (outside the repository, mode 600)
- Move: the spec and this plan from the main checkout into the worktree

**Interfaces:**
- Produces: variables `JWT_SECRET`, `REDIS_PASSWORD`, `TEMPORAL_DB_PASSWORD` in `secrets.env`, each 48 hex characters, loaded with `set -a; . ~/.config/impulsa-fly/secrets.env; set +a`.

- [ ] **Step 1:** Create the worktree with superpowers:using-git-worktrees: branch `chore/fly-deploy` from `dev`.
- [ ] **Step 2:** Copy `docs/superpowers/specs/2026-12-08-fly-deploy-design.md` and `docs/superpowers/plans/2026-12-08-fly-deploy.md` into the worktree, then delete both from the main checkout (untracked copies there would block the user's later `git merge --ff-only`).
- [ ] **Step 3:** Create `~/.config/impulsa-fly` (mode 700) and `secrets.env` (mode 600) with the three variables, each from `openssl rand -hex 24`.
- [ ] **Step 4: Verify.** Run `wc -l ~/.config/impulsa-fly/secrets.env` and `stat -f '%Lp' ~/.config/impulsa-fly/secrets.env`. Expected: `3` and `600`.

### Task 1: Postgres (`impulsa-db`)

**Interfaces:**
- Consumes: `TEMPORAL_DB_PASSWORD`.
- Produces: Postgres at `impulsa-db.internal:5432`; role `temporal` with `LOGIN CREATEDB`.

- [ ] **Step 1:** Run `fly postgres create --name impulsa-db --org personal --region iad --vm-size shared-cpu-1x --vm-memory 512 --initial-cluster-size 1 --volume-size 1`, with all output redirected to `~/.config/impulsa-fly/postgres-create.log` (it contains the superuser password). `chmod 600` the log.
- [ ] **Step 2:** `fly machine update <id> -a impulsa-db --swap-size 512 --yes`.
- [ ] **Step 3:** Create the role over `fly ssh console -a impulsa-db -C` with `su postgres -c "psql -p 5433 -c ..."`: `CREATE ROLE temporal LOGIN CREATEDB PASSWORD '<TEMPORAL_DB_PASSWORD>'`.
- [ ] **Step 4: Verify.** `fly status -a impulsa-db` shows one machine, `started`, 3 checks passing. `fly machine status <id> -a impulsa-db` shows 512 MB. `psql -At -c "select rolcreatedb from pg_roles where rolname='temporal'"` prints `t`.

### Task 2: Temporal (`impulsa-temporal`)

**Files:**
- Create: `var/fly/temporal.fly.toml`
- Create: `var/fly/temporal-dynamicconfig.yaml`

**Interfaces:**
- Consumes: role `temporal` from Task 1; `TEMPORAL_DB_PASSWORD`.
- Produces: Temporal frontend at `impulsa-temporal.internal:7233`, namespace `default`, no custom search attributes pre-registered.

- [ ] **Step 1:** Write `var/fly/temporal-dynamicconfig.yaml` with only `limit.maxIDLength` = 255, in the format of `dynamicconfig/development-sql.yaml` (leave out its dev-only `forceSearchAttributesCacheRefreshOnRead`).
- [ ] **Step 2:** Write `var/fly/temporal.fly.toml`:
  - `app = "impulsa-temporal"`, `primary_region = "iad"`, `swap_size_mb = 512`
  - `[build] image = "temporalio/auto-setup:1.28.1"`
  - `[[vm]] size = "shared-cpu-1x"`, `memory = "512mb"`
  - `[[files]]` placing the dynamic config at `/etc/temporal/config/dynamicconfig/production-sql.yaml`
  - `[env]`: `DB=postgres12`, `DB_PORT=5432`, `POSTGRES_SEEDS=impulsa-db.internal`, `POSTGRES_USER=temporal`, `DBNAME=temporal`, `VISIBILITY_DBNAME=temporal_visibility`, `ENABLE_ES=false`, `DEFAULT_NAMESPACE=default`, `SKIP_ADD_CUSTOM_SEARCH_ATTRIBUTES=true`, `SQL_MAX_CONNS=5`, `SQL_MAX_IDLE_CONNS=5`, `DYNAMIC_CONFIG_FILE_PATH=config/dynamicconfig/production-sql.yaml`
  - `[experimental] entrypoint` that sets `BIND_ON_IP` to `$FLY_PRIVATE_IP` and then execs the image's own `/etc/temporal/entrypoint.sh autosetup`. The image otherwise binds to the machine's private IPv4, which other Fly apps cannot reach.
  - No `[http_service]` and no `[[services]]`: it must not be public.
- [ ] **Step 3:** `fly apps create impulsa-temporal --org personal`, then set the secret `POSTGRES_PWD` from `TEMPORAL_DB_PASSWORD` with `fly secrets set --stage`.
- [ ] **Step 4:** `fly deploy -c var/fly/temporal.fly.toml --ha=false`.
- [ ] **Step 5: Verify.** `fly logs -a impulsa-temporal --no-tail` has no `panic`, `fatal` or `connection refused` after the last start. On `impulsa-db`, `psql -At -c "select datname from pg_database"` lists `temporal` and `temporal_visibility`. From the `impulsa-db` machine, `bash -c 'echo > /dev/tcp/impulsa-temporal.internal/7233' && echo open` prints `open` (proves another app reaches it over IPv6). `temporal operator namespace describe default` on the Temporal machine succeeds.
- [ ] **Step 6: Commit** `var/fly/temporal.fly.toml` and `var/fly/temporal-dynamicconfig.yaml`: `chore: add the Fly config for Temporal`.

### Task 3: Redis (`impulsa-redis`)

**Files:**
- Create: `var/fly/redis.fly.toml`

**Interfaces:**
- Consumes: `REDIS_PASSWORD`.
- Produces: Redis at `impulsa-redis.internal:6379`, user `default`, password `REDIS_PASSWORD`.

- [ ] **Step 1:** Write `var/fly/redis.fly.toml`: `app = "impulsa-redis"`, `primary_region = "iad"`, `[build] image = "redis:7-alpine"`, `[[vm]] size = "shared-cpu-1x"`, `memory = "256mb"`, and a start command that runs `redis-server` with `--requirepass` from the `REDIS_PASSWORD` environment variable, `--save ""`, `--appendonly no`, `--maxmemory 128mb`, `--maxmemory-policy allkeys-lru`. No `[http_service]`, no `[[services]]`, no volume.
- [ ] **Step 2:** `fly apps create impulsa-redis --org personal`, set the secret `REDIS_PASSWORD` with `--stage`, `fly deploy -c var/fly/redis.fly.toml --ha=false`.
- [ ] **Step 3: Verify.** On the Redis machine, `redis-cli ping` without a password answers `NOAUTH`, and with the password answers `PONG`. From the `impulsa-db` machine, `bash -c 'echo > /dev/tcp/impulsa-redis.internal/6379' && echo open` prints `open`.
- [ ] **Step 4: Commit** `var/fly/redis.fly.toml`: `chore: add the Fly config for Redis`.

### Task 4: The app (`impulsa`)

**Files:**
- Create: `fly.toml`
- Modify: `.dockerignore` (add a `.env` line)

**Interfaces:**
- Consumes: Postgres (Task 1), Temporal (Task 2), Redis (Task 3), `JWT_SECRET`, `REDIS_PASSWORD`.
- Produces: `https://impulsa.fly.dev`, with the backend at `/api/`.

- [ ] **Step 1:** Add `.env` to `.dockerignore`.
- [ ] **Step 2:** Write `fly.toml`:
  - `app = "impulsa"`, `primary_region = "iad"`, `swap_size_mb = 2048`
  - `[build] dockerfile = "Dockerfile.dev"`
  - `[[vm]] size = "shared-cpu-1x"`, `memory = "1024mb"`
  - `[[mounts]] source = "uploads"`, `destination = "/uploads"`, `initial_size = "1gb"`
  - `[http_service] internal_port = 5000`, `force_https = true`, `auto_stop_machines = "off"`, `auto_start_machines = false`, `min_machines_running = 1`
  - One `[[http_service.checks]]`: `GET /api/` (nginx forwards it to the backend root, which answers 200 `App is running!`), `interval = "30s"`, `timeout = "10s"`, `grace_period = "5m"`
  - `[env]`: `MAIN_URL` and `FRONTEND_URL` = `https://impulsa.fly.dev`, `NEXT_PUBLIC_BACKEND_URL` = `https://impulsa.fly.dev/api`, `BACKEND_INTERNAL_URL` = `http://localhost:3000`, `TEMPORAL_ADDRESS` = `impulsa-temporal.internal:7233`, `IS_GENERAL=true`, `STORAGE_PROVIDER=local`, `UPLOAD_DIRECTORY=/uploads`, `NEXT_PUBLIC_UPLOAD_DIRECTORY=/uploads`, `NX_ADD_PLUGINS=false`, `NODE_OPTIONS=--max-old-space-size=512` (on a 1 GB machine Node's default heap limit is about a quarter of the RAM, too little for the backend)
- [ ] **Step 3:** `fly apps create impulsa --org personal`. `fly postgres attach impulsa-db -a impulsa` (creates database and user `impulsa` and stages `DATABASE_URL`); redirect its output to `~/.config/impulsa-fly/postgres-attach.log`, mode 600.
- [ ] **Step 4:** `fly secrets set --stage -a impulsa` with `JWT_SECRET` and `REDIS_URL` = `redis://default:<REDIS_PASSWORD>@impulsa-redis.internal:6379/?family=6` (`family=6` because ioredis resolves IPv4 only by default and `.internal` names are IPv6 only).
- [ ] **Step 5:** From the worktree root: `fly deploy --ha=false --remote-only --build-arg NEXT_PUBLIC_VERSION=<short commit hash>`. If the remote builder fails for lack of memory, retry once with `--depot=false`; if that also fails, stop and report (the fallback, building in GitHub's runner, changes Task 5).
- [ ] **Step 6: Verify the stack.**
  - `curl -s https://impulsa.fly.dev/api/` prints `App is running!`.
  - `curl -s -o /dev/null -w '%{http_code}' -L https://impulsa.fly.dev/auth` prints `200`.
  - `curl -s -X POST https://impulsa.fly.dev/api/auth/login -H 'content-type: application/json' -d '{"email":"nobody@example.com","password":"wrong-password-1","provider":"LOCAL"}'` answers with an HTTP 4xx and a JSON or text error, not 5xx (proves backend to Postgres, without creating data).
  - On the Temporal machine, `temporal operator search-attribute list` shows `organizationId` and `postId` (the backend registered them), and `temporal task-queue describe --task-queue main` shows at least one poller (the orchestrator is connected).
  - On the Redis machine, `redis-cli info clients` shows `connected_clients` of 2 or more.
  - `fly logs -a impulsa --no-tail` has no `heap out of memory`, `ENOTFOUND`, `ECONNREFUSED` or `Out of memory`.
- [ ] **Step 7: Measure the boot.** `fly machine restart <id> -a impulsa`, then time until `curl https://impulsa.fly.dev/api/` answers 200 again. If it is over 4 minutes, raise `grace_period` to twice the measured time and redeploy.
- [ ] **Step 8: Commit** `fly.toml` and `.dockerignore`: `chore: add the Fly config for the app`.

### Task 5: Deploy on push to `main`

**Files:**
- Create: `.github/workflows/deploy-fly.yml`

**Interfaces:**
- Consumes: app `impulsa` and the root `fly.toml` from Task 4.
- Produces: repository secret `FLY_API_TOKEN`; workflow `Deploy to Fly`.

- [ ] **Step 1:** Write `.github/workflows/deploy-fly.yml` in the style of `deploy-aws.yml`:
  - `name: Deploy to Fly`
  - `on.push.branches: [main]` with the same `paths-ignore` list as `deploy-aws.yml`, plus `workflow_dispatch`
  - `permissions: contents: read`
  - `concurrency: group: deploy-fly`, `cancel-in-progress: false`
  - one job `deploy`, `if: github.repository == 'italojosedev/postiz-app'`, `runs-on: ubuntu-latest`
  - steps: `actions/checkout@v4`, `superfly/flyctl-actions/setup-flyctl@master`, then `flyctl deploy --remote-only --ha=false --build-arg NEXT_PUBLIC_VERSION=${{ github.sha }}` with `FLY_API_TOKEN: ${{ secrets.FLY_API_TOKEN }}`
- [ ] **Step 2:** `fly tokens create deploy -a impulsa -n github-actions` piped straight into `gh secret set FLY_API_TOKEN -R italojosedev/postiz-app`. The token is never printed.
- [ ] **Step 3: Verify.** `gh secret list -R italojosedev/postiz-app` lists `FLY_API_TOKEN`. The workflow file parses as YAML and `git diff --stat` shows no change to any other file under `.github/`. The workflow itself cannot run before the file is on `main`; say so in the handoff.
- [ ] **Step 4: Commit** `.github/workflows/deploy-fly.yml`: `ci: deploy to Fly on push to main`.

### Task 6: Measure and rebalance

**Interfaces:**
- Consumes: the four running machines, up for at least 15 minutes.
- Produces: the measured numbers and the final split, written into the spec's section 5.1.

- [ ] **Step 1:** On each machine run `free -m`. Record RAM used, RAM available and swap used.
- [ ] **Step 2:** Check for memory kills: `fly logs --no-tail` of each app for `Out of memory`, `oom`, `heap out of memory`; `pm2 list` on the app machine shows zero restarts for `backend`, `frontend` and `orchestrator`.
- [ ] **Step 3: Restart test.** Create `/uploads/.restart-test` on the app machine, `fly machine restart`, wait for `/api/` to answer 200, confirm the file is still there, delete it.
- [ ] **Step 4:** Move memory between machines in 256 MB steps so that no machine has more than half of its RAM in swap, keeping the total at 2304 MB. A machine with less than 60% of its RAM in use gives memory up first. Apply with `fly machine update --vm-memory` for `impulsa-db` and by editing the `memory` value in the toml and redeploying for the others.
- [ ] **Step 5:** If the app still has more than half of its RAM in swap, or any process was killed, stop: report the numbers to the user with the price of each extra 256 MB ($1.50/month) and the single-machine alternative from the spec. Do not raise the budget.
- [ ] **Step 6:** Update the table in the spec's section 5.1 with the final split and commit: `docs: record the measured memory split`.

### Task 7: Review and handoff

**Files:**
- Create: `~/.config/impulsa-fly/provider-keys.env` (outside the repository, mode 600)

- [ ] **Step 1:** Write `provider-keys.env`: every variable name from `.env.example` that is not already set by `fly.toml` or by Task 4, each with an empty value, for the user to fill in. The user applies it with `fly secrets import -a impulsa < ~/.config/impulsa-fly/provider-keys.env` after deleting the lines they leave empty.
- [ ] **Step 2:** Run one fresh review agent over `git diff dev...chore/fly-deploy`: do the new files look like the existing ones (`deploy-aws.yml`, `var/docker/`), is any secret or any `.env` content committed, does anything contradict the spec.
- [ ] **Step 3:** Merge `dev` into `chore/fly-deploy` inside the worktree, then tell the user:
  - to run `git merge --ff-only chore/fly-deploy` in the main checkout;
  - that the first automatic deploy happens when `dev` reaches `main`, and that a schema change `prisma db push` refuses will leave the site down until fixed, so `main` should only receive commits that booted on `dev` code;
  - where the secrets are (`~/.config/impulsa-fly/`) and how to send the provider keys;
  - the measured memory numbers and the monthly cost.
