// Purpose: Cover disk avatar save, replace, mime/size rejection, and remove.
// Boundary: Uses a temp directory. No Nest HTTP and no database.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { InvalidInputError } from "../../../common/domain-errors";
import { DiskAvatarStorage } from "./avatar-storage";

describe("DiskAvatarStorage", () => {
  let dir: string;
  let storage: DiskAvatarStorage;

  before(() => {
    dir = mkdtempSync(join(tmpdir(), "tw-avatars-"));
    storage = new DiskAvatarStorage({ avatarUploadDir: dir } as never);
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("saves a jpeg and reports exists and public path", async () => {
    await storage.save("e1", { buffer: Buffer.from([0xff, 0xd8, 0xff]), mimeType: "image/jpeg" });
    assert.equal(await storage.exists("e1"), true);
    assert.match((await storage.publicPath("e1")) ?? "", /^\/api\/v1\/employees\/e1\/avatar\?v=\d+-\d+$/);
    const read = await storage.read("e1");
    assert.equal(read?.mimeType, "image/jpeg");
    assert.deepEqual(read?.buffer, Buffer.from([0xff, 0xd8, 0xff]));
  });

  it("replaces a previous file when saving again", async () => {
    await storage.save("e2", { buffer: Buffer.from("png-bytes"), mimeType: "image/png" });
    const firstPath = await storage.publicPath("e2");
    await storage.save("e2", { buffer: Buffer.from("webp-bytes"), mimeType: "image/webp" });
    const read = await storage.read("e2");
    assert.equal(read?.mimeType, "image/webp");
    assert.deepEqual(read?.buffer, Buffer.from("webp-bytes"));
    assert.notEqual(await storage.publicPath("e2"), firstPath);
  });

  it("rejects an unsupported mime type and an oversize file", async () => {
    await assert.rejects(storage.save("e3", { buffer: Buffer.from("x"), mimeType: "image/gif" }), InvalidInputError);
    const huge = Buffer.alloc(2 * 1024 * 1024 + 1, 1);
    await assert.rejects(storage.save("e3", { buffer: huge, mimeType: "image/jpeg" }), InvalidInputError);
    assert.equal(await storage.exists("e3"), false);
  });

  it("removes the file", async () => {
    await storage.save("e4", { buffer: Buffer.from("x"), mimeType: "image/png" });
    await storage.remove("e4");
    assert.equal(await storage.exists("e4"), false);
    assert.equal(await storage.read("e4"), null);
    assert.equal(await storage.publicPath("e4"), null);
  });
});
