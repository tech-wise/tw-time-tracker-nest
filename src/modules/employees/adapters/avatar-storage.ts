// Purpose: Store employee avatars on disk keyed by employee UUID (no employees-table column).
// Boundary: Validates mime and size against EMPLOYEES_RULES. Does not touch Prisma.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { InvalidInputError } from "../../../common/domain-errors";
import { employeesConfig } from "../../../config/employees.config";
import { EMPLOYEES_RULES } from "../../../config/employees.rules";

export type AvatarUpload = {
  buffer: Buffer;
  mimeType: string;
};

export type StoredAvatar = {
  buffer: Buffer;
  mimeType: string;
};

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

@Injectable()
export class DiskAvatarStorage {
  constructor(@Inject(employeesConfig.KEY) private readonly config: ConfigType<typeof employeesConfig>) {}

  publicPath(employeeId: string): string {
    return `/api/v1/employees/${employeeId}/avatar`;
  }

  exists(employeeId: string): boolean {
    return this.findPath(employeeId) !== null;
  }

  async save(employeeId: string, file: AvatarUpload): Promise<void> {
    this.requireAllowed(file);
    this.ensureDir();
    this.removeFilesFor(employeeId);
    const ext = EXT_BY_MIME[file.mimeType];
    writeFileSync(join(this.config.avatarUploadDir, `${employeeId}.${ext}`), file.buffer);
  }

  async remove(employeeId: string): Promise<void> {
    this.removeFilesFor(employeeId);
  }

  async read(employeeId: string): Promise<StoredAvatar | null> {
    const path = this.findPath(employeeId);
    if (!path) {
      return null;
    }
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    const mimeType = MIME_BY_EXT[ext];
    if (!mimeType) {
      return null;
    }
    return { buffer: readFileSync(path), mimeType };
  }

  openReadStream(employeeId: string): { stream: ReturnType<typeof createReadStream>; mimeType: string } | null {
    const path = this.findPath(employeeId);
    if (!path) {
      return null;
    }
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    const mimeType = MIME_BY_EXT[ext];
    if (!mimeType) {
      return null;
    }
    return { stream: createReadStream(path), mimeType };
  }

  private requireAllowed(file: AvatarUpload): void {
    if (!EMPLOYEES_RULES.avatarMimeTypes.includes(file.mimeType as (typeof EMPLOYEES_RULES.avatarMimeTypes)[number])) {
      throw new InvalidInputError([{ field: "avatar", message: "avatar must be a JPEG, PNG, or WebP image" }]);
    }
    if (file.buffer.length === 0) {
      throw new InvalidInputError([{ field: "avatar", message: "avatar file is empty" }]);
    }
    if (file.buffer.length > EMPLOYEES_RULES.avatarMaxBytes) {
      throw new InvalidInputError([{ field: "avatar", message: `avatar must be at most ${EMPLOYEES_RULES.avatarMaxBytes} bytes` }]);
    }
  }

  private ensureDir(): void {
    if (!existsSync(this.config.avatarUploadDir)) {
      mkdirSync(this.config.avatarUploadDir, { recursive: true });
    }
  }

  private findPath(employeeId: string): string | null {
    if (!existsSync(this.config.avatarUploadDir)) {
      return null;
    }
    const prefix = `${employeeId}.`;
    const match = readdirSync(this.config.avatarUploadDir).find((name) => name.startsWith(prefix));
    return match ? join(this.config.avatarUploadDir, match) : null;
  }

  private removeFilesFor(employeeId: string): void {
    if (!existsSync(this.config.avatarUploadDir)) {
      return;
    }
    const prefix = `${employeeId}.`;
    for (const name of readdirSync(this.config.avatarUploadDir)) {
      if (name.startsWith(prefix)) {
        unlinkSync(join(this.config.avatarUploadDir, name));
      }
    }
  }
}
