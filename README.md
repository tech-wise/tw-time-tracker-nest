# TW Time Tracker API

NestJS API for the TW Time Tracker System. One process, one PostgreSQL database, REST under `/api/v1`.

**New developers:** follow [RUNBOOK.md](./RUNBOOK.md) to run the API and the frontend together (Docker, Mailpit, seeded logins, common fixes).

## Layout

Business code lives in `src/modules`: `auth`, `departments`, `employees`, `attendance`, `salary`, and `roles` (roles, permissions, and permission assignment). Every module uses the same folders:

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
2. `POST /api/v1/login/otp/{id}` checks the code and sets `tw_access` (15 minutes, path `/`) and `tw_refresh` (7 days, path `/`). The body is `{"code":"K7M2QP","trustDevice":true}`. `trustDevice` is optional and defaults to `false`, so `{"code":"K7M2QP"}` is also valid. `trustDevice: true` also sets `tw_device` for 30 days and names the device from the `User-Agent` header (for example `Chrome on Windows`, `Postman`, `Safari on iPhone`). The body takes no `label`; any extra field is rejected with `400`.
   In development (`NODE_ENV=development`, set by `docker-compose.yml`) the code `123456` is accepted in place of the emailed code, for a login that has passed the password step. Any other `NODE_ENV`, including production, has no bypass.
3. `GET /api/v1/session` reads the logged-in user. `POST /api/v1/session/refresh` rotates the cookies. `POST /api/v1/logout` ends the session and clears `tw_access` and `tw_refresh`. `tw_device` stays, so the next `POST /api/v1/login` from that browser returns `201` with no code. `DELETE /api/v1/trusted-devices/{id}` ends the trust.

Three wrong passwords start a 15-minute cooldown. The counter does not move during the cooldown. Seven wrong passwords block the account. An unknown email looks the same as a wrong password. A user who must change their password can only read the session, refresh it, and replace the password until they do.

The access token carries the session family id (`sid`). Each request checks that the family still has a live refresh token, so logout makes the access token return `401` at once. Tokens without `sid` are rejected and the user logs in again. Password reset, deactivation, and blocking revoke every refresh token and trusted device.

Seeded development emails are listed in [RUNBOOK.md](./RUNBOOK.md).

## Roles, departments, and employees

Every route below needs a signed-in user whose role holds the permission in the second column.

| Routes | Permission |
|---|---|
| `GET /api/v1/departments`, `GET /api/v1/departments/{id}` | `departments.read` |
| `POST /api/v1/departments`, `PATCH /api/v1/departments/{id}`, `DELETE /api/v1/departments/{id}` | `departments.manage` |
| `GET /api/v1/employees` (`page`, `pageSize`, `departmentId` or `departmentIds`, `employmentStatus`, `search`), `GET /api/v1/employees/{id}`, `GET /api/v1/employees/{id}/status-history`, `GET /api/v1/employees/{id}/exceptions` | `employees.read` |
| `GET /api/v1/employees/next-id` (`departmentId`, `joiningDate`) — suggested id `{departmentCode}{YY}{MM}{NNN}`; create may still send a different id | `employees.manage` |
| `POST /api/v1/employees`, `PATCH /api/v1/employees/{id}`, `POST /api/v1/employees/{id}/status`, `POST /api/v1/employees/{id}/exceptions`, `PATCH /api/v1/employees/{id}/exceptions/{exceptionId}`, `DELETE /api/v1/employees/{id}/exceptions/{exceptionId}`, `DELETE /api/v1/employees/{id}` | `employees.manage` |
| `GET /api/v1/roles`, `GET /api/v1/roles/{id}` | `roles.read` |
| `POST /api/v1/roles`, `PATCH /api/v1/roles/{id}`, `DELETE /api/v1/roles/{id}` | `roles.manage` |
| `GET /api/v1/permissions` | `permissions.read` |
| `PUT /api/v1/roles/{id}/permissions` (body `{"permissions":["employees.read"]}`) | `permissions.assign` (CEO must keep `roles.read`, `roles.manage`, `permissions.read`, `permissions.assign`, `salary.read`, `salary.manage`; only CEO can hold the salary permissions) |
| `GET /api/v1/attendance/statuses`, `GET /api/v1/attendance` (`date`, `departmentIds` / `departmentId`, `employeeIds`, `statuses`, `page`, `pageSize`), `GET /api/v1/attendance/log` (`from`, `to`, `departmentIds`, `employeeIds`, `search`, `page`, `pageSize`), `GET /api/v1/attendance/dashboard/summary` (`period=today\|this_week\|last_week\|this_month\|last_month\|this_year\|custom`, optional `from`/`to` for custom; cards include overtime, late arrivals, and late departures), `GET /api/v1/attendance/dashboard/employees` (`period`, `card` including `overtime` and `late_sitting`, optional `from`/`to`, `page`, `pageSize`, `sortBy`, `sortDir`), `GET /api/v1/attendance/dashboard/insights` (`period=this_week\|last_week\|this_month\|last_month\|this_year\|custom`, optional `from`/`to`), `GET /api/v1/attendance/dashboard/insights/employees` (`period`, `metric=arrival\|departure\|duration`, optional `from`/`to`, `page`, `pageSize`, `sortBy`, `sortDir`), `GET /api/v1/employees/{id}/attendance` (`from`, `to`) | `attendance.read` (plus `attendance.read_former` when the employee has resigned or been terminated) |
| `GET /api/v1/attendance/unmarked` (`from`, `to`, `departmentIds`, `employeeIds`, `page`, `pageSize`) — previous month stays listed through the 2nd of the new month; manual mark/unmark for a day locks after that | `attendance.manage` |
| `GET /api/v1/employees/{id}/salary-rate`, `GET /api/v1/employees/{id}/payslips`, `GET /api/v1/payroll-periods`, `GET /api/v1/payroll-periods/{id}` | `salary.read` (CEO) |
| `PUT /api/v1/employees/{id}/salary-rate`, `POST /api/v1/payroll-periods`, `POST /api/v1/payroll-periods/{id}/recalculate`, `POST /api/v1/payroll-periods/{id}/finalize`, `POST /api/v1/employees/{id}/payslips` (body `{"year":2026,"month":11}`) | `salary.manage` (CEO) |
| `PUT /api/v1/employees/{id}/attendance/{date}` (body `{"status":"FULL_WFH","note":"..."}`), `DELETE /api/v1/employees/{id}/attendance/{date}` | `attendance.manage` |
| `GET /api/v1/employees/{id}/attendance/{date}/comments` | `attendance.read` |
| `POST /api/v1/employees/{id}/attendance/{date}/comments` (body `{"body":"..."}`), `PATCH .../comments/{commentId}`, `DELETE .../comments/{commentId}` | `attendance.manage` (Administrator / CEO). Authors may delete their own comment only within 24 hours. |
| `POST /api/v1/device/punches` (header `x-device-secret`, body `employeeCode` and/or `email`, optional `punchedAt`) | device webhook secret (no session) |
| `POST /api/v1/device/zkteco/punches` (header `x-device-secret`, body `deviceSerial`, `deviceUserId`, `punchedAt` as `YYYY-MM-DD HH:MM:SS`) | device webhook secret and a serial in `ZKTECO_DEVICE_SERIALS` (no session) |

Salary is CEO-only. Updating a rate keeps the previous amount as history, and an update without `currencyCode` keeps the current currency. A payroll period starts as DRAFT (including the current mid-month), can be recalculated, and becomes FINALIZED after its month ends once every payslip has been calculated after that month. Finalizing also needs a full calculation whose attendance, holidays, employee exceptions, salary rates, and employment status are still current; otherwise the period must be recalculated. Skipped employees are stored with the period. Company holidays follow the attendance edit deadline and cannot change in a finalized payroll month. `POST /employees/{id}/payslips` generates or refreshes one employee. The CEO is not included in payroll. A `SALARY_OUTSIDE_SYSTEM` exception marks an employee whose salary is handled outside the system: every month its dates touch skips them with reason `EXCLUDED_FROM_PAYROLL`, even when they have a salary rate, and generating a single payslip for that month is refused. Pay starts from employed weekdays. An unmarked working day up to today deducts 1.0 day, unless an `ATTENDANCE_WITHOUT_TIMES` exception covers that date: it then counts as present and deducts nothing. This applies per date, so a month can be partly covered, and marks on covered dates follow the normal rules below. The first `LEAVE` in a calendar month is free; further `LEAVE`s deduct 1.0 day each. Sandwich leave: if Friday and the following Monday are both `LEAVE`, the Saturday and Sunday between them also count as `LEAVE` for payroll deduction when both Friday and Monday were employed days. Total deductions never exceed the employed working days. `HALF_ONSITE` and `HALF_WFH` deduct 0.5 each. `FULL_ONSITE`, `FULL_WFH`, and `HALF_ONSITE_HALF_WFH` deduct nothing. After the month ends, a perfect-attendance bonus (+1 day) applies only when the employee was employed all weekdays, had zero `LEAVE`, zero unmarked working days, and zero `HALF_ONSITE`/`HALF_WFH`; exactly one half day gives half the bonus. A covered day without a mark deducts nothing but still counts as unmarked for the bonus. Amounts are decimal strings (for example `"150000.00"`).

Employees with status `RESIGNED` or `TERMINATED` are left out of `GET /api/v1/attendance` and `GET /api/v1/attendance/unmarked`. Reading their attendance needs `attendance.read_former` (the CEO holds it). Marking or removing it also needs that permission, and works only for dates they were employed and still inside the edit window.

Attendance statuses are `FULL_ONSITE`, `HALF_ONSITE`, `HALF_WFH`, `FULL_WFH`, `LEAVE`, and `HALF_ONSITE_HALF_WFH` (labels: Full on-site, Half on-site, Half WFH, Full WFH, Leave, Half on-site / half WFH). Each response carries a `label`. Multi filters on the day board and unmarked list accept repeated query params or a comma-separated list (`departmentIds`, `employeeIds`, `statuses`). Cascading UX: departments → `GET /employees?departmentIds=…` → attendance with `departmentIds` + `employeeIds` + `statuses`. `GET /attendance/unmarked` (permission `attendance.manage`) returns employees with unmarked weekdays in range. Default range is the current month start..today; through the 2nd of a new month the previous month is still included (e.g. December 1–31 stays listed until 2 January). Manual mark/unmark for a calendar day locks after that grace day (`ATTENDANCE_RULES.unmarkedEditGraceDay`). The seed adds two months of dummy attendance for the seeded employees. "Today" follows `APP_TIMEZONE` (default `Asia/Karachi`).

Office hours are **09:00–18:00** (`APP_TIMEZONE`, default `Asia/Karachi`). Attendance records carry `checkInAt` / `checkOutAt`. The biometric device posts to `/api/v1/device/punches` with `x-device-secret`. The ZKTeco K50 is read by the `k50-bridge` Python service, which lives outside this repo and posts each punch to `/api/v1/device/zkteco/punches`. Register each person on the K50 with their `employeeNumber` as the user ID; the database assigns that number and employee responses return it. List the machine serial in `ZKTECO_DEVICE_SERIALS`. On `/api/v1/device/punches`, identify the person with `employeeCode` and/or `email`. Each punch opens a session when none is open and closes the open session otherwise. The attendance record keeps the first session's check-in and the latest closed session's check-out, also while a later session is open. A scan within 5 minutes of the latest punch is ignored. `GET /api/v1/employees/{id}/attendance/{date}/sessions` lists the day's sessions. Manual edits keep those sessions; removing the day removes them. Device punches never replace a MANUAL mark and follow the same date limits as manual marks. Status cutoffs in `src/config/machine-attendance.rules.ts` apply **only** to those DEVICE punches. A span of 2 hours or less from first check-in to latest check-out is `LEAVE`. A check-in after 11:00 is `HALF_ONSITE`, or `FULL_ONSITE` once the span reaches 8 hours. A check-in at or before 11:00 is `FULL_ONSITE`, or `HALF_ONSITE` when the check-out is at or before 16:00 and the span is 6 hours or less. Before any check-out, a check-in after 11:00 is `HALF_ONSITE` and an earlier one is `FULL_ONSITE`. Admin MANUAL marking (`PUT /api/v1/employees/{id}/attendance/{date}`) stores the status as sent (optional `checkInTime` / `checkOutTime` as `HH:MM`; non-LEAVE defaults to 09:00–18:00) and does not apply those cutoffs. The employee exceptions are `ATTENDANCE_WITHOUT_TIMES` and `SALARY_OUTSIDE_SYSTEM`; an employee can have both at once. `SALARY_OUTSIDE_SYSTEM` only affects payroll. With `ATTENDANCE_WITHOUT_TIMES`, on the dates it covers (`startsOn` to the optional `endsOn`), the employee may be marked but does not have to be. Their unmarked days are left out of `GET /api/v1/attendance/unmarked` and of the dashboard's unmarked and expected counts. A non-leave manual mark keeps its status and stores no times, even when times are sent. The first device punch on an unmarked day stores `FULL_ONSITE` with no times and no session, and later scans that day change nothing. Leave marks, existing marks, and dates outside the exception follow the normal rules. In payroll, an unmarked covered working day counts as present and deducts nothing.

Administrators and the CEO (via `attendance.manage`) can add comments on any existing attendance day (`POST /employees/{id}/attendance/{date}/comments`). Authors may delete their own comment only within 24 hours of posting it. Comments live in `attendance_comments` and are removed if the attendance row is deleted.

Business rules live in `src/config/*.rules.ts` (not `.env`): machine attendance cutoffs, durations, the repeat-scan window, and the edit deadline day in `src/config/machine-attendance.rules.ts`, office hours and range limits in `attendance.rules.ts`, pay bonus and default currency in `salary.rules.ts`, login lockout and session lifetimes in `auth.rules.ts`, and the shared list page size in `pagination.rules.ts` (`defaultPageSize` 20, `maxPageSize` 100). Secrets and host URLs stay in `.env`.

Every user is an employee; not every employee is a user. Login is linked by email (`users.email` → `employees.email`); there is no `employees.user_id`. Creating an employee (`POST /api/v1/employees`) with `isAdmin` true also creates an ADMINISTRATOR login for the same email and emails a temporary password; `mustChangePassword` stays set until `PUT /api/v1/users/current/password`. With `isAdmin` false (default) only the employee row is created (no login). The EMPLOYEE role is not used for now. CEO accounts are seed-only. Optional nested `emergencyContact` (required `phoneNumber`; optional `firstName`, `lastName`, `relationship` (free text, up to 20 characters), and `contactEmployeeCode`; at least one of the names or `relationship` must be given) is stored 1:1 and returned on employee detail; send `null` on update to clear it. Profile/account routes live under the users module: `GET /api/v1/users/current/profile`, avatar upload/download/clear at `/api/v1/users/current/avatar`, and password change at `PUT /api/v1/users/current/password`. Optional avatar on create/update: send `multipart/form-data` with file field `avatar` (JPEG/PNG/WebP, max 2MB) on `POST /employees` or `PATCH /employees/{id}`; JSON without a file still works. Local deployments store avatar files on disk. Vercel stores them in `employee_avatars`. Neither stores the image on the `employees` table. Employee responses include `avatarUrl` when an avatar exists, with a `?v=` query that changes when the avatar is replaced; admins can also use `GET /api/v1/employees/{id}/avatar`. Avatar downloads send `Cache-Control: private, no-cache`. New employee ids are suggested as `{departmentCode}{YY}{MM}{NNN}` from the department code, joining year, joining month, and the next number for that department code (`GET /employees/next-id`). The create form fills that value and still lets it be edited. An employee has a free-text `designation`, a `joiningDate`, and an `employmentStatus` of `PERMANENT`, `CONTRACT`, `PROBATION`, `TERMINATED`, or `RESIGNED`. The status changes with `POST /api/v1/employees/{id}/status` (body `status`, optional `effectiveDate` and `reason`). A department or role that is still in use returns `409`. An employee with a login cannot be deleted.

## Responses

Success:

```json
{ "success": true, "requestId": "...", "message": "...", "data": {} }
```

Failure:

```json
{ "success": false, "requestId": "...", "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed" } }
```

Validation errors add `error.details`. A cooldown adds `error.retryAfterSeconds`. Creating a department or role returns `Creation successful.`; creating an employee or salary record returns `Record added successfully.`; updates and deletes use `Updated successfully.` and `Deletion successful.`; marking attendance returns `Attendance marked successfully.` A `204` response has no body (`POST /logout`, `DELETE /trusted-devices/{id}`). `requestId` is the same value as the `x-request-id` header.

Route details, including status codes, are in the Swagger UI at [http://localhost:3000/docs](http://localhost:3000/docs).

## Run in development

Development runs from Docker Compose. The API container applies migrations and starts with reload. It does not seed on start or restart. Compose does not start Mailpit; the API sends mail to the Mailpit container already running on the host. Its inbox is [http://localhost:8025](http://localhost:8025). Login and password-reset messages include an HTML part and a plain-text part. Their links use `APP_PUBLIC_URL` (`/verify` for the login code and `/reset-password` for password reset).

```sh
cp .env.example .env
docker compose up --build
```

The API listens on port 3000. PostgreSQL listens on port 5432. From this machine the database host is `localhost`. Inside Compose the API uses the hostname `postgres`.

`GET /api/v1/health/live` checks the process. `GET /api/v1/health/ready` checks PostgreSQL. `GET /metrics` is Prometheus text and is not under `/api/v1`.

Seed on demand (first run, or later if you want missing development rows):

```sh
docker compose exec api npm run seed
```

A second seed inserts only rows that are not already present. Restarting the API container does not seed.

## Production build

```sh
npm run build
npm run start:prod
```

Swagger UI is off in production unless `SWAGGER_ENABLED=true`.
