import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Use a throwaway data folder for this test run.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cfa-test-"));

const { hashPassword, verifyPassword, createUser } = await import("../server/auth.ts");
const { usersStore } = await import("../server/store.ts");

test("passwords are hashed with a salt and verified", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  assert.notEqual(a.hash, b.hash); // different salts
  assert.ok(await verifyPassword("correct horse", { passwordHash: a.hash, salt: a.salt }));
  assert.ok(!(await verifyPassword("wrong", { passwordHash: a.hash, salt: a.salt })));
});

test("users are stored without plain-text passwords and emails are unique", async () => {
  await createUser({ name: "Asha", email: "Asha@Example.com", password: "secret-pass-1" });
  const users = await usersStore.all();
  assert.equal(users.length, 1);
  assert.equal(users[0].email, "asha@example.com");
  assert.ok(!JSON.stringify(users).includes("secret-pass-1"));
  await assert.rejects(createUser({ name: "Other", email: "asha@example.com", password: "another-pass" }), /already exists/);
});
