// Purpose: Persist auth state in PostgreSQL.
// Boundary: Stores refresh and device tokens as SHA-256 hashes. Does not decide lockout policy.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma.service";
import { LEFT_STATUSES } from "../../employees/types";
import { AuthRepository } from "./auth.repository";
import { AttemptWrite, AuthUser, CompletePasswordResetInput, CountFailedInput, CreateRefreshTokenInput, CreateTrustedDeviceInput, LoginOtpRecord, OpenLoginOtpInput, OpenPasswordResetInput, OpenReset, RefreshRecord, ReplacePasswordInput, RotateRefreshInput, SessionView, TrustedDeviceView } from "../types";

const userSelect = {
  id: true,
  email: true,
  passwordHash: true,
  isActive: true,
  mustChangePassword: true,
  failedLoginCount: true,
  cooldownUntil: true,
  blockedAt: true,
  employee: { select: { employmentStatus: true } },
} satisfies Prisma.UserSelect;

type AuthUserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function toAuthUser(row: AuthUserRow | null): AuthUser | null {
  if (!row) {
    return null;
  }
  const { employee, ...user } = row;
  return { ...user, employmentStatus: employee?.employmentStatus ?? null };
}

function employeeHasLeft(status: string | null | undefined): boolean {
  return status !== null && status !== undefined && (LEFT_STATUSES as readonly string[]).includes(status);
}

const profileInclude = {
  employee: true,
  role: { include: { rolePermissions: { include: { permission: true } } } },
} satisfies Prisma.UserInclude;

type ProfileRow = Prisma.UserGetPayload<{ include: typeof profileInclude }>;

function sessionView(user: ProfileRow): SessionView {
  if (!user.employee) {
    throw new Error("User has no employee row");
  }
  const permissions = user.role.rolePermissions
    .map((link) => ({ slug: link.permission.slug, description: link.permission.description }))
    .sort((left, right) => left.slug.localeCompare(right.slug));
  return {
    mustChangePassword: user.mustChangePassword,
    user: {
      id: user.id,
      email: user.email,
      firstName: user.employee.firstName,
      lastName: user.employee.lastName,
      role: { slug: user.role.slug, name: user.role.name },
      permissions,
    },
  };
}

@Injectable()
export class PrismaAuthRepository extends AuthRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findUserByEmail(email: string): Promise<AuthUser | null> {
    return toAuthUser(await this.prisma.user.findUnique({ where: { email }, select: userSelect }));
  }

  async findUserById(id: string): Promise<AuthUser | null> {
    return toAuthUser(await this.prisma.user.findUnique({ where: { id }, select: userSelect }));
  }

  async findProfile(userId: string): Promise<SessionView> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: profileInclude,
    });
    return sessionView(user);
  }

  // AuthGuard used to call sessionIsLive, userCanUseSession, and findProfile separately.
  async findLiveProfile(userId: string, familyId: string, now: Date): Promise<SessionView | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        ...profileInclude,
        refreshTokens: {
          where: { familyId, userId, revokedAt: null, expiresAt: { gt: now } },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!user?.isActive || user.blockedAt || !user.employee || employeeHasLeft(user.employee.employmentStatus)) {
      return null;
    }
    if (user.refreshTokens.length === 0) {
      return null;
    }
    const { refreshTokens: _live, ...profile } = user;
    return sessionView(profile);
  }

  async writeAttempt(input: AttemptWrite): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.loginAttempt.create({
        data: {
          email: input.email,
          userId: input.userId,
          succeeded: input.succeeded,
          reason: input.reason,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
        },
      }),
      this.prisma.securityEvent.create({
        data: {
          occurredAt: input.now,
          eventType: input.eventType,
          userId: input.userId,
          outcome: input.outcome,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
        },
      }),
    ]);
  }

  async setFailedCount(userId: string, count: number): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { failedLoginCount: count } });
  }

  async startCooldown(userId: string, count: number, until: Date): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginCount: count, cooldownUntil: until },
    });
  }

  // Sets blockedAt and revokes every refresh token and trusted device for this user.
  async blockUser(userId: string, count: number, now: Date): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { failedLoginCount: count, blockedAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.trustedDevice.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
  }

  async clearFailures(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginCount: 0, cooldownUntil: null },
    });
  }

  async countFailedSince(input: CountFailedInput): Promise<number> {
    return this.prisma.loginAttempt.count({
      where: {
        succeeded: false,
        createdAt: { gte: input.since },
        ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
        ...(input.userId ? { userId: input.userId } : {}),
      },
    });
  }

  async openLoginOtp(input: OpenLoginOtpInput): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      // A new sign-in code replaces any login code still open for this user.
      await tx.otp.updateMany({
        where: { userId: input.userId, purpose: "login", consumedAt: null },
        data: { consumedAt: input.now },
      });
      const created = await tx.otp.create({
        data: {
          userId: input.userId,
          purpose: "login",
          codeHash: input.codeHash,
          expiresAt: input.expiresAt,
          maxAttempts: input.maxAttempts,
        },
      });
      return created.id;
    });
  }

  async findOpenLoginOtpById(id: string, now: Date): Promise<LoginOtpRecord | null> {
    const otp = await this.prisma.otp.findFirst({
      where: { id, purpose: "login", consumedAt: null, expiresAt: { gt: now } },
    });
    if (!otp) {
      return null;
    }
    return {
      id: otp.id,
      userId: otp.userId,
      codeHash: otp.codeHash,
      attemptCount: otp.attemptCount,
      maxAttempts: otp.maxAttempts,
      expiresAt: otp.expiresAt,
    };
  }

  async registerWrongOtp(otpId: string): Promise<number> {
    const updated = await this.prisma.otp.update({
      where: { id: otpId },
      data: { attemptCount: { increment: 1 } },
    });
    return updated.attemptCount;
  }

  async cancelLoginOtp(otpId: string, now: Date): Promise<void> {
    await this.prisma.otp.update({ where: { id: otpId }, data: { consumedAt: now } });
  }

  async consumeOtp(otpId: string, now: Date): Promise<void> {
    await this.prisma.otp.update({ where: { id: otpId }, data: { consumedAt: now } });
  }

  async findActiveDevice(
    userId: string,
    tokenHash: string,
    now: Date,
    browserDeviceId?: string,
  ): Promise<{ id: string; deviceId: string } | null> {
    return this.prisma.trustedDevice.findFirst({
      where: {
        userId,
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
        ...(browserDeviceId ? { deviceId: browserDeviceId } : {}),
      },
      select: { id: true, deviceId: true },
    });
  }

  async touchDevice(id: string, now: Date, expiresAt: Date): Promise<void> {
    await this.prisma.trustedDevice.update({
      where: { id },
      data: { lastSeenAt: now, expiresAt },
    });
  }

  async createRefreshToken(input: CreateRefreshTokenInput): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        userId: input.userId,
        familyId: input.familyId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent,
      },
    });
  }

  async upsertTrustedDevice(input: CreateTrustedDeviceInput): Promise<void> {
    const active = await this.prisma.trustedDevice.findFirst({
      where: { userId: input.userId, deviceId: input.deviceId, revokedAt: null },
      select: { id: true },
    });
    if (active) {
      await this.prisma.trustedDevice.update({
        where: { id: active.id },
        data: {
          tokenHash: input.tokenHash,
          label: input.label,
          userAgent: input.meta.userAgent,
          ipAddress: input.meta.ipAddress,
          lastSeenAt: input.now,
          expiresAt: input.expiresAt,
        },
      });
      return;
    }
    // Re-trust after revoke: clear the revoked row for this pair, or insert fresh.
    const revoked = await this.prisma.trustedDevice.findFirst({
      where: { userId: input.userId, deviceId: input.deviceId, revokedAt: { not: null } },
      select: { id: true },
      orderBy: { revokedAt: "desc" },
    });
    if (revoked) {
      await this.prisma.trustedDevice.update({
        where: { id: revoked.id },
        data: {
          tokenHash: input.tokenHash,
          label: input.label,
          userAgent: input.meta.userAgent,
          ipAddress: input.meta.ipAddress,
          trustedAt: input.now,
          lastSeenAt: input.now,
          expiresAt: input.expiresAt,
          revokedAt: null,
        },
      });
      return;
    }
    await this.prisma.trustedDevice.create({
      data: {
        userId: input.userId,
        deviceId: input.deviceId,
        tokenHash: input.tokenHash,
        label: input.label,
        userAgent: input.meta.userAgent,
        ipAddress: input.meta.ipAddress,
        trustedAt: input.now,
        lastSeenAt: input.now,
        expiresAt: input.expiresAt,
      },
    });
  }

  async findRefreshByHash(tokenHash: string): Promise<RefreshRecord | null> {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      userId: row.userId,
      familyId: row.familyId,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
    };
  }

  // Inserts the next token in the same family, then marks the presented one replaced.
  async rotateRefresh(input: RotateRefreshInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: input.userId,
          familyId: input.familyId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          ipAddress: input.meta.ipAddress,
          userAgent: input.meta.userAgent,
        },
      });
      await tx.refreshToken.update({
        where: { id: input.currentId },
        data: { revokedAt: input.now, replacedById: created.id },
      });
    });
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  // A session is live while its family holds at least one refresh token that is neither revoked nor expired.
  async sessionIsLive(familyId: string, userId: string, now: Date): Promise<boolean> {
    const live = await this.prisma.refreshToken.count({
      where: { familyId, userId, revokedAt: null, expiresAt: { gt: now } },
    });
    return live > 0;
  }

  async revokeAllSessions(userId: string, now: Date): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
      this.prisma.trustedDevice.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    ]);
  }

  async userCanUseSession(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isActive: true, blockedAt: true, employee: { select: { employmentStatus: true } } },
    });
    return Boolean(user?.isActive) && !user?.blockedAt && Boolean(user?.employee) && !employeeHasLeft(user?.employee?.employmentStatus);
  }

  async userCanReset(userId: string): Promise<boolean> {
    return this.userCanUseSession(userId);
  }

  async openPasswordReset(input: OpenPasswordResetInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordReset.updateMany({
        where: { userId: input.userId, status: "pending" },
        data: { status: "cancelled" },
      });
      await tx.otp.updateMany({
        where: { userId: input.userId, purpose: "password_reset", consumedAt: null },
        data: { consumedAt: input.now },
      });
      const reset = await tx.passwordReset.create({
        data: {
          userId: input.userId,
          status: "pending",
          expiresAt: input.expiresAt,
          requestedIp: input.meta.ipAddress,
          userAgent: input.meta.userAgent,
        },
      });
      await tx.otp.create({
        data: {
          userId: input.userId,
          purpose: "password_reset",
          passwordResetId: reset.id,
          codeHash: input.codeHash,
          expiresAt: input.expiresAt,
          maxAttempts: input.maxAttempts,
        },
      });
    });
  }

  async findPasswordResetOtp(email: string, now: Date): Promise<OpenReset | null> {
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) {
      return null;
    }
    const otp = await this.prisma.otp.findFirst({
      where: {
        userId: user.id,
        purpose: "password_reset",
        consumedAt: null,
        expiresAt: { gt: now },
        passwordReset: { status: "pending", expiresAt: { gt: now } },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!otp || !otp.passwordResetId) {
      return null;
    }
    return {
      userId: user.id,
      otpId: otp.id,
      resetId: otp.passwordResetId,
      codeHash: otp.codeHash,
      attemptCount: otp.attemptCount,
      maxAttempts: otp.maxAttempts,
      expiresAt: otp.expiresAt,
    };
  }

  async cancelPasswordReset(resetId: string, otpId: string, now: Date): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.passwordReset.update({ where: { id: resetId }, data: { status: "cancelled" } }),
      this.prisma.otp.update({ where: { id: otpId }, data: { consumedAt: now } }),
    ]);
  }

  async completePasswordReset(input: CompletePasswordResetInput): Promise<void> {
    // A reset clears the failure counter and the change-password flag. It does not reactivate or unblock the account.
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: input.userId },
        data: {
          passwordHash: input.passwordHash,
          failedLoginCount: 0,
          cooldownUntil: null,
          mustChangePassword: false,
        },
      }),
      this.prisma.passwordReset.update({
        where: { id: input.resetId },
        data: { status: "completed", completedAt: input.now },
      }),
      this.prisma.otp.update({ where: { id: input.otpId }, data: { consumedAt: input.now } }),
      this.prisma.refreshToken.updateMany({
        where: { userId: input.userId, revokedAt: null },
        data: { revokedAt: input.now },
      }),
      this.prisma.trustedDevice.updateMany({
        where: { userId: input.userId, revokedAt: null },
        data: { revokedAt: input.now },
      }),
    ]);
  }

  async replacePassword(input: ReplacePasswordInput): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: input.userId },
        data: {
          passwordHash: input.passwordHash,
          mustChangePassword: false,
          failedLoginCount: 0,
          cooldownUntil: null,
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: input.userId, revokedAt: null },
        data: { revokedAt: input.now },
      }),
      this.prisma.trustedDevice.updateMany({
        where: { userId: input.userId, revokedAt: null },
        data: { revokedAt: input.now },
      }),
    ]);
  }

  async listDevices(userId: string): Promise<TrustedDeviceView[]> {
    const rows = await this.prisma.trustedDevice.findMany({
      where: { userId, revokedAt: null },
      orderBy: { lastSeenAt: "desc" },
    });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      userAgent: row.userAgent,
      ipAddress: row.ipAddress,
      trustedAt: row.trustedAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  async revokeDevice(userId: string, deviceId: string, now: Date): Promise<boolean> {
    const result = await this.prisma.trustedDevice.updateMany({
      where: { id: deviceId, userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return result.count === 1;
  }
}
