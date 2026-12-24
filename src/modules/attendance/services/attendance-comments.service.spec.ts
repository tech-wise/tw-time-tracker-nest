// Purpose: Cover attendance comments: add, list, update, delete, and the 24-hour author window.
// Boundary: An in-memory repository and a stub employees service. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { record, service } from "./attendance-test-support";

describe("AttendanceService.comments", () => {
  it("adds and lists comments on an existing mark", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Approved late arrival",
      authorId: "u1",
      authorRoleSlug: "ADMINISTRATOR",
    });
    assert.equal(created.body, "Approved late arrival");
    assert.equal(created.author.id, "u1");
    const listed = await setup.service.listComments("e1", "2026-12-14");
    assert.equal(listed.length, 1);
    assert.equal(setup.repository.comments[0]?.attendanceRecordId, "rec-e1-2026-12-14");
  });

  it("refuses a comment when the day has no mark", async () => {
    const setup = service();
    await assert.rejects(
      setup.service.addComment({ employeeId: "e1", date: "2026-12-14", body: "Note", authorId: "u1", authorRoleSlug: "CEO" }),
      NotFoundError,
    );
  });

  it("refuses a comment from a role other than administrator or CEO", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    await assert.rejects(
      setup.service.addComment({ employeeId: "e1", date: "2026-12-14", body: "Note", authorId: "u2", authorRoleSlug: "EMPLOYEE" }),
      PermissionDeniedError,
    );
  });

  it("updates and deletes a comment", async () => {
    const setup = service([record("e1", "2026-12-14", "HALF_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Draft",
      authorId: "u1",
      authorRoleSlug: "ADMINISTRATOR",
    });
    const updated = await setup.service.updateComment({
      commentId: created.id,
      employeeId: "e1",
      date: "2026-12-14",
      body: "Final note",
    });
    assert.equal(updated.body, "Final note");
    await setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u1" });
    assert.deepEqual(await setup.service.listComments("e1", "2026-12-14"), []);
  });

  it("refuses a comment update or delete when the URL employee or date does not match", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE"), record("e2", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Draft",
      authorId: "u1",
      authorRoleSlug: "ADMINISTRATOR",
    });

    await assert.rejects(
      setup.service.updateComment({ commentId: created.id, employeeId: "e2", date: "2026-12-14", body: "Hijack" }),
      NotFoundError,
    );
    await assert.rejects(
      setup.service.updateComment({ commentId: created.id, employeeId: "e1", date: "2026-12-13", body: "Hijack" }),
      NotFoundError,
    );
    assert.equal(setup.repository.comments[0]?.body, "Draft");

    const updated = await setup.service.updateComment({
      commentId: created.id,
      employeeId: "e1",
      date: "2026-12-14",
      body: "Final note",
    });
    assert.equal(updated.body, "Final note");

    await assert.rejects(
      setup.service.removeComment({ commentId: created.id, employeeId: "e2", date: "2026-12-14", actorId: "u1" }),
      NotFoundError,
    );
    await assert.rejects(
      setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-13", actorId: "u1" }),
      NotFoundError,
    );
    assert.equal((await setup.service.listComments("e1", "2026-12-14")).length, 1);

    await setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u1" });
    assert.deepEqual(await setup.service.listComments("e1", "2026-12-14"), []);
  });

  it("refuses an author deleting their own comment after 24 hours", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Old note",
      authorId: "u1",
      authorRoleSlug: "CEO",
    });
    setup.repository.comments[0]!.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await assert.rejects(
      setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u1" }),
      PermissionDeniedError,
    );
    assert.equal((await setup.service.listComments("e1", "2026-12-14")).length, 1);
  });

  it("lets another manager delete a comment older than 24 hours", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Old note",
      authorId: "u1",
      authorRoleSlug: "CEO",
    });
    setup.repository.comments[0]!.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u2" });
    assert.deepEqual(await setup.service.listComments("e1", "2026-12-14"), []);
  });
});
