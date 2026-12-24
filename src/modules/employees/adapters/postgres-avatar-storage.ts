import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { AvatarStorage, type AvatarUpload, type StoredAvatar } from "./avatar-storage";

@Injectable()
export class PostgresAvatarStorage extends AvatarStorage {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async exists(employeeId: string): Promise<boolean> {
    return (await this.prisma.employeeAvatar.findUnique({
      where: { employeeId },
      select: { employeeId: true },
    })) !== null;
  }

  async existingIds(employeeIds: string[]): Promise<Set<string>> {
    if (employeeIds.length === 0) {
      return new Set();
    }
    const avatars = await this.prisma.employeeAvatar.findMany({
      where: { employeeId: { in: employeeIds } },
      select: { employeeId: true },
    });
    return new Set(avatars.map((avatar) => avatar.employeeId));
  }

  async publicPath(employeeId: string): Promise<string | null> {
    const avatar = await this.prisma.employeeAvatar.findUnique({
      where: { employeeId },
      select: { updatedAt: true },
    });
    return avatar ? `/api/v1/employees/${employeeId}/avatar?v=${avatar.updatedAt.getTime()}` : null;
  }

  async publicPaths(employeeIds: string[]): Promise<Map<string, string>> {
    if (employeeIds.length === 0) {
      return new Map();
    }
    const avatars = await this.prisma.employeeAvatar.findMany({
      where: { employeeId: { in: employeeIds } },
      select: { employeeId: true, updatedAt: true },
    });
    return new Map(avatars.map((avatar) => [avatar.employeeId, `/api/v1/employees/${avatar.employeeId}/avatar?v=${avatar.updatedAt.getTime()}`]));
  }

  async save(employeeId: string, file: AvatarUpload): Promise<void> {
    this.requireAllowed(file);
    const content = { data: new Uint8Array(file.buffer), mimeType: file.mimeType };
    await this.prisma.employeeAvatar.upsert({
      where: { employeeId },
      create: { employeeId, ...content },
      update: content,
    });
  }

  async remove(employeeId: string): Promise<void> {
    await this.prisma.employeeAvatar.deleteMany({ where: { employeeId } });
  }

  async read(employeeId: string): Promise<StoredAvatar | null> {
    const avatar = await this.prisma.employeeAvatar.findUnique({ where: { employeeId } });
    return avatar ? { buffer: Buffer.from(avatar.data), mimeType: avatar.mimeType } : null;
  }
}
