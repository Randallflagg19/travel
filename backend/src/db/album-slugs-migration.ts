import type { Sql } from 'postgres';

export async function migrateAlbumSlugs(sql: Sql) {
  await sql`ALTER TABLE albums ADD COLUMN slug text`;
  await sql`CREATE UNIQUE INDEX albums_user_slug_uidx ON albums (user_id, slug)`;

  // Keep allocation in the database so existing writers can still omit the slug.
  await sql`
    CREATE FUNCTION assign_album_slug() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      cyrillic CONSTANT text := 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
      latin CONSTANT text[] := ARRAY[
        'a','b','v','g','d','e','yo','zh','z','i','y','k','l','m','n','o','p',
        'r','s','t','u','f','kh','ts','ch','sh','shch','','y','','e','yu','ya'
      ];
      base text;
      suffix integer := 1;
    BEGIN
      base := translate(normalize(NEW.title, NFC), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', cyrillic);
      FOR i IN 1..char_length(cyrillic) LOOP
        base := replace(base, substr(cyrillic, i, 1), latin[i]);
      END LOOP;
      base := lower(regexp_replace(normalize(base, NFKD), U&'[\\0300-\\036f]', '', 'g'));
      base := btrim(left(regexp_replace(base, '[^[:alnum:]]+', '-', 'g'), 80), '-');
      base := COALESCE(NULLIF(base, ''), 'album');
      IF base ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        base := 'album-' || base;
      END IF;
      NEW.slug := base;

      PERFORM pg_advisory_xact_lock(hashtextextended('travel-journal:' || NEW.user_id::text, 0));
      WHILE EXISTS (SELECT 1 FROM albums WHERE user_id = NEW.user_id AND slug = NEW.slug) LOOP
        suffix := suffix + 1;
        NEW.slug := base || '-' || suffix;
      END LOOP;
      RETURN NEW;
    END
    $$
  `;
  await sql`
    CREATE TRIGGER albums_assign_slug BEFORE INSERT OR UPDATE OF slug ON albums
    FOR EACH ROW WHEN (NEW.slug IS NULL) EXECUTE FUNCTION assign_album_slug()
  `;
  // UUID order also makes duplicate names deterministic when upgrading existing journals.
  await sql`
    DO $$
    DECLARE album_id uuid;
    BEGIN
      FOR album_id IN SELECT id FROM albums ORDER BY user_id, id LOOP
        UPDATE albums SET slug = NULL WHERE id = album_id;
      END LOOP;
    END
    $$
  `;
  await sql`ALTER TABLE albums ALTER COLUMN slug SET NOT NULL`;
}
