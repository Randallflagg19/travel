import type { Sql } from 'postgres';
import { legacyCountryCodes } from '../places/country-catalog';

export async function migrateJournalCountries(sql: Sql) {
  await sql`
    CREATE TABLE journal_countries (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
      PRIMARY KEY (user_id, country_code)
    )
  `;
}

export async function migrateJournalCountryNames(sql: Sql) {
  await sql`ALTER TABLE journal_countries RENAME COLUMN country_code TO country_key`;
  await sql`
    ALTER TABLE journal_countries
      DROP CONSTRAINT journal_countries_country_code_check,
      ADD COLUMN label text CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
      ADD CHECK (country_key ~ '^[A-Z]{2}$' OR (country_key ~ '^country-[0-9a-f]{16}$' AND label IS NOT NULL))
  `;
}

export async function migrateJournalCities(sql: Sql) {
  await sql`
    CREATE TABLE journal_cities (
      user_id uuid NOT NULL,
      country_key text NOT NULL,
      city_key text NOT NULL,
      city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 1 AND 200),
      PRIMARY KEY (user_id, country_key, city_key),
      FOREIGN KEY (user_id, country_key)
        REFERENCES journal_countries (user_id, country_key) ON DELETE CASCADE
    )
  `;
}

export async function migrateJournalCountryKeys(sql: Sql) {
  const legacy = sql.array([...legacyCountryCodes.keys()]);
  const canonical = sql.array([...legacyCountryCodes.values()]);

  await sql`
    WITH codes AS (
      SELECT * FROM unnest(${legacy}::text[], ${canonical}::text[]) AS x(old_key, new_key)
    )
    INSERT INTO journal_countries (user_id, country_key, label)
    SELECT DISTINCT ON (c.user_id, codes.new_key) c.user_id, codes.new_key, c.label
    FROM journal_countries c JOIN codes ON c.country_key = codes.old_key
    ORDER BY c.user_id, codes.new_key, c.label IS NULL, c.country_key
    ON CONFLICT (user_id, country_key) DO NOTHING
  `;
  await sql`
    WITH codes AS (
      SELECT * FROM unnest(${legacy}::text[], ${canonical}::text[]) AS x(old_key, new_key)
    )
    INSERT INTO journal_cities (user_id, country_key, city_key, city)
    SELECT DISTINCT ON (c.user_id, codes.new_key, c.city_key) c.user_id, codes.new_key, c.city_key, c.city
    FROM journal_cities c JOIN codes ON c.country_key = codes.old_key
    ORDER BY c.user_id, codes.new_key, c.city_key, c.country_key
    ON CONFLICT (user_id, country_key, city_key) DO NOTHING
  `;
  await sql`DELETE FROM journal_countries WHERE country_key = ANY(${legacy}::text[])`;
}
