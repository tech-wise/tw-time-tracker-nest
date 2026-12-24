// Purpose: Define the avatar storage contract and its local disk implementation.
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

export abstract class AvatarStorage {
  abstract exists(employeeId: string): Promise<boolean>;
  abstract save(employeeId: string, file: AvatarUpload): Promise<void>;
  abstract remove(employeeId: string): Promise<void>;
  abstract read(employeeId: string): Promise<StoredAvatar | null>;
  // Version query changes when the avatar is replaced, so clients do not keep the previous image.
  abstract publicPath(employeeId: string): Promise<string | null>;

  async existingIds(employeeIds: string[]): Promise<Set<string>> {
    const matches = await Promise.all(employeeIds.map(async (id) => ({ id, exists: await this.exists(id) })));
    return new Set(matches.filter((match) => match.exists).map((match) => match.id));
  }

  async publicPaths(employeeIds: string[]): Promise<Map<string, string>> {
    const entries = await Promise.all(employeeIds.map(async (id) => [id, await this.publicPath(id)] as const));
    return new Map(entries.filter((entry): entry is readonly [string, string] => entry[1] !== null));
  }

  protected requireAllowed(file: AvatarUpload): void {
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

}

@Injectable()
export class DiskAvatarStorage extends AvatarStorage {
  constructor(@Inject(employeesConfig.KEY) private readonly config: ConfigType<typeof employeesConfig>) {
    super();
  }

  async exists(employeeId: string): Promise<boolean> {
    return (await this.findPath(employeeId)) !== null;
  }

  async publicPath(employeeId: string): Promise<string | null> {
    const found = await this.findPath(employeeId);
    if (!found) {
      return null;
    }
    const info = await stat(found.path);
    return `/api/v1/employees/${employeeId}/avatar?v=${Math.trunc(info.mtimeMs)}-${info.size}`;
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
