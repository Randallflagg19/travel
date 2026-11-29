import { BadRequestException } from '@nestjs/common';
import type { Sql } from 'postgres';
import { journalCountryKey, journalCountryValues } from './country-catalog';

export async function listJournalCities(
  sql: Sql,
  userId: string,
  country: string,
) {
  const values = sql.array(
    await journalCountryValues(sql, country, { authorId: userId }),
  );
  const rows = await sql<{ city: string }[]>`
    SELECT btrim(p.city) AS city FROM posts p
    WHERE p.user_id = ${userId}::uuid AND NULLIF(btrim(p.city), '') IS NOT NULL
      AND p.country = ANY(${values}::text[])

    UNION

    SELECT city.city FROM journal_cities city
    WHERE city.user_id = ${userId}::uuid AND city.country_key = ${journalCountryKey(country)}
    ORDER BY 1
  `;
  return rows.map(({ city }) => city);
}

export async function assertJournalPublicationLocation(
  sql: Sql,
  userId: string,
  country: string | null,
  city?: string | null,
) {
  if (!country) {
    if (city)
      throw new BadRequestException('Укажите страну для выбранного города');
    return;
  }
  if (city) {
    const cities = await listJournalCities(sql, userId, country);
    if (!cities.includes(city))
      throw new BadRequestException(
        'Город не найден в этой стране. Выберите место заново.',
      );
    return;
  }
  const values = sql.array(
    await journalCountryValues(sql, country, {
      authorId: userId,
      albums: true,
    }),
  );
  const [existing] = await sql`
    SELECT 1 FROM journal_countries WHERE user_id = ${userId}::uuid
      AND country_key = ${journalCountryKey(country)}
    UNION ALL
    SELECT 1 FROM albums WHERE user_id = ${userId}::uuid
      AND country = ANY(${values}::text[])
    UNION ALL
    SELECT 1 FROM posts WHERE user_id = ${userId}::uuid
      AND country = ANY(${values}::text[])
    LIMIT 1
  `;
  if (!existing)
    throw new BadRequestException(
      'Страна не найдена в вашем журнале. Выберите место заново.',
    );
}
