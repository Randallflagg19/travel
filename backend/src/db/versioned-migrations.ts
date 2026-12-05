import type { Sql } from 'postgres';
import { runMigrations } from './migrations';
import { migrateMedia } from './media-migration';
import { migrateMediaFolderCleanup } from './media-folder-migration';
import {
  migrateAuthorCloudinaryConnections,
  migrateAuthorCloudinarySessionBindings,
} from './author-cloudinary-migration';
import { migrateAuthorMedia } from './author-media-migration';
import { migrateAlbums } from './albums-migration';
import { migrateAlbumSlugs } from './album-slugs-migration';
import { migratePostFoodPrice } from './post-food-migration';
import {
  migrateJournalCities,
  migrateJournalCountries,
  migrateJournalCountryKeys,
  migrateJournalCountryNames,
} from './journal-countries-migration';
import {
  migrateAlbumFolderPaths,
  migrateAlbumMedia,
  migrateMediaSessionCountry,
} from './album-media-migration';

export async function runVersionedMigrations(sql: Sql) {
  await sql.begin(async (transaction) => {
    const tx = transaction as unknown as Sql;
    await tx`SET LOCAL lock_timeout = '5s'`;
    await tx`SET LOCAL statement_timeout = '120s'`;
    await tx`SELECT pg_advisory_xact_lock(184726031)`;
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    const versions = await tx<
      { version: string }[]
    >`SELECT version FROM schema_migrations`;
    if (!versions.some((row) => row.version === '001_legacy')) {
      // Reuse the legacy baseline inside this transaction, without BEGIN nesting.
      await runMigrations(tx, true);
      await tx`INSERT INTO schema_migrations (version) VALUES ('001_legacy')`;
    }
    if (!versions.some((row) => row.version === '002_media_posts')) {
      await migrateMedia(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('002_media_posts')`;
    }
    if (
      !versions.some(
        (row) => row.version === '003_author_cloudinary_connections',
      )
    ) {
      await migrateAuthorCloudinaryConnections(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('003_author_cloudinary_connections')`;
    }
    if (
      !versions.some((row) => row.version === '004_author_cloudinary_sessions')
    ) {
      await migrateAuthorCloudinarySessionBindings(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('004_author_cloudinary_sessions')`;
    }
    if (!versions.some((row) => row.version === '005_author_media')) {
      await migrateAuthorMedia(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('005_author_media')`;
    }
    if (!versions.some((row) => row.version === '006_albums')) {
      await migrateAlbums(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('006_albums')`;
    }
    if (!versions.some((row) => row.version === '007_album_media')) {
      await migrateAlbumMedia(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('007_album_media')`;
    }
    if (!versions.some((row) => row.version === '008_album_folder_paths')) {
      await migrateAlbumFolderPaths(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('008_album_folder_paths')`;
    }
    if (!versions.some((row) => row.version === '009_media_session_country')) {
      await migrateMediaSessionCountry(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('009_media_session_country')`;
    }
    if (!versions.some((row) => row.version === '010_journal_countries')) {
      await migrateJournalCountries(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('010_journal_countries')`;
    }
    if (!versions.some((row) => row.version === '011_journal_country_names')) {
      await migrateJournalCountryNames(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('011_journal_country_names')`;
    }
    if (!versions.some((row) => row.version === '012_media_folder_cleanup')) {
      await migrateMediaFolderCleanup(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('012_media_folder_cleanup')`;
    }
    if (!versions.some((row) => row.version === '013_journal_cities')) {
      await migrateJournalCities(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('013_journal_cities')`;
    }
    if (!versions.some((row) => row.version === '014_journal_country_keys')) {
      await migrateJournalCountryKeys(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('014_journal_country_keys')`;
    }
    if (!versions.some((row) => row.version === '015_album_slugs')) {
      await migrateAlbumSlugs(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('015_album_slugs')`;
    }
    if (!versions.some((row) => row.version === '016_post_food_price')) {
      await migratePostFoodPrice(tx);
      await tx`INSERT INTO schema_migrations (version) VALUES ('016_post_food_price')`;
    }
  });
}
