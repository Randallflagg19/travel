import type { Sql } from 'postgres';

export async function migrateMediaFolderCleanup(sql: Sql) {
  await sql`
    CREATE TABLE media_folder_deletions (
      environment text NOT NULL,
      cloud_name text NOT NULL,
      folder text NOT NULL,
      user_id uuid NOT NULL,
      author_user_id uuid,
      attempts integer NOT NULL DEFAULT 0,
      next_attempt_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (environment, cloud_name, folder),
      FOREIGN KEY (author_user_id, cloud_name)
        REFERENCES author_cloudinary_connections (user_id, cloud_name)
    )
  `;
  await sql`CREATE INDEX media_folder_deletions_ready_idx ON media_folder_deletions (environment, next_attempt_at)`;
}
