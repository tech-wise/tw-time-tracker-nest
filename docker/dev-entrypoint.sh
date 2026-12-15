#!/bin/sh
# Purpose: Prepare the database, then start the API in watch mode.
# Boundary: Runs only as the API container entrypoint. Does not start Mailpit or Redis.
set -eu

npx prisma generate
npx prisma migrate deploy
npx tsx prisma/seed.ts

exec npm run start:dev
