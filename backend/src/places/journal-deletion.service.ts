import { createHash } from 'crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Sql } from 'postgres';
import { DbService } from '../db/db.service';
import { MediaCleanupService } from '../media/media-cleanup.service';
import { MediaEnvironmentService } from '../media/media-environment.service';
import { MediaFolderCleanupService } from '../media/media-folder-cleanup.service';
import { DeletePostService } from '../posts/delete-post.service';
import {
  countryByName,
  journalCountryKey,
  journalCountryValues,
} from './country-catalog';
import { lockJournalWrites } from './journal-write-lock';

type JournalPost = { id: string; user_id: string; album_id: string | null };
type JournalSession = {
  id: string;
  state: string;
  environment: string;
  user_id: string;
};
export type JournalDeletionTarget =
  | { kind: 'album'; id: string }
  | { kind: 'city'; country: string; city: string }
  | { kind: 'country'; country: string };

type JournalContents = {
  albumIds: string[];
  cityKeys: string[];
  posts: JournalPost[];
  sessions: JournalSession[];
};

@Injectable()
export class JournalDeletionService {
  constructor(
    private readonly db: DbService,
    private readonly posts: DeletePostService,
    private readonly cleanup: MediaCleanupService,
    private readonly environment: MediaEnvironmentService,
    private readonly folders: MediaFolderCleanupService,
  ) {}

  private sql() {
    const sql = this.db.client;
    if (!sql)
      throw new ServiceUnavailableException('Database is not configured');
    return sql;
  }

  async preview(userId: string, target: JournalDeletionTarget) {
    return this.sql().begin(
      'isolation level repeatable read read only',
      async (transaction) => {
        const tx = transaction as unknown as Sql;
        const contents = await this.contents(tx, userId, target);
        const scopeReason =
          target.kind === 'city'
            ? null
            : this.scopeBlockReason(userId, contents);
        const resources =
          !scopeReason && contents.posts.length
            ? await this.posts.resourcesForPosts(
                tx,
                contents.posts.map(({ id }) => id),
              )
            : [];
        const protectedMedia = resources.some(
          (resource) => !this.cleanup.resourceDeletionDestination(resource),
        );
        return {
          albumCount: contents.albumIds.length,
          postCount: contents.posts.length,
          version: this.version(userId, target, contents),
          blockedReason:
            scopeReason ??
            (protectedMedia
              ? 'Удаление недоступно. Часть вложений защищена настройками Cloudinary для этого окружения.'
              : null),
        };
      },
    );
  }

  async remove(userId: string, target: JournalDeletionTarget, version: string) {
    await this.sql().begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await lockJournalWrites(tx, userId);
      const contents = await this.contents(tx, userId, target, true);
      if (this.version(userId, target, contents) !== version) {
        throw new ConflictException(
          'Состав записей изменился. Откройте подтверждение ещё раз.',
        );
      }

      if (target.kind === 'city') {
        await this.removeCity(tx, userId, target, contents.posts);
        return;
      }

      const reason = this.scopeBlockReason(userId, contents);
      if (reason) throw new ConflictException(reason);
      const country = target.kind === 'country' ? target.country : undefined;
      await this.removeContents(tx, userId, contents, country);
      if (country) {
        await tx`
          DELETE FROM journal_countries WHERE user_id = ${userId}::uuid
            AND country_key = ${journalCountryKey(country)}
        `;
      }
    });
  }

  private version(
    userId: string,
    target: JournalDeletionTarget,
    contents: JournalContents,
  ) {
    const location =
      target.kind === 'album'
        ? [target.id]
        : [
            journalCountryKey(target.country),
            target.kind === 'city' ? target.city : null,
          ];
    return createHash('sha256')
      .update(
        JSON.stringify([
          userId,
          target.kind,
          location,
          contents.albumIds,
          contents.cityKeys,
          contents.posts.map(({ id, album_id }) => [id, album_id]),
        ]),
      )
      .digest('hex');
  }

  private async removeCity(
    tx: Sql,
    userId: string,
    { country, city }: Extract<JournalDeletionTarget, { kind: 'city' }>,
    posts: JournalPost[],
  ) {
    const countryKey = journalCountryKey(country);
    const knownCountry = Boolean(countryByName(country));
    await tx`
      DELETE FROM journal_cities
      WHERE user_id = ${userId}::uuid AND country_key = ${countryKey} AND city = ${city}
    `;
    // Preserve the country even when it was inferred from its last post.
    await tx`
      INSERT INTO journal_countries (user_id, country_key, label)
      VALUES (${userId}::uuid, ${countryKey}, ${knownCountry ? null : country})
      ON CONFLICT (user_id, country_key) DO NOTHING
    `;
    for (const post of posts)
      await this.posts.deletePostInTransaction(tx, post.id);
  }

  private async contents(
    sql: Sql,
    userId: string,
    target: JournalDeletionTarget,
    lock = false,
  ): Promise<JournalContents> {
    const lockRows = lock ? sql`FOR UPDATE` : sql``;
    if (target.kind === 'album') {
      const { id } = target;
      const [album] = await sql`
        SELECT id FROM albums WHERE id = ${id}::uuid AND user_id = ${userId}::uuid ${lockRows}
      `;
      if (!album)
        throw new NotFoundException('Альбом не найден в вашем журнале');
      const posts = await sql<JournalPost[]>`
        SELECT id, user_id, album_id FROM posts WHERE album_id = ${id}::uuid ORDER BY id ${lockRows}
      `;
      const sessions = await this.relatedSessions(sql, userId, [id], [], lock);
      return { albumIds: [id], cityKeys: [], posts, sessions };
    }

    const { country } = target;
    const rawValues = await journalCountryValues(sql, country, {
      authorId: userId,
      albums: target.kind === 'country',
      openSessions: target.kind === 'country',
    });
    const values = sql.array(rawValues);
    const countryKey = journalCountryKey(country);
    const city = target.kind === 'city' ? target.city : null;
    const cities = await sql<{ city_key: string }[]>`
      SELECT city_key FROM journal_cities
      WHERE user_id = ${userId}::uuid AND country_key = ${countryKey}
        AND (${city}::text IS NULL OR city = ${city})
      ORDER BY city_key
    `;
    const cityKeys = cities.map(({ city_key }) => city_key);
    if (target.kind === 'city') {
      const posts = await sql<JournalPost[]>`
        SELECT id, user_id, album_id FROM posts WHERE user_id = ${userId}::uuid AND btrim(city) = ${target.city}
          AND country = ANY(${values}::text[])
        ORDER BY id ${lockRows}
      `;
      if (!cityKeys.length && !posts.length)
        throw new NotFoundException('Город не найден в вашем журнале');
      return { albumIds: [], cityKeys, posts, sessions: [] };
    }

    const albums = await sql<{ id: string }[]>`
      SELECT id FROM albums WHERE user_id = ${userId}::uuid
        AND country = ANY(${values}::text[])
      ORDER BY id ${lockRows}
    `;
    const albumIds = albums.map(({ id }) => id);
    const posts = await sql<JournalPost[]>`
      SELECT id, user_id, album_id FROM posts
      WHERE album_id = ANY(${sql.array(albumIds)}::uuid[]) OR (
        user_id = ${userId}::uuid
        AND country = ANY(${values}::text[])
      )
      ORDER BY id ${lockRows}
    `;
    const [saved] = await sql`
      SELECT 1 FROM journal_countries WHERE user_id = ${userId}::uuid
        AND country_key = ${countryKey}
    `;
    if (!saved && !albumIds.length && !posts.length) {
      throw new NotFoundException('Страна не найдена в вашем журнале');
    }
    const sessions = await this.relatedSessions(
      sql,
      userId,
      albumIds,
      rawValues,
      lock,
    );
    return { albumIds, cityKeys, posts, sessions };
  }

  private relatedSessions(
    sql: Sql,
    userId: string,
    albumIds: string[],
    countryValues: string[],
    lock: boolean,
  ) {
    const lockRows = lock ? sql`FOR UPDATE` : sql``;
    return sql<JournalSession[]>`
      SELECT id, state, environment, user_id FROM media_sessions
      WHERE album_id = ANY(${sql.array(albumIds)}::uuid[]) OR (
        user_id = ${userId}::uuid AND album_id IS NULL AND state = 'OPEN'
        AND country = ANY(${sql.array(countryValues)}::text[])
      )
      ORDER BY id ${lockRows}
    `;
  }

  private scopeBlockReason(
    userId: string,
    { albumIds, posts, sessions }: JournalContents,
  ) {
    const albums = new Set(albumIds);
    if (
      posts.some(
        (post) =>
          post.user_id !== userId ||
          (post.album_id && !albums.has(post.album_id)),
      )
    )
      return 'Найдены публикации, связанные с другим журналом или альбомом';

    const environment = this.environment.current();
    if (
      sessions.some(
        (session) =>
          session.user_id !== userId || session.environment !== environment,
      )
    )
      return 'Найдены загрузки из другого журнала или окружения';

    return null;
  }

  private async removeContents(
    tx: Sql,
    userId: string,
    { albumIds, posts, sessions }: JournalContents,
    country?: string,
  ) {
    await this.folders.queueForDeletion(
      tx,
      userId,
      albumIds,
      posts.map(({ id }) => id),
      country,
    );
    for (const session of sessions) {
      if (session.state === 'OPEN')
        await this.cleanup.queueUnused(tx, session.id);
    }
    await tx`
      UPDATE media_sessions SET album_id = NULL,
        state = CASE WHEN state = 'OPEN' THEN 'CANCELLED' ELSE state END
      WHERE id = ANY(${tx.array(sessions.map(({ id }) => id))}::uuid[])
    `;
    for (const post of posts)
      await this.posts.deletePostInTransaction(tx, post.id);
    await tx`DELETE FROM albums WHERE id = ANY(${tx.array(albumIds)}::uuid[])`;
  }
}
