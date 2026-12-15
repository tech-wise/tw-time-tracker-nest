// Purpose: Bind auth services to their adapters and install the auth guards.
// Boundary: Guard order is authentication, then permissions. JWT settings come from auth config.
import { Module } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { authConfig } from "../../config/auth.config";
import { InProcessMailer } from "../../mail/in-process-mailer";
import { PublicLinks } from "../../mail/transactional-email";
import { SmtpMailSender } from "../../mail/smtp-mail.sender";
import { LoginService } from "./application/login.service";
import { OtpService } from "./application/otp.service";
import { PasswordService } from "./application/password.service";
import { SessionIssuer } from "./application/session-issuer";
import { SessionService } from "./application/session.service";
import { AuthRepository } from "./domain/auth.repository";
import { LockoutPolicy } from "./domain/auth.types";
import { AuthCrypto, Clock, Mailer, PasswordHasher, SecurityLog } from "./domain/ports";
import { Argon2PasswordHasher } from "./infrastructure/argon2-password.hasher";
import { NodeAuthCrypto } from "./infrastructure/node-auth.crypto";
import { PrismaAuthRepository } from "./infrastructure/prisma-auth.repository";
import { JsonSecurityLog } from "./infrastructure/security.log";
import { SystemClock } from "./infrastructure/system-clock";
import {
  CurrentPasswordController,
  LogoutController,
  OneTimePasswordsController,
  PasswordResetsController,
  SessionController,
  SessionRefreshController,
  SessionsController,
  TrustedDevicesController,
} from "./presentation/auth.controllers";
import { AuthGuard, CookieSettings, PermissionGuard } from "./presentation/http";

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [authConfig.KEY],
      useFactory: (config: ConfigType<typeof authConfig>) => ({
        secret: config.jwtAccessSecret,
        signOptions: { expiresIn: config.accessTokenTtlSeconds },
      }),
    }),
  ],
  controllers: [
      SessionsController,
    OneTimePasswordsController,
    SessionController,
    SessionRefreshController,
    LogoutController,
    PasswordResetsController,
    CurrentPasswordController,
    TrustedDevicesController,
  ],
  providers: [
    LoginService,
    OtpService,
    PasswordService,
    SessionIssuer,
    SessionService,
    { provide: AuthRepository, useClass: PrismaAuthRepository },
    { provide: PasswordHasher, useClass: Argon2PasswordHasher },
    { provide: Clock, useClass: SystemClock },
    { provide: SecurityLog, useClass: JsonSecurityLog },
    {
      provide: SmtpMailSender,
      inject: [authConfig.KEY],
      useFactory: (config: ConfigType<typeof authConfig>) => new SmtpMailSender(config.smtpFrom, config.smtpHost, config.smtpPort),
    },
    { provide: Mailer, useClass: InProcessMailer },
    {
      provide: PublicLinks,
      inject: [authConfig.KEY],
      useFactory: (config: ConfigType<typeof authConfig>) => new PublicLinks(config.appPublicUrl),
    },
    {
      provide: AuthCrypto,
      useFactory: (jwt: JwtService, config: ConfigType<typeof authConfig>) => new NodeAuthCrypto(jwt, config.otpHmacSecret),
      inject: [JwtService, authConfig.KEY],
    },
    {
      provide: LockoutPolicy,
      useFactory: (config: ConfigType<typeof authConfig>) =>
        new LockoutPolicy(
          config.cooldownAfterFailures,
          config.blockAfterFailures,
          config.cooldownSeconds,
          config.otpTtlMs,
          config.otpMaxAttempts,
          config.refreshTtlMs,
          config.deviceTtlMs,
        ),
      inject: [authConfig.KEY],
    },
    {
      provide: CookieSettings,
      useFactory: (config: ConfigType<typeof authConfig>) => new CookieSettings(config.cookieSecure),
      inject: [authConfig.KEY],
    },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AuthModule {}
