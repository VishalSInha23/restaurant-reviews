import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config';
import { createDb, type Db } from '../db/client';
import { findUserIdByEmail, grantRole, revokeRole } from '../modules/auth/repository';

const USAGE = 'Usage: user-role <grant|revoke> <email> <ROLE>';

// Grants or revokes a role and returns the line to print. Throws with a printable message on
// bad input. No session handling is needed: permissions are loaded on every request
// (`loadUserAccess` in session validation), so the change applies on the user's next request.
export async function changeUserRole(db: Db, args: string[]): Promise<string> {
  const [command, rawEmail, rawRoleName] = args;
  if ((command !== 'grant' && command !== 'revoke') || !rawEmail || !rawRoleName) {
    throw new Error(USAGE);
  }
  // Emails are stored trimmed and lowercased; role names are uppercase.
  const email = rawEmail.trim().toLowerCase();
  const roleName = rawRoleName.trim().toUpperCase();
  const userId = await findUserIdByEmail(db, email);
  if (userId === null) {
    throw new Error(`Unknown email: ${email}`);
  }
  if (command === 'grant') {
    const added = await grantRole(db, userId, roleName);
    return added ? `Granted ${roleName} to ${email}` : `${email} already has ${roleName}`;
  }
  const removed = await revokeRole(db, userId, roleName);
  return removed ? `Revoked ${roleName} from ${email}` : `${email} does not have ${roleName}`;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const { db, pool } = createDb(config.databaseUrl);
  try {
    process.stdout.write(`${await changeUserRole(db, process.argv.slice(2))}\n`);
  } finally {
    await pool.end();
  }
}

// Only run when executed as a script, so tests can import `changeUserRole`.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
