# Developer runbook — TW Time Tracker

How to run the **API** (`tw-time-tracker-nest`) and **web** (`tw-time-tracker-frontend`) together on a developer machine.

Expected sibling layout:

```text
~/tw-time-tracker-nest/       # this repo — Nest API + PostgreSQL
~/tw-time-tracker-frontend/   # React + Vite UI
```

## What you need

| Tool | Notes |
|---|---|
| Docker + Docker Compose | Primary way to run both stacks |
| Node.js 22+ | Optional, for host-side `npm` / tests |
| Mailpit (or any SMTP on port 1025) | Login / reset / welcome emails |

Mailpit is **not** started by either Compose file. Run it on the host (or as its own container) so SMTP `1025` and UI `8025` are available. Inbox: [http://localhost:8025](http://localhost:8025).

## Ports

| Service | URL / port |
|---|---|
| Web (Vite) | [http://localhost:5173](http://localhost:5173) |
| API | [http://localhost:3000](http://localhost:3000) |
| Swagger | [http://localhost:3000/docs](http://localhost:3000/docs) |
| PostgreSQL | `localhost:5432` |
| Mailpit UI | [http://localhost:8025](http://localhost:8025) |
| Mailpit SMTP | `localhost:1025` |

## 1. Backend (API + Postgres)

```sh
cd ~/tw-time-tracker-nest
cp .env.example .env
# Edit .env: set JWT_ACCESS_SECRET, OTP_HMAC_SECRET, and DEVICE_WEBHOOK_SECRET
# each to a random string of at least 32 characters.

docker compose up --build
```

On start the API container:

1. Generates the Prisma client  
2. Applies migrations  
3. Starts Nest in watch mode  

It does **not** seed. Seed once after the API is up (users, roles, departments, sample attendance):

```sh
docker compose exec api npm run seed
```

Compose network name: `tw-time-tracker-nest_default` (the frontend attaches to this).

### Seeded logins (development)

| Role | Email |
|---|---|
| CEO | `faisal@technologywisdom.com` |
| Administrator | `admin@technologywisdom.com` |

Other employees from the seed sheet are created without logins. Default passwords are set in `prisma/seeders/users.seeder.ts`.

With `NODE_ENV=development` (set by Compose), after a successful password step the login code **`123456`** is accepted instead of the emailed code. Production must not use that bypass.

### Useful API commands

```sh
# Seed on demand (only inserts missing rows). Restart does not seed.
docker compose exec api npm run seed

# Logs
docker compose logs -f api

# Health
curl -s http://localhost:3000/api/v1/health/live
curl -s http://localhost:3000/api/v1/health/ready
```

### After adding npm packages (API)

The `api_node_modules` volume can hide new packages until you refresh it:

```sh
docker compose exec api npm ci
# or wipe and rebuild:
docker compose down
docker volume rm tw-time-tracker-nest_api_node_modules
docker compose up --build
```

## 2. Frontend (web)

Start the **backend first** so the external Docker network exists.

```sh
cd ~/tw-time-tracker-frontend
docker compose up --build
```

The web container:

- Serves Vite on port `5173`
- Proxies browser `/api` → `http://api:3000` on the Nest Compose network
- Mounts source for hot reload; `node_modules` live in volume `web_node_modules`

Open [http://localhost:5173](http://localhost:5173). Sign in with a seeded account, then either enter the code from Mailpit or use `123456` in development.

### After adding npm packages (web)

Same pattern as the API — a stale named volume causes “Failed to resolve import …” errors (for example `@mui/material`):

```sh
docker compose exec web npm ci
docker compose restart web
# or:
docker compose down
docker volume rm tw-time-tracker-frontend_web_node_modules
docker compose up --build
```

### Optional: Vite on the host (no frontend Docker)

With the API already on `localhost:3000`:

```sh
cd ~/tw-time-tracker-frontend
npm ci
npm run dev
```

Vite defaults `API_PROXY_TARGET` to `http://127.0.0.1:3000`.

## 3. Login and OTP flow (local)

1. Open the web app → `/login`  
2. Submit email + password  
3. UI goes to `/verify` and stores pending OTP in **localStorage** for **10 minutes** (so a Mailpit `/verify` link works in another tab)  
4. Enter the emailed code, or `123456` in development  
5. Session cookies are set on the API origin via the Vite `/api` proxy  

Login-code emails include an **Enter your code** button → `{APP_PUBLIC_URL}/verify` (default `http://localhost:5173/verify`).

## 4. Environment cheat sheet

### API (`.env` from `.env.example`)

| Variable | Purpose |
|---|---|
| `POSTGRES_*` / `DATABASE_URL` | Database (Compose overrides URL to host `postgres`) |
| `JWT_ACCESS_SECRET` | Access-token signing (≥ 32 chars) |
| `OTP_HMAC_SECRET` | OTP hashing (≥ 32 chars) |
| `DEVICE_WEBHOOK_SECRET` | Biometric webhook header (≥ 32 chars) |
| `CORS_ORIGIN` | Frontend origin (`http://localhost:5173`) |
| `APP_PUBLIC_URL` | Links in emails |
| `APP_TIMEZONE` | “Today” for attendance (default `Asia/Karachi`) |
| `SMTP_*` | Mailpit on the host |
| `AVATAR_UPLOAD_DIR` | Optional. Local avatar folder (default `uploads/avatars`). Vercel uses PostgreSQL. |

Business rules (attendance cutoffs, pay bonus, lockout counts, avatar size/mime) live in `src/config/*.rules.ts`, not `.env`.

Apply Prisma migrations to the production database before deploying the Vercel backend. Vercel stores avatars in the `employee_avatars` table. Local deployments continue to use the configured upload folder.

Employee create/update may send optional multipart field `avatar` (JPEG/PNG/WebP, max 2MB). Account settings self-service: `PUT/GET/DELETE /api/v1/users/current/avatar`. Admin download: `GET /api/v1/employees/{id}/avatar` (`employees.read`). `avatarUrl` includes `?v=`, and that version changes when the avatar is replaced. Avatar downloads send `Cache-Control: private, no-cache`, so a replaced photo is not kept from the previous response.

Status cutoffs apply **only** to biometric punches (`POST /api/v1/device/punches` and `POST /api/v1/device/zkteco/punches`). A span of 2 hours or less from first check-in to latest check-out is `LEAVE`. A check-in after 11:00 is `HALF_ONSITE`, or `FULL_ONSITE` once the span reaches 8 hours. A check-in at or before 11:00 is `FULL_ONSITE`, or `HALF_ONSITE` when the check-out is at or before 16:00 and the span is 6 hours or less. Before any check-out, a check-in after 11:00 is `HALF_ONSITE` and an earlier one is `FULL_ONSITE`. Admin MANUAL attendance marks do not use them.

Unmarked weekdays tab: `GET /api/v1/attendance/unmarked` (`attendance.manage`). Default range is the current month; through the 2nd of a new month the previous month is still included (e.g. December stays listed until 2 January). Manual mark/unmark for a calendar day locks after that grace day. Day board multi filters: `departmentIds`, `employeeIds`, `statuses` (repeat or comma-separated). Mark via existing `PUT /employees/{id}/attendance/{date}` while still editable.

Attendance comments (Administrator / CEO via `attendance.manage`): `POST/GET/PATCH/DELETE /api/v1/employees/{id}/attendance/{date}/comments…` on an existing mark. Authors may delete their own comment only within 24 hours.

### Frontend (Compose)

| Variable | Purpose |
|---|---|
| `API_PROXY_TARGET` | Vite proxy target (`http://api:3000` in Docker) |
| `VITE_API_BASE_URL` | Leave empty so the browser calls same-origin `/api` |
| `CHOKIDAR_USEPOLLING` | File watching inside Docker |

## 5. Typical day-one checklist

1. Start Mailpit (SMTP 1025, UI 8025)  
2. `cd tw-time-tracker-nest && cp .env.example .env` → fill secrets → `docker compose up --build`  
3. Wait until `GET /api/v1/health/ready` succeeds  
4. `cd tw-time-tracker-frontend && docker compose up --build`  
5. Open [http://localhost:5173](http://localhost:5173) and sign in as `admin@technologywisdom.com`  
6. Complete OTP (`123456` or Mailpit)  
7. Confirm Swagger at [http://localhost:3000/docs](http://localhost:3000/docs) if you need raw API calls  

## 6. Troubleshooting

| Symptom | Likely fix |
|---|---|
| Frontend: `network tw-time-tracker-nest_default declared as external, but could not be found` | Start the Nest stack first |
| Frontend: Failed to resolve `@mui/...` (or other new deps) | `docker compose exec web npm ci` or remove `web_node_modules` volume |
| API will not start: secret length | Secrets in `.env` must be ≥ 32 characters |
| No login emails | Mailpit not listening on host `1025`; API uses `host.docker.internal` |
| `/verify` sends you to `/login` | Pending OTP missing or older than 10 minutes — sign in with password again |
| Port already in use | Stop the other process on `3000`, `5173`, `5432`, or `1025` |
| Seed did not change a password | Seed skips existing users; reset DB volume or change password in the app |

Reset Postgres data (destroys local DB):

```sh
cd ~/tw-time-tracker-nest
docker compose down
docker volume rm tw-time-tracker-nest_postgres_data
docker compose up --build
```

## 7. Stop everything

```sh
cd ~/tw-time-tracker-frontend && docker compose down
cd ~/tw-time-tracker-nest && docker compose down
```

Volumes (`postgres_data`, `*_node_modules`) are kept unless you remove them explicitly.
