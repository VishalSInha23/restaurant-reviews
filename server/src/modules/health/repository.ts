import { sql } from 'drizzle-orm';
import type { Db } from '../../db/client';

// Trivial round trip used to probe database reachability.
export async function pingDb(db: Db): Promise<void> {
  await db.execute(sql`select 1`);
}
