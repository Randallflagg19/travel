import type { Sql } from 'postgres';

export async function migratePostFoodPrice(sql: Sql) {
  await sql`
    ALTER TABLE posts
    ADD COLUMN food_price_rub integer CHECK (food_price_rub >= 0)
  `;
}
