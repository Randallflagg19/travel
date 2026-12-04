import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Sql } from 'postgres';
import { DbService } from '../db/db.service';
import {
  countryAliases,
  countryByName,
  journalCountryKey,
  journalCountryValues,
} from './country-catalog';
import { lockJournalWrites } from './journal-write-lock';
import { listJournalCities } from './journal-cities';

type Album = { id: string; country: string; title: string; slug: string };
type ListedAlbum = Album & { postCount: number };

type PlaceRow = {
  country: string | null;
  city: string | null;
  count: number;
  photos: number;
  videos: number;
  stories: number;
  label?: string | null;
};

type PostTypeStats = {
  posts: number;
  photos: number;
  videos: number;
  stories: number;
};

type CityPlace = { city: string; count: number; stats: PostTypeStats };

type CountryPlace = {
  country: string;
  aliases?: string[];
  label?: string;
  cities: CityPlace[];
  count: number;
  stats: PostTypeStats;
};

export type PlacesResponse = {
  countries: CountryPlace[];
  totals?: PostTypeStats;
};

function addPlaceStats(stats: PostTypeStats, row: PlaceRow) {
  stats.posts += row.count;
  stats.photos += row.photos;
  stats.videos += row.videos;
  stats.stories += row.stories;
}

@Injectable()
export class PlacesService {
  constructor(private readonly db: DbService) {}

  async addCountry(userId: string, value: string) {
    const name = value.trim();
    if (!name || name.length > 200 || /\p{Cc}/u.test(name)) {
      throw new BadRequestException(
        'Введите название страны длиной до 200 символов',
      );
    }
    const db = this.db.client;
    if (!db)
      throw new ServiceUnavailableException('Database is not configured');
    const definition = countryByName(name);
    const key = journalCountryKey(name);
    const saved = await db.begin(async (transaction) => {
      const sql = transaction as unknown as Sql;
      await lockJournalWrites(sql, userId);
      const values = await journalCountryValues(sql, name, {
        authorId: userId,
        albums: true,
      });
      const [added] = await sql<{ label: string }[]>`
      WITH previous AS (
        SELECT btrim(country) AS country FROM posts
        WHERE user_id = ${userId}::uuid AND country = ANY(${sql.array(values)}::text[])
        UNION
        SELECT country FROM albums
        WHERE user_id = ${userId}::uuid AND country = ANY(${sql.array(values)}::text[])
        ORDER BY country LIMIT 1
      )
      INSERT INTO journal_countries (user_id, country_key, label)
      VALUES (${userId}::uuid, ${key}, COALESCE(
        (SELECT COALESCE(${definition?.country ?? null}, country) FROM previous), ${name}
      ))
      ON CONFLICT (user_id, country_key) DO NOTHING
      RETURNING label
    `;
      return (
        added ??
        (
          await sql<{ label: string | null }[]>`
      SELECT label FROM journal_countries WHERE user_id = ${userId}::uuid AND country_key = ${key}
    `
        )[0]
      );
    });
    const label = saved?.label ?? definition?.country ?? name;
    return { country: definition?.country ?? label, label };
  }

  async addCity(userId: string, country: string, value: string) {
    const name = value.trim();
    if (!name || name.length > 200 || /\p{Cc}/u.test(name)) {
      throw new BadRequestException(
        'Введите название города длиной до 200 символов',
      );
    }
    const db = this.db.client;
    if (!db)
      throw new ServiceUnavailableException('Database is not configured');

    const definition = countryByName(country);
    const countryKey = journalCountryKey(country);
    const cityKey = name.normalize('NFC').toLowerCase();
    return db.begin(async (transaction) => {
      const sql = transaction as unknown as Sql;
      await lockJournalWrites(sql, userId);

      const [saved] = await sql<{ label: string | null }[]>`
        SELECT label FROM journal_countries
        WHERE user_id = ${userId}::uuid AND country_key = ${countryKey}
      `;
      const journalCountry = definition?.country ?? saved?.label ?? country;
      if (!saved) {
        const values = sql.array(
          await journalCountryValues(sql, country, {
            authorId: userId,
            albums: true,
          }),
        );
        const [legacy] = await sql`
          SELECT 1 FROM posts WHERE user_id = ${userId}::uuid
            AND country = ANY(${values}::text[])
          UNION ALL
          SELECT 1 FROM albums WHERE user_id = ${userId}::uuid
            AND country = ANY(${values}::text[])
          LIMIT 1
        `;
        if (!legacy)
          throw new NotFoundException('Страна не найдена в вашем журнале');
        await sql`
          INSERT INTO journal_countries (user_id, country_key, label)
          VALUES (${userId}::uuid, ${countryKey}, ${definition ? null : country})
        `;
      }

      const [existing] = await sql<{ city: string }[]>`
        SELECT city FROM journal_cities
        WHERE user_id = ${userId}::uuid AND country_key = ${countryKey} AND city_key = ${cityKey}
      `;
      if (existing) return { country: journalCountry, city: existing.city };
      const cities = await listJournalCities(sql, userId, journalCountry);
      const city =
        cities.find(
          (label) => label.normalize('NFC').toLowerCase() === cityKey,
        ) ?? name;
      await sql`
        INSERT INTO journal_cities (user_id, country_key, city_key, city)
        VALUES (${userId}::uuid, ${countryKey}, ${cityKey}, ${city})
      `;
      return { country: journalCountry, city };
    });
  }

  async createAlbum(userId: string, country: string, title: string) {
    const db = this.db.client;
    if (!db) {
      throw new ServiceUnavailableException('Database is not configured');
    }

    const definition = countryByName(country);
    const [album] = await db.begin(async (transaction) => {
      const sql = transaction as unknown as Sql;
      await lockJournalWrites(sql, userId);
      const values = sql.array(
        await journalCountryValues(sql, country, {
          authorId: userId,
          albums: true,
        }),
      );
      const countryKey = journalCountryKey(country);
      return sql<Album[]>`
      WITH saved AS (
        SELECT label FROM journal_countries
        WHERE user_id = ${userId}::uuid AND country_key = ${countryKey}
      )
      INSERT INTO albums (user_id, country, title)
      SELECT ${userId}::uuid, COALESCE(${definition?.country ?? null}, (SELECT label FROM saved), ${country}), ${title}
      WHERE EXISTS (
        SELECT 1 FROM posts p
        WHERE p.user_id = ${userId}::uuid
          AND p.country = ANY(${values}::text[])
      ) OR EXISTS (
        SELECT 1 FROM albums a
        WHERE a.user_id = ${userId}::uuid
          AND a.country = ANY(${values}::text[])
      ) OR EXISTS (
        SELECT 1 FROM saved
      )
      RETURNING id, country, title, slug
    `;
    });

    if (!album) {
      throw new NotFoundException('Страна не найдена в вашем журнале');
    }
    return album;
  }

  async listAlbums(authorId: string, country: string) {
    const sql = this.db.client;
    if (!sql) {
      throw new ServiceUnavailableException('Database is not configured');
    }

    const values = sql.array(
      await journalCountryValues(sql, country, { authorId, albums: true }),
    );
    const albums = await sql<ListedAlbum[]>`
      SELECT a.id, a.country, a.title, a.slug, (
        SELECT COUNT(*)::int FROM posts p WHERE p.album_id = a.id
      ) AS "postCount"
      FROM albums a
      WHERE a.user_id = ${authorId}::uuid
        AND a.country = ANY(${values}::text[])
      ORDER BY a.title, a.id
    `;
    const label = countryByName(country)?.country;
    return label
      ? albums.map((album) => ({ ...album, country: label }))
      : albums;
  }

  async listPlaces(authorId?: string): Promise<PlacesResponse> {
    if (!this.db.client) return { countries: [] };

    const rows = await this.db.client<PlaceRow[]>`
      SELECT
        NULLIF(TRIM(p.country), '') AS country,
        NULLIF(TRIM(p.city), '') AS city,
        COUNT(*)::int AS count,
        SUM(CASE WHEN m.count > 0 THEN m.photos ELSE CASE WHEN p.media_type = 'PHOTO' THEN 1 ELSE 0 END END)::int AS photos,
        SUM(CASE WHEN m.count > 0 THEN m.videos ELSE CASE WHEN p.media_type = 'VIDEO' THEN 1 ELSE 0 END END)::int AS videos,
        COUNT(*) FILTER (WHERE p.media_type = 'STORY')::int AS stories,
        NULL::text AS label
      FROM posts p
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS count, COUNT(*) FILTER (WHERE media_type = 'PHOTO') AS photos,
          COUNT(*) FILTER (WHERE media_type = 'VIDEO') AS videos
        FROM post_media WHERE post_id = p.id
      ) m ON true
      WHERE (${authorId ?? null}::uuid IS NULL OR p.user_id = ${authorId ?? null}::uuid)
      GROUP BY 1, 2

      UNION ALL

      SELECT DISTINCT a.country, NULL::text, 0, 0, 0, 0, NULL::text
      FROM albums a
      WHERE (${authorId ?? null}::uuid IS NULL OR a.user_id = ${authorId ?? null}::uuid)

      UNION ALL

      SELECT DISTINCT COALESCE(c.label, c.country_key), NULL::text, 0, 0, 0, 0, c.label
      FROM journal_countries c
      WHERE (${authorId ?? null}::uuid IS NULL OR c.user_id = ${authorId ?? null}::uuid)

      UNION ALL

      SELECT DISTINCT COALESCE(c.label, c.country_key), city.city, 0, 0, 0, 0, NULL::text
      FROM journal_cities city JOIN journal_countries c USING (user_id, country_key)
      WHERE (${authorId ?? null}::uuid IS NULL OR city.user_id = ${authorId ?? null}::uuid)
    `;

    const countriesMap = new Map<string, CountryPlace>();

    for (const r of rows) {
      const name = r.country?.trim();
      if (!name) continue;
      const definition = countryByName(name);
      const country = definition?.country ?? name;
      const key = journalCountryKey(name);
      const existing: CountryPlace = countriesMap.get(key) ?? {
        country,
        ...(definition && { aliases: countryAliases(country) }),
        cities: [],
        count: 0,
        stats: { posts: 0, photos: 0, videos: 0, stories: 0 },
      };

      if (r.label && authorId) {
        existing.label = r.label;
        if (!definition) existing.country = r.label;
      }
      if (r.city) {
        let city = existing.cities.find((place) => place.city === r.city);
        if (!city) {
          city = {
            city: r.city,
            count: 0,
            stats: { posts: 0, photos: 0, videos: 0, stories: 0 },
          };
          existing.cities.push(city);
        }
        addPlaceStats(city.stats, r);
        city.count = city.stats.posts;
      }

      addPlaceStats(existing.stats, r);
      existing.count = existing.stats.posts;
      countriesMap.set(key, existing);
    }

    const countries = Array.from(countriesMap.values()).sort((a, b) =>
      a.country.localeCompare(b.country, 'ru'),
    );

    // Keep cities sorted alphabetically for predictable UI.
    for (const c of countries) {
      c.cities.sort((a, b) => a.city.localeCompare(b.city, 'ru'));
    }

    const totals = rows.reduce<PostTypeStats>(
      (sum, row) => ({
        posts: sum.posts + row.count,
        photos: sum.photos + row.photos,
        videos: sum.videos + row.videos,
        stories: sum.stories + row.stories,
      }),
      { posts: 0, photos: 0, videos: 0, stories: 0 },
    );
    return { countries, totals };
  }
}
