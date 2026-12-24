// Purpose: Store employee avatars on disk keyed by employee UUID (no employees-table column).
// Boundary: Validates mime and size against EMPLOYEES_RULES. Does not touch Prisma.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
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

const AVATAR_EXTS = ["jpg", "png", "webp"] as const;

@Injectable()
export class DiskAvatarStorage {
  constructor(@Inject(employeesConfig.KEY) private readonly config: ConfigType<typeof employeesConfig>) {}

  // Version query changes when the file is replaced, so clients do not keep the previous image.
  async publicPath(employeeId: string): Promise<string | null> {
    const found = await this.findPath(employeeId);
    if (!found) {
      return null;
    }
    const info = await stat(found.path);
    return `/api/v1/employees/${employeeId}/avatar?v=${Math.trunc(info.mtimeMs)}-${info.size}`;
  }

  async exists(employeeId: string): Promise<boolean> {
    return (await this.findPath(employeeId)) !== null;
  }

  async save(employeeId: string, file: AvatarUpload): Promise<void> {
    this.requireAllowed(file);
    await this.ensureDir();
    await this.removeFilesFor(employeeId);
    const ext = EXT_BY_MIME[file.mimeType];
    await writeFile(join(this.config.avatarUploadDir, `${employeeId}.${ext}`), file.buffer);
  }

  async remove(employeeId: string): Promise<void> {
    await this.removeFilesFor(employeeId);
  }

  async read(employeeId: string): Promise<StoredAvatar | null> {
    const found = await this.findPath(employeeId);
    if (!found) {
      return null;
    }
    return { buffer: await readFile(found.path), mimeType: found.mimeType };
  }

  async openReadStream(employeeId: string): Promise<{ stream: ReturnType<typeof createReadStream>; mimeType: string } | null> {
    const found = await this.findPath(employeeId);
    if (!found) {
      return null;
    }
    return { stream: createReadStream(found.path), mimeType: found.mimeType };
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

  private async ensureDir(): Promise<void> {
    await mkdir(this.config.avatarUploadDir, { recursive: true });
  }

  // Probe known extensions instead of scanning the upload directory on every request.
  private async findPath(employeeId: string): Promise<{ path: string; mimeType: string } | null> {
    for (const ext of AVATAR_EXTS) {
      const path = join(this.config.avatarUploadDir, `${employeeId}.${ext}`);
      try {
        await access(path);
        const mimeType = MIME_BY_EXT[ext];
        if (!mimeType) {
          continue;
        }
        return { path, mimeType };
      } catch {
        // try next extension
      }
    }
    return null;
  }

  private async removeFilesFor(employeeId: string): Promise<void> {
    await Promise.all(
      AVATAR_EXTS.map(async (ext) => {
        try {
          await unlink(join(this.config.avatarUploadDir, `${employeeId}.${ext}`));
        } catch {
          // missing file is fine
        }
      }),
    );
  }
}
