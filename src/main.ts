// Purpose: Start the HTTP server and the global request pipeline.
// Boundary: Route behavior stays in modules. /iclock stays outside /api/v1 and accepts a plain text body. Swagger is off in production unless SWAGGER_ENABLED is set.
import { RequestMethod, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { DomainExceptionFilter } from "./common/domain-exception.filter";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  // The ZKTeco machine posts plain ATTLOG text. JSON parsing stays on every other route.
  app.use("/iclock", express.text({ type: () => true, limit: "2mb" }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.setGlobalPrefix("api/v1", {
    exclude: ["metrics", { path: "iclock", method: RequestMethod.ALL }, { path: "iclock/{*path}", method: RequestMethod.ALL }],
  });
  app.use(cookieParser());
  const origins = (process.env.FRONTEND_URL ?? process.env.CORS_ORIGIN ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    origin: origins.length ? origins : process.env.NODE_ENV !== "production",
    credentials: true,
  });
  app.use(helmet({ contentSecurityPolicy: process.env.NODE_ENV === "production" }));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new DomainExceptionFilter());

  const swaggerEnabled = process.env.NODE_ENV !== "production" || process.env.SWAGGER_ENABLED === "true";
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle("TW Time Tracker API")
      .setDescription(
        "Successful JSON is { success, requestId, message, data }. Failed JSON is { success, requestId, error }. A 204 response has no body.",
      )
      .setVersion("0.0.1")
      .addCookieAuth("tw_access", { type: "apiKey", in: "cookie" }, "tw_access")
      .build();
    SwaggerModule.setup("docs", app, SwaggerModule.createDocument(app, config));
  }

  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
