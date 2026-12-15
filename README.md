# TW Time Tracker API

Minimal NestJS and TypeScript backend for the TW Time Tracker System.

## Run locally

Use Node.js 22 or later and npm.

```sh
npm ci
npm run start:dev
```

The HTTP server listens on port 3000 by default. Set the `PORT` environment variable to override it. The starter has no routes, so visiting `/` returns HTTP 404.

## Production build

```sh
npm run build
npm run start:prod
```
