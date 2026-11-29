import type { Sql } from 'postgres';

export async function lockJournalWrites(sql: Sql, userId: string) {
  // Take this before row locks so publication and bulk deletion cannot interleave.
  await sql`SELECT pg_advisory_xact_lock(hashtextextended('travel-journal:' || ${userId}::text, 0))`;
}
