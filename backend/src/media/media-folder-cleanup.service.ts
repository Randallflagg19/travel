import { Injectable } from '@nestjs/common';
import type { Sql } from 'postgres';
import { DbService } from '../db/db.service';
import { CloudinaryService } from '../integrations/cloudinary/cloudinary.service';
import { countryFolderKeys } from '../places/country-catalog';
import { lockJournalWrites } from '../places/journal-write-lock';
import { AuthorCloudinaryService } from '../users/author-cloudinary.service';
import { mediaOwnerFolder } from './media-album';
import { MediaEnvironmentService } from './media-environment.service';

type FolderJob = {
  environment: string;
  cloud_name: string;
  folder: string;
  user_id: string;
  author_user_id: string | null;
  attempts: number;
};

type RecordedFolder = {
  folder: string;
  fixed: boolean;
  country: string | null;
  cloud_name: string;
  author_user_id: string | null;
};

@Injectable()
export class MediaFolderCleanupService {
  private working = false;

  constructor(
    private readonly db: DbService,
    private readonly cloud: CloudinaryService,
    private readonly environment: MediaEnvironmentService,
    private readonly authorCloud: AuthorCloudinaryService,
  ) {}

  async queueForDeletion(
    sql: Sql,
    userId: string,
    albumIds: string[],
    postIds: string[],
    country?: string,
  ) {
    const environment = this.environment.current();
    const [owner] = await sql<{ username: string }[]>`
      SELECT username FROM users WHERE id = ${userId}::uuid
    `;
    if (!owner) return;
    const dynamicRoot = `travel/${mediaOwnerFolder(owner.username, userId, environment)}`;
    const fixedRoot = `travel/${environment}/${userId}`;
    // Removed albums lose their session link. Their uploads still record the folder.
    const countryFolders = country
      ? [dynamicRoot, fixedRoot].flatMap((root) =>
          countryFolderKeys(country).map((key) => `${root}/${key}`),
        )
      : [];
    const recorded = await sql<RecordedFolder[]>`
      SELECT DISTINCT storage.folder,
        u.asset_folder IS NULL AS fixed, COALESCE(a.country, s.country, ${country ?? null}) AS country,
        u.cloud_name, u.author_user_id
      FROM media_uploads u JOIN media_sessions s ON s.id = u.session_id
      LEFT JOIN albums a ON a.id = s.album_id
      CROSS JOIN LATERAL (SELECT COALESCE(u.asset_folder, regexp_replace(u.public_id, '/[^/]+$', '')) AS folder) storage
      WHERE s.user_id = ${userId}::uuid AND s.environment = ${environment}
        AND (u.author_user_id IS NULL OR u.author_user_id = s.user_id)
        AND (s.album_id = ANY(${sql.array(albumIds)}::uuid[])
          OR EXISTS (SELECT 1 FROM post_media m WHERE m.upload_id = u.id AND m.post_id = ANY(${sql.array(postIds)}::uuid[]))
          OR (s.album_id IS NULL AND EXISTS (
            SELECT 1 FROM unnest(${sql.array(countryFolders)}::text[]) AS parent(path)
            WHERE storage.folder = parent.path OR starts_with(storage.folder, parent.path || '/')
          )))
    `;
    const jobs = new Map<string, Omit<FolderJob, 'attempts'>>();
    for (const row of recorded) {
      if (!row.country) continue;
      const root = row.fixed ? fixedRoot : dynamicRoot;
      const parent = countryFolderKeys(row.country)
        .map((key) => `${root}/${key}`)
        .find(
          (path) => row.folder === path || row.folder.startsWith(`${path}/`),
        );
      if (!parent) continue;
      const leaf = row.folder.startsWith(`${parent}/`)
        ? row.folder.slice(parent.length + 1)
        : '';
      if (
        row.folder !== parent &&
        (!leaf || /[/\\\p{C}]/u.test(leaf) || leaf === '.' || leaf === '..')
      )
        continue;
      const folders = country ? [row.folder, parent] : leaf ? [row.folder] : [];
      for (const folder of folders) {
        jobs.set(JSON.stringify([row.cloud_name, folder]), {
          environment,
          cloud_name: row.cloud_name,
          folder,
          user_id: userId,
          author_user_id: row.author_user_id,
        });
      }
    }
    if (!jobs.size) return;

    await sql`
      INSERT INTO media_folder_deletions ${sql([...jobs.values()], 'environment', 'cloud_name', 'folder', 'user_id', 'author_user_id')}
      ON CONFLICT (environment, cloud_name, folder) DO UPDATE SET next_attempt_at = now()
      WHERE media_folder_deletions.user_id = EXCLUDED.user_id
    `;
  }

  async retryCleanup() {
    const sql = this.db.client;
    if (this.working || !sql) return;
    this.working = true;
    try {
      const jobs = await sql<FolderJob[]>`
        WITH ready AS (
          SELECT environment, cloud_name, folder FROM media_folder_deletions
          WHERE environment = ${this.environment.current()} AND next_attempt_at <= now()
          ORDER BY length(folder) DESC, next_attempt_at LIMIT 10 FOR UPDATE SKIP LOCKED
        )
        UPDATE media_folder_deletions job SET next_attempt_at = now() + interval '5 minutes'
        FROM ready WHERE (job.environment, job.cloud_name, job.folder) = (ready.environment, ready.cloud_name, ready.folder)
        RETURNING job.*
      `;
      for (const job of jobs.sort(
        (a, b) => b.folder.length - a.folder.length,
      )) {
        try {
          await sql.begin(async (transaction) => {
            const tx = transaction as unknown as Sql;
            await lockJournalWrites(tx, job.user_id);
            await this.cleanFolder(tx, job);
          });
        } catch {
          const seconds = Math.min(3600, 30 * 2 ** Math.min(job.attempts, 7));
          await sql`UPDATE media_folder_deletions SET attempts = attempts + 1,
            next_attempt_at = now() + ${seconds} * interval '1 second'
            WHERE (environment, cloud_name, folder) = (${job.environment}, ${job.cloud_name}, ${job.folder})`;
        }
      }
    } finally {
      this.working = false;
    }
  }

  private async cleanFolder(sql: Sql, job: FolderJob) {
    const [usage] = await sql<{ active: boolean; pending: Date | null }[]>`
      WITH uploads AS (
        SELECT u.public_id, u.resource_type, u.signature_expires_at, s.state
        FROM media_uploads u JOIN media_sessions s ON s.id = u.session_id
        CROSS JOIN LATERAL (SELECT COALESCE(u.asset_folder, regexp_replace(u.public_id, '/[^/]+$', '')) AS path) storage
        WHERE u.cloud_name = ${job.cloud_name}
          AND (path = ${job.folder} OR starts_with(path, ${job.folder + '/'}))
      ), album_paths AS (
        SELECT 'travel/' || folder_path AS dynamic,
          ${`travel/${job.environment}/${job.user_id}/`} || split_part(folder_path, '/', 2) || '/' || split_part(folder_path, '/', 3) AS fixed
        FROM albums WHERE user_id = ${job.user_id}::uuid AND folder_path IS NOT NULL
      )
      SELECT EXISTS (SELECT 1 FROM uploads WHERE state = 'OPEN' AND signature_expires_at > now())
        OR EXISTS (SELECT 1 FROM album_paths WHERE dynamic = ${job.folder} OR fixed = ${job.folder}
          OR starts_with(dynamic, ${job.folder + '/'}) OR starts_with(fixed, ${job.folder + '/'})) AS active,
        LEAST(
          (SELECT min(d.next_attempt_at) FROM uploads u JOIN media_deletions d USING (public_id, resource_type)
            WHERE d.cloud_name = ${job.cloud_name} AND d.environment = ${job.environment}),
          (SELECT min(next_attempt_at) FROM media_folder_deletions
            WHERE environment = ${job.environment} AND cloud_name = ${job.cloud_name}
              AND starts_with(folder, ${job.folder + '/'}))
        ) AS pending
    `;
    if (!usage.active) {
      const credentials = job.author_user_id
        ? await this.authorCloud.credentialsFor(
            sql,
            job.author_user_id,
            job.cloud_name,
          )
        : undefined;
      if (
        this.cloud.getClientConfig(credentials).cloudName !== job.cloud_name
      ) {
        throw new Error(
          'Cloudinary account does not match folder deletion job',
        );
      }
      await this.cloud.deleteEmptyFolder(job.folder, credentials);
      if (usage.pending) {
        // Recheck after the remaining asset jobs, including the final sweep for late signed uploads.
        await sql`UPDATE media_folder_deletions SET attempts = 0,
          next_attempt_at = GREATEST(now() + interval '5 seconds', ${usage.pending}::timestamptz)
          WHERE (environment, cloud_name, folder) = (${job.environment}, ${job.cloud_name}, ${job.folder})`;
        return;
      }
    }
    await sql`DELETE FROM media_folder_deletions
      WHERE (environment, cloud_name, folder) = (${job.environment}, ${job.cloud_name}, ${job.folder})`;
  }
}
