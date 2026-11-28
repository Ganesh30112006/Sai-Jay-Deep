// Account administration from the server's command line (needs access to DATA_DIR, so it is trusted).
//   npm run admin -- list
//   npm run admin -- promote <email>     make an existing account an admin
//   npm run admin -- demote <email>      make an admin a normal user (never the last active admin)
//   npm run admin -- enable <email>
//   npm run admin -- disable <email>     also signs the account out everywhere
import { config } from "../server/config.ts";
import { usersStore, accessRoleOf, activeAdmins, type StoredUser } from "../server/store.ts";
import { revokeSessions } from "../server/auth.ts";
import { audit } from "../server/audit.ts";

const [cmd, rawEmail] = process.argv.slice(2);
const email = (rawEmail || "").trim().toLowerCase();

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

async function change(fn: (u: StoredUser) => StoredUser) {
  if (!email) fail(`Usage: npm run admin -- ${cmd} <email>`);
  let target: StoredUser | undefined;
  await usersStore.update((users) => {
    const found = users.find((u) => u.email === email);
    if (!found) fail(`No account with email ${email} in ${config.dataDir}`);
    target = fn(found);
    const next = users.map((u) => (u.id === found.id ? target! : u));
    if (activeAdmins(next).length === 0) fail("Refused: there must always be at least one active administrator.");
    return next;
  });
  return target!;
}

switch (cmd) {
  case "list": {
    const users = await usersStore.all();
    if (!users.length) console.log(`No accounts in ${config.dataDir}`);
    for (const u of users) console.log(`${accessRoleOf(u).padEnd(6)} ${u.disabled ? "disabled" : "active  "} ${u.email}  (${u.name})`);
    break;
  }
  case "promote": {
    const u = await change((u) => ({ ...u, accessRole: "admin" }));
    await audit("admin.role_changed", { target: u, detail: "-> admin (command line)" });
    console.log(`${u.email} is now an admin.`);
    break;
  }
  case "demote": {
    const u = await change((u) => ({ ...u, accessRole: "user" }));
    await audit("admin.role_changed", { target: u, detail: "-> user (command line)" });
    console.log(`${u.email} is now a normal user.`);
    break;
  }
  case "enable": {
    const u = await change((u) => ({ ...u, disabled: false }));
    await audit("admin.user_enabled", { target: u, detail: "command line" });
    console.log(`${u.email} can log in again.`);
    break;
  }
  case "disable": {
    const u = await change((u) => ({ ...u, disabled: true }));
    const n = await revokeSessions(u.id);
    await audit("admin.user_disabled", { target: u, detail: `command line; ${n} session(s) signed out` });
    console.log(`${u.email} is disabled (${n} session(s) signed out).`);
    break;
  }
  default:
    fail("Usage: npm run admin -- list | promote <email> | demote <email> | enable <email> | disable <email>");
}
