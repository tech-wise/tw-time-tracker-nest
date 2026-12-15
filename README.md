# TW Time Tracker API

Minimal NestJS and TypeScript backend for the TW Time Tracker System.

## Run in development

Development runs from Docker Compose. The API container applies migrations, seeds any missing rows, and starts the API with reload.

```sh
cp .env.example .env
docker compose up --build
```

The API listens on port 3000. PostgreSQL listens on port 5432. From this machine the database host is `localhost`. Inside Compose the API uses the hostname `postgres`.

Seed again after a schema change, or on its own:

```sh
docker compose exec api npm run seed
```

A second seed inserts only rows that are not already present.

## Production build

```sh
npm run build
npm run start:prod
```
