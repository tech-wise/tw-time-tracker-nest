# TW Time Tracker API

NestJS API for the TW Time Tracker System. One process, one PostgreSQL database, REST under `/api/v1`.

## Layout

Business code lives in `src/modules`. Auth is the only module so far. Every module uses the same folders:

- `controllers` — routes. One service call each
- `services` — one use case per method
- `repositories` — the abstract repository class and its Prisma implementation
- `dto` — request and response DTOs
- `types` — the module's TypeScript types, declared once and imported from `types/index.ts`
- `guards`, `errors`, `adapters` — route guards, domain errors, and the hashing, crypto, clock, and log adapters

Shared code stays next to the modules, not inside them:

| Folder | What it is |
|---|---|
| `src/common` | Request id, the JSON envelope, the exception filter |
| `src/config` | Environment values read at startup |
| `src/database` | Prisma client |
| `src/mail` | In-process mail delivery to the host Mailpit |
| `src/health` | Liveness and readiness |
| `src/observability` | Prometheus metrics |

## Login

There is no public registration. CEO and administrator accounts are seeded.

1. `POST /api/v1/login` checks the email and password. A valid `tw_device` cookie skips the code and returns the session. Otherwise the response is `202` and a code is emailed.
2. `POST /api/v1/login/otp/{id}` checks the code and sets `tw_access` (15 minutes, path `/`) and `tw_refresh` (7 days, path `/api/v1`). The body is `{"code":"K7M2QP","trustDevice":true}`. `trustDevice` is optional and defaults to `false`, so `{"code":"K7M2QP"}` is also valid. `trustDevice: true` also sets `tw_device` for 30 days and names the device from the `User-Agent` header (for example `Chrome on Windows`, `Postman`, `Safari on iPhone`). The body takes no `label`; any extra field is rejected with `400`.
3. `GET /api/v1/session` reads the logged-in user. `POST /api/v1/session/refresh` rotates the cookies. `POST /api/v1/logout` ends the session and clears `tw_access` and `tw_refresh`. `tw_device` stays, so the next `POST /api/v1/login` from that browser returns `201` with no code. `DELETE /api/v1/trusted-devices/{id}` ends the trust.

Three wrong passwords start a 15-minute cooldown. The counter does not move during the cooldown. Seven wrong passwords block the account. An unknown email looks the same as a wrong password. A user who must change their password can only read the session, refresh it, and replace the password until they do.

The access token carries the session family id (`sid`). Each request checks that the family still has a live refresh token, so logout makes the access token return `401` at once. Tokens without `sid` are rejected and the user logs in again. Password reset, deactivation, and blocking revoke every refresh token and trusted device.

Seeded development accounts are listed in `prisma/seeders/users.seeder.ts`.

## Responses

Success:

```json
{ "success": true, "requestId": "...", "data": {} }
```

Failure:

```json
{ "success": false, "requestId": "...", "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed" } }
```

Validation errors add `error.details`. A cooldown adds `error.retryAfterSeconds`. A `204` response has no body. `requestId` is the same value as the `x-request-id` header.

Route details, including status codes, are in the Swagger UI at [http://localhost:3000/docs](http://localhost:3000/docs).

## Run in development

Development runs from Docker Compose. The API container applies migrations, seeds missing rows, and starts with reload. Compose does not start Mailpit; the API sends mail to the Mailpit container already running on the host. Its inbox is [http://localhost:8025](http://localhost:8025). Login and password-reset messages include an HTML part and a plain-text part. Their links use `APP_PUBLIC_URL` (`/verify` for the login code and `/reset-password` for password reset).

```sh
cp .env.example .env
docker compose up --build
```

The API listens on port 3000. PostgreSQL listens on port 5432. From this machine the database host is `localhost`. Inside Compose the API uses the hostname `postgres`.

`GET /api/v1/health/live` checks the process. `GET /api/v1/health/ready` checks PostgreSQL. `GET /metrics` is Prometheus text and is not under `/api/v1`.

Seed again on its own:

```sh
docker compose exec api npm run seed
```

A second seed inserts only rows that are not already present.

## Production build

```sh
npm run build
npm run start:prod
```

Swagger UI is off in production unless `SWAGGER_ENABLED=true`.
