// Purpose: Bind auth services to their adapters and install the auth guards.
// Boundary: Guard order is authentication, then permissions. JWT settings come from auth config.
import { Logger, Module } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { authConfig } from "../../config/auth.config";
import { InProcessMailer } from "../../mail/in-process-mailer";
import { PublicLinks } from "../../mail/transactional-email";
import { SmtpMailSender } from "../../mail/smtp-mail.sender";
import { LoginService } from "./services/login.service";
import { OtpService } from "./services/otp.service";
import { PasswordService } from "./services/password.service";
import { SessionIssuer } from "./services/session-issuer";
import { SessionService } from "./services/session.service";
import { AuthRepository } from "./repositories/auth.repository";
import { LockoutPolicy } from "./types";
import { AuthCrypto, Clock, Mailer, OtpBypass, PasswordHasher, SecurityLog } from "./adapters/ports";
import { DevelopmentOtpBypass } from "./adapters/development-otp-bypass";
import { Argon2PasswordHasher } from "./adapters/argon2-password.hasher";
import { NodeAuthCrypto } from "./adapters/node-auth.crypto";
import { PrismaAuthRepository } from "./repositories/prisma-auth.repository";
import { JsonSecurityLog } from "./adapters/security.log";
import { SystemClock } from "./adapters/system-clock";
import {
  LogoutController,
  OneTimePasswordsController,
  PasswordResetsController,
  SessionController,
  SessionRefreshController,
  SessionsController,
  TrustedDevicesController,
} from "./controllers/auth.controllers";
import { CookieSettings } from "./controllers/http";
import { AuthGuard, PermissionGuard } from "./guards/auth.guard";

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
      useFactory: (config: ConfigType<typeof authConfig>) =>
        new SmtpMailSender(config.smtpFrom, config.smtpHost, config.smtpPort, config.smtpUser, config.smtpAppPassword),
    },
    { provide: Mailer, useClass: InProcessMailer },
    {
      provide: OtpBypass,
      inject: [authConfig.KEY],
      useFactory: (config: ConfigType<typeof authConfig>) => {
        if (config.otpBypassCode !== null) {
          new Logger("Auth").warn("Development login code bypass is ON (NODE_ENV=development). Do not run this setting in production.");
        }
        return new DevelopmentOtpBypass(config.otpBypassCode);
      },
    },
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
  exports: [PasswordHasher, Mailer, PublicLinks, PasswordService, CookieSettings],
})
export class AuthModule {}
