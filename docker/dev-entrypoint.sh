#!/bin/sh
# Purpose: Prepare the database, then start the API in watch mode.
# Boundary: Runs only as the API container entrypoint. Does not start Mailpit or Redis.
# Does not seed. A restart must not mark or re-insert attendance. Seed on demand with npm run seed.
set -eu

npx prisma generate
npx prisma migrate deploy

exec npm run start:dev
