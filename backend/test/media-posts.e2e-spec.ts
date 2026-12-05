/// <reference types="jest" />
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import postgres, { type Sql } from 'postgres';
import { DbService } from '../src/db/db.service';
import { migrateAlbumSlugs } from '../src/db/album-slugs-migration';
import { runMigrations } from '../src/db/migrations';
import { runVersionedMigrations } from '../src/db/versioned-migrations';
import { CloudinaryService } from '../src/integrations/cloudinary/cloudinary.service';
import { MediaSessionsService } from '../src/media/media-sessions.service';
import { MediaCleanupService } from '../src/media/media-cleanup.service';
import { MediaFolderCleanupService } from '../src/media/media-folder-cleanup.service';
import { MediaEnvironmentService } from '../src/media/media-environment.service';
import { PublishMediaPostService } from '../src/posts/publish-media-post.service';
import { DeletePostService } from '../src/posts/delete-post.service';
import { PostsQueryService } from '../src/posts/posts-query.service';
import { PostsService } from '../src/posts/posts.service';
import { JournalDeletionService } from '../src/places/journal-deletion.service';
import { PlacesService } from '../src/places/places.service';
import { AuthorCloudinaryService } from '../src/users/author-cloudinary.service';

// Opt-in only. Never uses DATABASE_URL or the application's .env file.
const url = process.env.MEDIA_TEST_DATABASE_URL;
const databaseTest = url ? describe : describe.skip;

databaseTest(
  'Media migration and lifecycle on an isolated PostgreSQL schema',
  () => {
    let sql: Sql;
    const schema = `media_test_${randomUUID().replaceAll('-', '')}`;
    let created = false;

    beforeAll(async () => {
      sql = postgres(url!, {
        max: 1,
        prepare: false,
        ssl: process.env.MEDIA_TEST_DB_SSL === 'disable' ? false : 'require',
      });
      await sql`CREATE SCHEMA ${sql(schema)}`;
      created = true;
      await sql`SET search_path TO ${sql(schema)}, public`;
    });

    afterAll(async () => {
      if (!sql) return;
      try {
        if (created) await sql`DROP SCHEMA ${sql(schema)} CASCADE`;
      } finally {
        await sql.end();
      }
    });

    it('preserves old posts and reactions, runs twice, publishes once and retries all deletions', async () => {
      await runMigrations(sql);
      const userId = randomUUID();
      const oldId = randomUUID();
      const storyId = randomUUID();
      await sql`INSERT INTO users (id, username, password_hash, role) VALUES (${userId}, 'fixture', 'unused', 'ADMIN')`;
      await sql`
      INSERT INTO posts (id, user_id, media_type, media_url, cloudinary_public_id, title, text, country, pinned_at)
      VALUES (${oldId}, ${userId}, 'PHOTO', 'https://res.cloudinary.com/demo/image/upload/old.jpg', 'old', 'Old', 'Caption', 'Thailand', now()),
        (${storyId}, ${userId}, 'STORY', '', NULL, 'Story', 'Body', 'Thailand', NULL)
    `;
      await sql`INSERT INTO likes (post_id, user_id) VALUES (${oldId}, ${userId})`;
      await sql`INSERT INTO comments (post_id, user_id, text) VALUES (${oldId}, ${userId}, 'Comment')`;
      await runVersionedMigrations(sql);
      await runVersionedMigrations(sql);
      const versions = await sql<{ version: string }[]>`
        SELECT version FROM schema_migrations ORDER BY version
      `;
      expect(versions.map(({ version }) => version)).toEqual([
        '001_legacy',
        '002_media_posts',
        '003_author_cloudinary_connections',
        '004_author_cloudinary_sessions',
        '005_author_media',
        '006_albums',
        '007_album_media',
        '008_album_folder_paths',
        '009_media_session_country',
        '010_journal_countries',
        '011_journal_country_names',
        '012_media_folder_cleanup',
        '013_journal_cities',
        '014_journal_country_keys',
        '015_album_slugs',
        '016_post_food_price',
      ]);
      expect(
        await sql`SELECT * FROM post_media WHERE post_id = ${oldId}`,
      ).toHaveLength(1);
      expect(
        await sql`SELECT * FROM post_media WHERE post_id = ${storyId}`,
      ).toHaveLength(0);
      expect(
        await sql`SELECT * FROM likes WHERE post_id = ${oldId}`,
      ).toHaveLength(1);
      expect(
        await sql`SELECT * FROM comments WHERE post_id = ${oldId}`,
      ).toHaveLength(1);
      const [old] = await sql`
        SELECT pinned_at, food_price_rub FROM posts WHERE id = ${oldId}
      `;
      expect(old.pinned_at).not.toBeNull();
      expect(old.food_price_rub).toBeNull();

      const cloud = {
        getClientConfig: () => ({ cloudName: 'demo', apiKey: 'unused' }),
        getFolderMode: () => Promise.resolve('fixed'),
        signUpload: () => ({ signature: 'unused', timestamp: 1 }),
        getUploadResource: jest.fn((id: string, type: string) =>
          Promise.resolve({
            public_id: id,
            resource_type: type,
            format: type === 'image' ? 'jpg' : 'mp4',
            bytes: 1024,
            width: 1200,
            height: 800,
            duration: 2,
            secure_url: `https://res.cloudinary.com/demo/${type}/upload/${id}`,
          }),
        ),
        destroy: jest.fn().mockResolvedValue(undefined),
      };
      const db = { client: sql } as unknown as DbService;
      const config = { get: () => 'test' } as unknown as ConfigService;
      const environment = new MediaEnvironmentService(config);
      const storage = cloud as unknown as CloudinaryService;
      const authorCloud = new AuthorCloudinaryService(db, config);
      const cleanup = new MediaCleanupService(
        db,
        storage,
        environment,
        authorCloud,
      );
      const media = new MediaSessionsService(
        db,
        storage,
        environment,
        cleanup,
        authorCloud,
      );
      const publisher = new PublishMediaPostService(db, media, cleanup);
      const deletion = new DeletePostService(db, cleanup, environment);
      const posts = new PostsService(
        db,
        storage,
        new PostsQueryService(db),
        deletion,
      );
      const session = randomUUID();
      const photo = randomUUID();
      const video = randomUUID();
      await media.open(session, { sub: userId, role: 'ADMIN' });
      await media.reserve(session, photo, userId, {
        mediaType: 'PHOTO',
        bytes: 1024,
      });
      await media.reserve(session, video, userId, {
        mediaType: 'VIDEO',
        bytes: 1024,
      });
      await media.complete(session, photo, userId);
      await expect(
        publisher.publish(session, userId, { uploadIds: [photo, video] }),
      ).rejects.toThrow();
      expect(await sql`SELECT id FROM posts`).toHaveLength(2);
      await media.complete(session, video, userId);
      const input = {
        uploadIds: [video, photo],
        title: 'Carousel',
        country: 'Thailand',
      };
      // Fail after the post and first attachment have already been inserted.
      // Splitting services must not split this transaction into partial commits.
      await sql`ALTER TABLE post_media ADD CONSTRAINT fixture_reject_second_attachment CHECK (position <> 1) NOT VALID`;
      await expect(
        publisher.publish(session, userId, input),
      ).rejects.toMatchObject({ code: '23514' });
      expect(await sql`SELECT id FROM posts`).toHaveLength(2);
      expect(
        await sql`SELECT id FROM post_media WHERE upload_id IN (${photo}::uuid, ${video}::uuid)`,
      ).toHaveLength(0);
      const [unpublished] =
        await sql`SELECT state, post_id, publication_hash FROM media_sessions WHERE id = ${session}::uuid`;
      expect(unpublished).toMatchObject({
        state: 'OPEN',
        post_id: null,
        publication_hash: null,
      });
      await sql`ALTER TABLE post_media DROP CONSTRAINT fixture_reject_second_attachment`;
      const first = await publisher.publish(session, userId, input);
      const repeated = await publisher.publish(session, userId, input);
      expect(repeated).toEqual(first);
      expect(await sql`SELECT id FROM posts`).toHaveLength(3);
      const publication = await posts.getOrThrow(first.postId);
      expect(publication.media_type).toBe('VIDEO');
      expect(publication.attachments?.map((item) => item.id)).toEqual([
        video,
        photo,
      ]);
      const places = await new PlacesService(db).listPlaces(userId);
      expect(places.countries[0].stats).toEqual({
        posts: 3,
        photos: 2,
        videos: 1,
        stories: 1,
      });
      const saved = await posts.updateMetadata(
        oldId,
        { title: 'Updated' },
        { sub: userId, role: 'ADMIN' },
      );
      expect(saved).toMatchObject({
        like_count: 1,
        comment_count: 1,
        liked_by_me: true,
      });

      cloud.destroy.mockRejectedValueOnce(new Error('Temporary cloud failure'));
      await deletion.deletePost(first.postId, { sub: userId, role: 'ADMIN' });
      expect(
        await sql`SELECT id FROM posts WHERE id = ${first.postId}`,
      ).toHaveLength(0);
      expect(
        await sql`SELECT id FROM post_media WHERE post_id = ${first.postId}`,
      ).toHaveLength(0);
      const jobs = await sql`SELECT * FROM media_deletions`;
      expect(jobs).toHaveLength(2);
      expect(
        jobs.some((job) => job.last_error === 'Temporary cloud failure'),
      ).toBe(true);
      // Advance only these fixture jobs past the signature safety interval.
      await sql`UPDATE media_deletions SET next_attempt_at = now(), retain_until = now()`;
      await cleanup.retryCleanup();
      expect(await sql`SELECT id FROM media_deletions`).toHaveLength(0);
      expect(cloud.destroy).toHaveBeenCalledWith(
        expect.stringContaining(video),
        'video',
        undefined,
      );
      expect(cloud.destroy).toHaveBeenCalledWith(
        expect.stringContaining(photo),
        'image',
        undefined,
      );
    }, 30000);

    it('backfills stable album links and accepts inserts from older writers', async () => {
      await sql.begin(async (transaction) => {
        const tx = transaction as unknown as Sql;
        const fixture = tx(`${schema}_links`);
        await tx`CREATE SCHEMA ${fixture}`;
        await tx`SET LOCAL search_path TO ${fixture}`;
        await tx`CREATE TABLE albums (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text)`;
        const user = randomUUID();
        await tx`
          INSERT INTO albums (user_id, title)
          VALUES (${user}, 'Зимовка 26–27'), (${user}, 'Zimovka 26-27')
        `;
        await migrateAlbumSlugs(tx);
        expect(await tx`SELECT slug FROM albums ORDER BY id`).toEqual([
          { slug: 'zimovka-26-27' },
          { slug: 'zimovka-26-27-2' },
        ]);
        await tx`
          INSERT INTO albums (user_id, title)
          VALUES (${user}, 'Zimovka 26-27-2'), (${user}, '🌴'), (${randomUUID()}, 'ЗИМОВКА 26-27')
        `;
        expect(await tx`SELECT slug FROM albums ORDER BY slug`).toEqual([
          { slug: 'album' },
          { slug: 'zimovka-26-27' },
          { slug: 'zimovka-26-27' },
          { slug: 'zimovka-26-27-2' },
          { slug: 'zimovka-26-27-2-2' },
        ]);
        const uuidTitle = randomUUID();
        expect(
          await tx`
          INSERT INTO albums (user_id, title) VALUES (${user}, ${uuidTitle}) RETURNING slug
        `,
        ).toEqual([{ slug: `album-${uuidTitle}` }]);
        await tx`DROP SCHEMA ${fixture} CASCADE`;
      });
    });

    it('publishes into matching feeds and deletes only the selected album and its media', async () => {
      const userId = randomUUID();
      const otherId = randomUUID();
      const albumId = randomUUID();
      await sql`
        INSERT INTO users (id, username, password_hash, role)
        VALUES (${userId}, 'album-author', 'unused', 'AUTHOR'),
               (${otherId}, 'other-album-author', 'unused', 'ADMIN')
      `;
      await sql`
        INSERT INTO posts (user_id, media_type, media_url, title, text, country, city)
        VALUES (${userId}, 'STORY', '', 'Existing story', 'Body', 'Thailand', 'Bangkok')
      `;
      await sql`
        INSERT INTO albums (id, user_id, country, title)
        VALUES (${albumId}, ${userId}, 'Thailand', 'Зимовка 26–27')
      `;
      const credentials = {
        cloudName: 'author-album',
        apiKey: 'key',
        apiSecret: 'secret',
      };
      await sql`
        INSERT INTO author_cloudinary_connections (user_id, cloud_name, api_key, api_secret_encrypted)
        VALUES (${userId}, ${credentials.cloudName}, ${credentials.apiKey}, 'stubbed')
      `;
      const cloud = {
        getClientConfig: jest.fn(() => ({
          cloudName: credentials.cloudName,
          apiKey: credentials.apiKey,
        })),
        getUploadSizeLimit: jest.fn().mockResolvedValue(20_000),
        getFolderMode: jest
          .fn()
          .mockResolvedValueOnce('dynamic')
          .mockResolvedValueOnce('fixed')
          .mockResolvedValue('dynamic'),
        signUpload: jest.fn(() => ({ signature: 'unused', timestamp: 1 })),
        getUploadResource: jest.fn((publicId: string, type: string) =>
          Promise.resolve({
            public_id: publicId,
            resource_type: type,
            format: type === 'image' ? 'jpg' : 'mp4',
            bytes: 1024,
            width: 1200,
            height: 800,
            duration: 2,
            secure_url: `https://res.cloudinary.com/author-album/${type}/upload/${publicId}`,
          }),
        ),
        destroy: jest.fn().mockResolvedValue(undefined),
        deleteEmptyFolder: jest.fn().mockResolvedValue(undefined),
      };
      const db = { client: sql } as unknown as DbService;
      const config = { get: () => 'development' } as unknown as ConfigService;
      const storage = cloud as unknown as CloudinaryService;
      const authorCloud = {
        credentialsFor: jest.fn().mockResolvedValue(credentials),
      } as unknown as AuthorCloudinaryService;
      const cleanup = new MediaCleanupService(
        db,
        storage,
        new MediaEnvironmentService(config),
        authorCloud,
      );
      const environment = new MediaEnvironmentService(config);
      const media = new MediaSessionsService(
        db,
        storage,
        environment,
        cleanup,
        authorCloud,
      );
      const publisher = new PublishMediaPostService(db, media, cleanup);
      const queries = new PostsQueryService(db);
      const actor = { sub: userId, role: 'AUTHOR' } as const;
      const places = new PlacesService(db);
      await expect(
        places.addCity(userId, 'Таиланд', '  Pattaya  '),
      ).resolves.toEqual({
        country: 'Thailand',
        city: 'Pattaya',
      });
      await expect(places.addCity(userId, 'TH', 'pattaya')).resolves.toEqual({
        country: 'Thailand',
        city: 'Pattaya',
      });
      await expect(
        places.addCity(otherId, 'Thailand', 'Pattaya'),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        (await places.listPlaces(userId)).countries[0].cities,
      ).toContainEqual({
        city: 'Pattaya',
        count: 0,
        stats: { posts: 0, photos: 0, videos: 0, stories: 0 },
      });
      const session = randomUUID();
      const photo = randomUUID();
      const folder = 'TH/Зимовка 26–27';
      await expect(
        media.open(session, { sub: otherId, role: 'ADMIN' }, albumId),
      ).rejects.toThrow('Альбом недоступен');
      await expect(media.open(session, actor, albumId)).resolves.toMatchObject({
        album: {
          id: albumId,
          country: 'Thailand',
          countryLabel: 'Таиланд',
          cities: ['Bangkok', 'Pattaya'],
        },
      });
      await expect(media.open(session, actor)).rejects.toThrow('другой ленты');
      const upload = { mediaType: 'PHOTO', bytes: 1024 };
      const reservation = await media.reserve(session, photo, userId, upload);
      expect(reservation.params).toEqual({
        public_id: `travel/development/${userId}/${session}/${photo}`,
        asset_folder: `travel/album-author/${folder}`,
        overwrite: false,
      });
      expect(
        (await media.reserve(session, photo, userId, upload)).params,
      ).toEqual(reservation.params);
      expect(cloud.getFolderMode).toHaveBeenCalledTimes(1);
      expect(cloud.getFolderMode).toHaveBeenCalledWith(credentials);
      await media.complete(session, photo, userId);
      await expect(
        publisher.publish(session, userId, {
          uploadIds: [photo],
          country: 'Thailand',
          city: 'Paris',
        }),
      ).rejects.toThrow('Город не найден');
      const input = {
        uploadIds: [photo],
        country: 'Thailand',
        city: 'Pattaya',
        title: 'Мороженое',
        foodPriceRub: 200,
      };
      const { postId } = await publisher.publish(session, userId, input);
      await expect(publisher.publish(session, userId, input)).resolves.toEqual({
        postId,
      });
      await expect(
        publisher.publish(session, userId, { ...input, foodPriceRub: 201 }),
      ).rejects.toMatchObject({ status: 409 });

      const fixedSession = randomUUID();
      const fixedPhoto = randomUUID();
      const video = randomUUID();
      await sql`UPDATE albums SET title = 'Новое название' WHERE id = ${albumId}`;
      await media.open(fixedSession, actor, albumId);
      expect(
        (await media.reserve(fixedSession, fixedPhoto, userId, upload)).params,
      ).toEqual({
        public_id: `travel/development/${userId}/${folder}/${fixedPhoto}`,
        overwrite: false,
      });
      await media.complete(fixedSession, fixedPhoto, userId);
      const videoUpload = await media.reserve(fixedSession, video, userId, {
        mediaType: 'VIDEO',
        bytes: 1024,
      });
      await media.complete(fixedSession, video, userId);
      const { postId: noCityPost } = await publisher.publish(
        fixedSession,
        userId,
        { uploadIds: [fixedPhoto, video] },
      );
      for (const order of ['asc', 'desc'] as const) {
        const album = await queries.listPage({
          authorId: userId,
          albumId,
          order,
        });
        expect(album.items.map((post) => post.id).sort()).toEqual(
          [postId, noCityPost].sort(),
        );
        expect(
          album.items.map((post) => post.attachments?.length).sort(),
        ).toEqual([1, 2]);
        await expect(
          queries.listPage({
            authorId: userId,
            albumId,
            order,
            limit: 1,
            foodOnly: true,
          }),
        ).resolves.toMatchObject({
          items: [{ id: postId, food_price_rub: 200 }],
          hasMore: false,
          nextCursor: null,
        });
      }
      const country = await queries.listPage({
        authorId: userId,
        country: 'Thailand',
      });
      expect(country.items.map((post) => post.id)).toEqual(
        expect.arrayContaining([postId, noCityPost]),
      );
      const city = await queries.listPage({
        authorId: userId,
        country: 'Thailand',
        city: 'Pattaya',
      });
      expect(city.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: postId, food_price_rub: 200 }),
        ]),
      );
      expect(city.items.map((post) => post.id)).not.toContain(noCityPost);
      await expect(
        queries.listPage({ authorId: otherId, albumId }),
      ).resolves.toMatchObject({ items: [] });

      const duplicateAlbum = randomUUID();
      await sql`
        INSERT INTO albums (id, user_id, country, title)
        VALUES (${duplicateAlbum}, ${userId}, 'Thailand', 'Зимовка 26–27')
      `;
      const duplicateSession = randomUUID();
      await media.open(duplicateSession, actor, duplicateAlbum);
      const duplicate = await media.reserve(
        duplicateSession,
        randomUUID(),
        userId,
        upload,
      );
      expect(duplicate.params.asset_folder).toBe(
        `travel/album-author/${folder} (2)`,
      );

      const deletePost = new DeletePostService(db, cleanup, environment);
      const folders = new MediaFolderCleanupService(
        db,
        storage,
        environment,
        authorCloud,
      );
      const deleteAlbum = new JournalDeletionService(
        db,
        deletePost,
        cleanup,
        environment,
        folders,
      );
      const empty = await places.createAlbum(
        userId,
        'Thailand',
        'Пустой альбом',
      );
      const emptyTarget = { kind: 'album', id: empty.id } as const;
      const emptyPreview = await deleteAlbum.preview(userId, emptyTarget);
      expect(emptyPreview).toMatchObject({ postCount: 0, blockedReason: null });
      const foreignSession = randomUUID();
      await sql`
        INSERT INTO media_sessions (id,user_id,environment,album_id,state)
        VALUES (${foreignSession},${userId},'staging',${empty.id},'OPEN')
      `;
      const blocked = await deleteAlbum.preview(userId, emptyTarget);
      expect(blocked.blockedReason).toBe(
        'Найдены загрузки из другого журнала или окружения',
      );
      await expect(
        deleteAlbum.remove(userId, emptyTarget, emptyPreview.version),
      ).rejects.toMatchObject({ status: 409, message: blocked.blockedReason });
      expect(await sql`SELECT id FROM albums WHERE id = ${empty.id}`).toEqual([
        { id: empty.id },
      ]);
      expect(
        await sql`SELECT state FROM media_sessions WHERE id = ${foreignSession}`,
      ).toEqual([{ state: 'OPEN' }]);
      await sql`DELETE FROM media_sessions WHERE id = ${foreignSession}`;
      await deleteAlbum.remove(userId, emptyTarget, emptyPreview.version);
      const target = { kind: 'album', id: albumId } as const;
      await expect(deleteAlbum.preview(otherId, target)).rejects.toMatchObject({
        status: 404,
      });
      expect(cloud.destroy).not.toHaveBeenCalled();
      await expect(places.listAlbums(userId, 'Thailand')).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: albumId,
            slug: 'zimovka-26-27',
            postCount: 2,
          }),
        ]),
      );

      const draft = randomUUID();
      const draftUpload = randomUUID();
      await media.open(draft, actor, albumId);
      const reserved = await media.reserve(draft, draftUpload, userId, upload);
      await expect(
        deleteAlbum.remove(userId, target, emptyPreview.version),
      ).rejects.toMatchObject({
        status: 409,
      });
      expect(cloud.destroy).not.toHaveBeenCalled();
      expect(cloud.deleteEmptyFolder).not.toHaveBeenCalled();
      expect(
        (await queries.listPage({ authorId: userId, albumId })).items,
      ).toHaveLength(2);
      const albumPreview = await deleteAlbum.preview(userId, target);
      expect(albumPreview).toMatchObject({ postCount: 2, blockedReason: null });
      await deleteAlbum.remove(userId, target, albumPreview.version);
      expect(
        await sql`SELECT id FROM albums WHERE id = ${albumId}`,
      ).toHaveLength(0);
      expect(cloud.destroy).not.toHaveBeenCalled();
      expect(cloud.deleteEmptyFolder).not.toHaveBeenCalled();
      await cleanup.retryCleanup();
      await folders.retryCleanup();
      expect(cloud.deleteEmptyFolder).toHaveBeenCalledTimes(2);
      expect(cloud.deleteEmptyFolder).toHaveBeenCalledWith(
        `travel/album-author/${folder}`,
        credentials,
      );
      expect(cloud.deleteEmptyFolder).toHaveBeenCalledWith(
        `travel/development/${userId}/${folder}`,
        credentials,
      );

      await expect(places.listAlbums(userId, 'Thailand')).resolves.toEqual([
        expect.objectContaining({
          id: duplicateAlbum,
          slug: 'zimovka-26-27-2',
          postCount: 0,
        }),
      ]);
      await expect(
        queries.listPage({ authorId: userId, country: 'Thailand' }),
      ).resolves.toMatchObject({
        items: [expect.objectContaining({ title: 'Existing story' })],
      });
      await expect(
        publisher.publish(session, userId, input),
      ).rejects.toMatchObject({ status: 410 });
      await expect(
        publisher.publish(draft, userId, { uploadIds: [draftUpload] }),
      ).rejects.toMatchObject({ status: 409 });
      const jobs =
        await sql`SELECT public_id, resource_type FROM media_deletions WHERE author_user_id = ${userId}`;
      expect(jobs).toHaveLength(4);
      expect(jobs).toEqual(
        expect.arrayContaining([
          { public_id: reserved.params.public_id, resource_type: 'image' },
          { public_id: videoUpload.params.public_id, resource_type: 'video' },
        ]),
      );
      expect(cloud.destroy).toHaveBeenCalledWith(
        videoUpload.params.public_id,
        'video',
        credentials,
      );
      expect(cloud.destroy).not.toHaveBeenCalledWith(
        reserved.params.public_id,
        expect.anything(),
        expect.anything(),
      );
      expect(cloud.destroy).not.toHaveBeenCalledWith(
        duplicate.params.public_id,
        expect.anything(),
        expect.anything(),
      );

      const duplicateTarget = { kind: 'album', id: duplicateAlbum } as const;
      const duplicatePreview = await deleteAlbum.preview(
        userId,
        duplicateTarget,
      );
      await deleteAlbum.remove(
        userId,
        duplicateTarget,
        duplicatePreview.version,
      );
      const countryTarget = { kind: 'country', country: 'Таиланд' } as const;
      const countryPreview = await deleteAlbum.preview(userId, countryTarget);
      expect(countryPreview).toMatchObject({ albumCount: 0, postCount: 1 });
      cloud.deleteEmptyFolder.mockClear();
      await deleteAlbum.remove(userId, countryTarget, countryPreview.version);
      await cleanup.retryCleanup();
      await folders.retryCleanup();
      expect(cloud.deleteEmptyFolder).toHaveBeenCalledWith(
        'travel/album-author/TH',
        credentials,
      );
      expect(cloud.deleteEmptyFolder).toHaveBeenCalledWith(
        `travel/development/${userId}/TH`,
        credentials,
      );
    }, 30000);

    it('keeps a country with albums in the journal after its last post is deleted', async () => {
      await runVersionedMigrations(sql);
      const userId = randomUUID();
      const otherId = randomUUID();
      const postId = randomUUID();
      await sql`
        INSERT INTO users (id, username, password_hash, role)
        VALUES (${userId}, 'empty-album-owner', 'unused', 'AUTHOR'),
               (${otherId}, 'empty-album-other', 'unused', 'AUTHOR')
      `;
      await sql`
        INSERT INTO posts (id, user_id, media_type, media_url, country, city)
        VALUES (${postId}, ${userId}, 'STORY', '', 'Thailand', 'Pattaya')
      `;
      const places = new PlacesService({ client: sql } as unknown as DbService);
      const album = await places.createAlbum(userId, 'Thailand', 'Зимовка');
      expect(album.slug).toBe('zimovka');
      await expect(places.listPlaces(userId)).resolves.toMatchObject({
        countries: [{ country: 'Thailand', count: 1 }],
        totals: { posts: 1, stories: 1 },
      });

      await sql`DELETE FROM posts WHERE id = ${postId}`;

      const zeroStats = { posts: 0, photos: 0, videos: 0, stories: 0 };
      await expect(places.listPlaces(userId)).resolves.toEqual({
        countries: [
          {
            country: 'Thailand',
            aliases: ['Thailand', 'thailand', 'Таиланд', 'таиланд', 'TH', 'th'],
            count: 0,
            cities: [],
            stats: zeroStats,
          },
        ],
        totals: zeroStats,
      });
      await expect(places.listAlbums(userId, 'Thailand')).resolves.toEqual([
        { ...album, postCount: 0 },
      ]);
      await expect(
        places.createAlbum(userId, 'Thailand', 'Второй альбом'),
      ).resolves.toMatchObject({
        country: 'Thailand',
        title: 'Второй альбом',
      });
      await expect(places.listPlaces(otherId)).resolves.toEqual({
        countries: [],
        totals: zeroStats,
      });
      await expect(
        places.createAlbum(otherId, 'Thailand', 'Чужой альбом'),
      ).rejects.toThrow('Страна не найдена');
    });

    it('saves a first country for one author, opens albums before publication, and merges legacy aliases', async () => {
      const userId = randomUUID();
      const otherId = randomUUID();
      await sql`
        INSERT INTO users (id, username, password_hash, role)
        VALUES (${userId}, 'country-owner', 'unused', 'AUTHOR'),
               (${otherId}, 'country-other', 'unused', 'AUTHOR')
      `;
      const db = { client: sql } as unknown as DbService;
      const places = new PlacesService(db);
      await expect(places.listPlaces(userId)).resolves.toMatchObject({
        countries: [],
      });
      await expect(places.addCountry(userId, '   ')).rejects.toMatchObject({
        status: 400,
      });

      const japan = { country: 'Japan', label: 'Japan' };
      await expect(places.addCountry(userId, '  Japan  ')).resolves.toEqual(
        japan,
      );
      await expect(places.addCountry(userId, 'Япония')).resolves.toEqual(japan);
      await expect(places.listPlaces(userId)).resolves.toMatchObject({
        countries: [{ country: 'Japan', label: 'Japan', count: 0, cities: [] }],
      });
      await expect(
        places.createAlbum(otherId, 'Japan', 'Первый альбом'),
      ).rejects.toMatchObject({ status: 404 });
      await expect(places.addCountry(otherId, 'Япония')).resolves.toEqual({
        country: 'Japan',
        label: 'Япония',
      });
      const album = await places.createAlbum(userId, 'Япония', 'Первый альбом');
      await expect(places.listAlbums(userId, 'JP')).resolves.toEqual([
        { ...album, country: 'Japan', postCount: 0 },
      ]);
      const config = { get: () => 'test' } as unknown as ConfigService;
      const environment = new MediaEnvironmentService(config);
      const cleanup = {
        retryCleanup: jest.fn().mockResolvedValue(undefined),
      } as unknown as MediaCleanupService;
      const deletion = new DeletePostService(db, cleanup, environment);
      const folders = {
        queueForDeletion: jest.fn().mockResolvedValue(undefined),
        retryCleanup: jest.fn().mockResolvedValue(undefined),
      } as unknown as MediaFolderCleanupService;
      const journalDeletion = new JournalDeletionService(
        db,
        deletion,
        cleanup,
        environment,
        folders,
      );
      const target = { kind: 'album', id: album.id } as const;
      const preview = await journalDeletion.preview(userId, target);
      await journalDeletion.remove(userId, target, preview.version);
      await expect(places.listPlaces(userId)).resolves.toMatchObject({
        countries: [{ country: 'Japan', count: 0 }],
      });

      await sql`
        INSERT INTO posts (user_id, media_type, media_url, country, city)
        VALUES (${userId}, 'STORY', '', 'Thailand', 'Pattaya'),
               (${userId}, 'STORY', '', 'Таиланд', 'Pattaya')
      `;
      await expect(places.addCountry(userId, 'Таиланд')).resolves.toEqual({
        country: 'Thailand',
        label: 'Thailand',
      });
      const { countries } = await places.listPlaces(userId);
      expect(countries).toHaveLength(2);
      expect(countries).toContainEqual(
        expect.objectContaining({
          country: 'Thailand',
          label: 'Thailand',
          count: 2,
          cities: [expect.objectContaining({ city: 'Pattaya', count: 2 })],
        }),
      );
      const posts = new PostsQueryService(db);
      for (const country of ['Thailand', 'Таиланд', 'TH']) {
        const feed = await posts.listPage({
          authorId: userId,
          country,
          city: 'Pattaya',
        });
        expect(feed.items).toHaveLength(2);
      }

      const custom = { country: 'Northern Isles', label: 'Northern Isles' };
      await expect(
        places.addCountry(userId, 'Northern Isles'),
      ).resolves.toEqual(custom);
      await expect(
        places.addCountry(userId, 'northern isles'),
      ).resolves.toEqual(custom);
      await expect(
        places.createAlbum(userId, 'northern isles', 'Альбом'),
      ).resolves.toMatchObject({
        country: 'Northern Isles',
      });
      const withCustom = await places.listPlaces(userId);
      expect(withCustom.countries).toContainEqual({
        ...custom,
        count: 0,
        cities: [],
        stats: { posts: 0, photos: 0, videos: 0, stories: 0 },
      });
    });

    it('merges historical keys and cities while retaining stored album paths', async () => {
      const userId = randomUUID();
      const albumId = randomUUID();
      const folder = 'country-key-owner~test/FX/Archive';
      await sql`
        INSERT INTO users (id,username,password_hash,role)
        VALUES (${userId},'country-key-owner','unused','AUTHOR')
      `;
      await sql`
        INSERT INTO journal_countries (user_id,country_key,label)
        VALUES (${userId},'FR','France'), (${userId},'FX','Франция')
      `;
      await sql`
        INSERT INTO journal_cities (user_id,country_key,city_key,city)
        VALUES (${userId},'FR','paris','Paris'), (${userId},'FX','paris','PARIS'),
          (${userId},'FX','lyon','Lyon')
      `;
      await sql`
        INSERT INTO albums (id,user_id,country,title,folder_path)
        VALUES (${albumId},${userId},'ФрАнЦиЯ','Archive',${folder})
      `;
      await sql`
        INSERT INTO posts (user_id,media_type,media_url,country,title,album_id)
        VALUES (${userId},'STORY','','FR','First',NULL),
          (${userId},'STORY','','FX','Second',${albumId}),
          (${userId},'STORY','',${'\u00a0ФРАНЦИЯ\u00a0'},'Third',NULL)
      `;

      await sql`DELETE FROM schema_migrations WHERE version = '014_journal_country_keys'`;
      await runVersionedMigrations(sql);
      await runVersionedMigrations(sql);
      const db = { client: sql } as unknown as DbService;
      const places = new PlacesService(db);
      const posts = new PostsQueryService(db);
      await expect(places.addCountry(userId, 'FX')).resolves.toEqual({
        country: 'France',
        label: 'France',
      });
      await expect(
        places.addCity(userId, 'France', 'Nice'),
      ).resolves.toMatchObject({ city: 'Nice' });
      expect((await places.listPlaces(userId)).countries).toMatchObject([
        {
          country: 'France',
          count: 3,
          cities: ['Lyon', 'Nice', 'Paris'].map((city) => ({ city })),
        },
      ]);
      for (const country of ['France', 'Франция', 'FR', 'FX']) {
        await expect(places.listAlbums(userId, country)).resolves.toMatchObject(
          [{ id: albumId, postCount: 1 }],
        );
        const feed = await posts.listPage({ authorId: userId, country });
        expect(feed.items.map(({ title }) => title).sort()).toEqual([
          'First',
          'Second',
          'Third',
        ]);
      }
      expect(
        await sql`SELECT country_key FROM journal_countries WHERE user_id = ${userId}`,
      ).toEqual([{ country_key: 'FR' }]);
      expect(
        await sql`SELECT folder_path FROM albums WHERE id = ${albumId}`,
      ).toEqual([{ folder_path: folder }]);
    });

    it('deletes only the author’s country, rolls back protected media, and closes pending uploads', async () => {
      const userId = randomUUID();
      const otherId = randomUUID();
      const photoId = randomUUID();
      const directId = randomUUID();
      const outsideId = randomUUID();
      const foreignId = randomUUID();
      const sessionId = randomUUID();
      const uploadId = randomUUID();
      const albumSession = randomUUID();
      const albumUpload = randomUUID();
      const parentFolder = 'travel/remove-country-owner~test/FX';
      const albumFolder = parentFolder + '/Франция';
      const photo = `travel/test/${photoId}`;
      const protectedVideo = `legacy/${directId}`;
      const video = `travel/test/${directId}`;
      const draftAsset = `travel/test/${uploadId}`;
      const db = { client: sql } as unknown as DbService;
      const config = { get: () => 'test' } as unknown as ConfigService;
      const environment = new MediaEnvironmentService(config);
      const cloud = {
        getClientConfig: () => ({ cloudName: 'demo' }),
        destroy: jest.fn().mockResolvedValue(undefined),
        deleteEmptyFolder: jest.fn().mockResolvedValue(undefined),
      };
      const storage = cloud as unknown as CloudinaryService;
      const authorCloud = new AuthorCloudinaryService(db, config);
      const cleanup = new MediaCleanupService(
        db,
        storage,
        environment,
        authorCloud,
      );
      const folders = new MediaFolderCleanupService(
        db,
        storage,
        environment,
        authorCloud,
      );
      const deletion = new JournalDeletionService(
        db,
        new DeletePostService(db, cleanup, environment),
        cleanup,
        environment,
        folders,
      );
      const places = new PlacesService(db);
      await sql`
        INSERT INTO users (id, username, password_hash, role)
        VALUES (${userId}, 'remove-country-owner', 'unused', 'AUTHOR'),
               (${otherId}, 'remove-country-other', 'unused', 'AUTHOR')
      `;
      await places.addCountry(userId, 'Bahamas');
      const country = (name: string) =>
        ({ kind: 'country', country: name }) as const;
      const empty = await deletion.preview(userId, country('Bahamas'));
      expect(empty).toMatchObject({
        albumCount: 0,
        postCount: 0,
        blockedReason: null,
      });
      await deletion.remove(userId, country('Bahamas'), empty.version);
      await expect(
        deletion.preview(userId, country('Bahamas')),
      ).rejects.toMatchObject({ status: 404 });

      await places.addCountry(userId, 'France');
      await places.addCountry(userId, 'Portugal');
      await places.addCountry(otherId, 'France');
      await places.addCity(userId, 'France', 'Osaka');
      await places.addCity(userId, 'Portugal', 'Lisbon');
      await places.addCity(otherId, 'France', 'Kyoto');
      const album = await places.createAlbum(userId, 'FR', 'Франция');
      await sql`UPDATE albums SET folder_path = ${albumFolder.slice('travel/'.length)} WHERE id = ${album.id}`;
      const outside = await places.createAlbum(
        userId,
        'Portugal',
        'Соседний альбом',
      );
      await sql`
        INSERT INTO posts (id,user_id,media_type,media_url,cloudinary_public_id,country,city,album_id)
        VALUES (${photoId},${userId},'PHOTO','https://res.cloudinary.com/demo/image/upload/photo.png',${photo},'France',NULL,${album.id}),
               (${directId},${userId},'VIDEO','https://res.cloudinary.com/demo/video/upload/video.mp4',${protectedVideo},'ФРАНЦИЯ','Tokyo',NULL),
               (${outsideId},${userId},'STORY','',NULL,'Portugal',NULL,${outside.id}),
               (${foreignId},${otherId},'STORY','',NULL,'France',NULL,NULL)
      `;
      await sql`
        INSERT INTO media_sessions (id,user_id,environment,country,album_id,state)
        VALUES (${sessionId},${userId},'test','ФРАНЦИЯ',NULL,'OPEN'),
               (${albumSession},${userId},'test',NULL,${album.id},'PUBLISHED')
      `;
      await sql`
        INSERT INTO media_uploads (id,session_id,media_type,cloud_name,public_id,resource_type,declared_bytes,asset_folder)
        VALUES (${uploadId},${sessionId},'PHOTO','demo',${draftAsset},'image',10,${parentFolder}),
               (${albumUpload},${albumSession},'PHOTO','demo',${photo},'image',10,${albumFolder})
      `;
      await sql`
        INSERT INTO post_media (post_id,upload_id,position,media_type,media_url,cloudinary_public_id,cloud_name,resource_type)
        VALUES (${photoId},${albumUpload},0,'PHOTO','https://res.cloudinary.com/demo/image/upload/photo.png',${photo},'demo','image')
      `;

      const blocked = await deletion.preview(userId, country('Франция'));
      expect(blocked).toMatchObject({
        albumCount: 1,
        postCount: 2,
      });
      expect(blocked.blockedReason).toContain('Cloudinary');
      expect(cloud.destroy).not.toHaveBeenCalled();
      await expect(
        deletion.remove(userId, country('France'), blocked.version),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await sql`SELECT folder FROM media_folder_deletions WHERE user_id = ${userId}`,
      ).toHaveLength(0);
      await expect(deletion.preview(userId, country('FX'))).resolves.toEqual(
        blocked,
      );
      expect(
        await sql`SELECT state FROM media_sessions WHERE id = ${sessionId}`,
      ).toEqual([{ state: 'OPEN' }]);
      expect(
        await sql`SELECT id FROM media_deletions WHERE public_id IN (${photo},${draftAsset})`,
      ).toHaveLength(0);

      await sql`UPDATE posts SET cloudinary_public_id = ${video} WHERE id = ${directId}`;
      const reviewed = await deletion.preview(userId, country('FR'));
      expect(reviewed).toMatchObject({
        albumCount: 1,
        postCount: 2,
        blockedReason: null,
      });
      const replacementId = randomUUID();
      await sql`DELETE FROM posts WHERE id = ${directId}`;
      await sql`
        INSERT INTO posts (id,user_id,media_type,media_url,cloudinary_public_id,country,city)
        VALUES (${replacementId},${userId},'VIDEO','https://res.cloudinary.com/demo/video/upload/video.mp4',${video},'ФрАнЦиЯ','Tokyo')
      `;
      await expect(
        deletion.remove(userId, country('France'), reviewed.version),
      ).rejects.toThrow('Состав записей изменился');
      const latest = await deletion.preview(userId, country('France'));
      expect(latest).toMatchObject({
        albumCount: 1,
        postCount: 2,
        blockedReason: null,
      });
      expect(latest.version).not.toEqual(reviewed.version);
      await deletion.remove(userId, country('France'), latest.version);
      expect(cloud.destroy).not.toHaveBeenCalled();
      expect(cloud.deleteEmptyFolder).not.toHaveBeenCalled();
      await cleanup.retryCleanup();
      await folders.retryCleanup();
      expect(
        await sql`SELECT city FROM journal_cities WHERE user_id = ${userId}`,
      ).toEqual([{ city: 'Lisbon' }]);
      expect(
        await sql`SELECT city FROM journal_cities WHERE user_id = ${otherId}`,
      ).toEqual([{ city: 'Kyoto' }]);
      expect(
        (await places.listPlaces(userId)).countries.map(
          ({ country }) => country,
        ),
      ).toEqual(['Portugal']);
      await expect(
        deletion.preview(otherId, country('France')),
      ).resolves.toMatchObject({
        albumCount: 0,
        postCount: 1,
      });
      expect(await sql`SELECT id FROM albums WHERE id = ${outside.id}`).toEqual(
        [{ id: outside.id }],
      );
      expect(await sql`SELECT id FROM posts WHERE id = ${outsideId}`).toEqual([
        { id: outsideId },
      ]);
      expect(
        await sql`SELECT state FROM media_sessions WHERE id = ${sessionId}`,
      ).toEqual([{ state: 'CANCELLED' }]);
      expect(
        await sql`SELECT id FROM media_deletions WHERE public_id = ${draftAsset}`,
      ).toHaveLength(1);
      expect(cloud.destroy.mock.calls).toEqual(
        expect.arrayContaining([
          [photo, 'image', undefined],
          [video, 'video', undefined],
        ]),
      );
      expect(cloud.destroy).toHaveBeenCalledTimes(2);
      expect(cloud.deleteEmptyFolder.mock.calls).toEqual([
        [albumFolder, undefined],
        [parentFolder, undefined],
      ]);
      expect(
        await sql`SELECT folder FROM media_folder_deletions WHERE user_id = ${userId}`,
      ).toHaveLength(2);

      // Reusing the same folder before the final sweep must keep it in Cloudinary.
      await places.addCountry(userId, 'France');
      const reused = await places.createAlbum(userId, 'France', 'Франция');
      await sql`UPDATE albums SET folder_path = ${albumFolder.slice('travel/'.length)} WHERE id = ${reused.id}`;
      await sql`UPDATE media_folder_deletions SET next_attempt_at = now() WHERE user_id = ${userId}`;
      cloud.deleteEmptyFolder.mockClear();
      await folders.retryCleanup();
      expect(cloud.deleteEmptyFolder).not.toHaveBeenCalled();
    });

    it('removes a city and its media only within one author and country', async () => {
      await runVersionedMigrations(sql);
      const userId = randomUUID();
      const otherId = randomUUID();
      const db = { client: sql } as unknown as DbService;
      const config = { get: () => 'test' } as unknown as ConfigService;
      const environment = new MediaEnvironmentService(config);
      const cloud = {
        getClientConfig: () => ({ cloudName: 'demo' }),
        destroy: jest.fn().mockResolvedValue(undefined),
        deleteEmptyFolder: jest.fn().mockResolvedValue(undefined),
      };
      const storage = cloud as unknown as CloudinaryService;
      const authorCloud = new AuthorCloudinaryService(db, config);
      const cleanup = new MediaCleanupService(
        db,
        storage,
        environment,
        authorCloud,
      );
      const deletion = new JournalDeletionService(
        db,
        new DeletePostService(db, cleanup, environment),
        cleanup,
        environment,
        new MediaFolderCleanupService(db, storage, environment, authorCloud),
      );
      const places = new PlacesService(db);
      const queries = new PostsQueryService(db);
      const stories = new PostsService(
        db,
        storage,
        queries,
        new DeletePostService(db, cleanup, environment),
      );
      const media = new MediaSessionsService(
        db,
        storage,
        environment,
        cleanup,
        authorCloud,
      );
      const publisher = new PublishMediaPostService(db, media, cleanup);
      const photo = `travel/test/${randomUUID()}`;
      await sql`
        INSERT INTO users (id, username, password_hash, role)
        VALUES (${userId}, 'remove-city-owner', 'unused', 'AUTHOR'),
          (${otherId}, 'remove-city-other', 'unused', 'AUTHOR')
      `;
      await places.addCountry(userId, 'Japan');
      await places.addCity(userId, 'Japan', 'Osaka');
      await places.addCity(userId, 'Japan', 'Kobe');
      await places.addCountry(otherId, 'Japan');
      await places.addCity(otherId, 'Japan', 'Osaka');
      const album = await places.createAlbum(userId, 'Japan', 'Города');
      await sql`
        INSERT INTO posts (user_id, media_type, media_url, cloudinary_public_id, title, country, city, album_id)
        VALUES
          (${userId}, 'PHOTO', 'https://res.cloudinary.com/demo/image/upload/osaka.jpg', ${photo}, 'Фото Осаки', 'JP', ' Osaka ', ${album.id}),
          (${userId}, 'STORY', '', NULL, 'История Осаки', 'Япония', 'Osaka', NULL),
          (${userId}, 'STORY', '', NULL, 'Токио', 'Japan', 'Tokyo', ${album.id}),
          (${userId}, 'STORY', '', NULL, 'Вся Япония', 'Japan', NULL, NULL),
          (${userId}, 'STORY', '', NULL, 'Другая страна', 'Portugal', 'Osaka', NULL),
          (${userId}, 'STORY', '', NULL, 'Старый город', ' Регион из старой записи ', 'Legacy', NULL),
          (${otherId}, 'STORY', '', NULL, 'Другой автор', 'Japan', 'Osaka', NULL)
      `;
      const city = (country: string, city: string) =>
        ({ kind: 'city', country, city }) as const;
      await expect(
        deletion.preview(otherId, city('Japan', 'Kobe')),
      ).rejects.toMatchObject({ status: 404 });
      const osaka = await deletion.preview(userId, city('JP', 'Osaka'));
      const kobe = await deletion.preview(userId, city('Japan', 'Kobe'));
      expect(osaka).toMatchObject({ postCount: 2, blockedReason: null });
      await expect(
        deletion.remove(userId, city('JP', 'Osaka'), kobe.version),
      ).rejects.toMatchObject({ status: 409 });
      expect(cloud.destroy).not.toHaveBeenCalled();
      expect(
        await sql`SELECT 1 FROM journal_cities WHERE user_id = ${userId} AND city = 'Osaka'`,
      ).toHaveLength(1);
      expect(
        await sql`SELECT 1 FROM posts WHERE cloudinary_public_id = ${photo}`,
      ).toHaveLength(1);

      const session = randomUUID();
      const actor = { sub: userId, role: 'ADMIN' } as const;
      await media.open(session, actor, undefined, 'Japan');
      await deletion.remove(userId, city('Япония', 'Osaka'), osaka.version);
      const story = {
        userId,
        actorRole: 'AUTHOR',
        mediaType: 'STORY',
        title: 'Открытая история',
        text: 'Черновик',
      } as const;
      await expect(
        stories.create({ ...story, country: 'Japan', city: 'Osaka' }),
      ).rejects.toThrow('Город не найден в этой стране');
      await expect(
        publisher.publish(session, userId, {
          country: 'Japan',
          city: 'Osaka',
          uploadIds: [randomUUID()],
        }),
      ).rejects.toThrow('Город не найден в этой стране');
      await deletion.remove(userId, city('Japan', 'Kobe'), kobe.version);
      for (const order of ['asc', 'desc'] as const) {
        const feed = await queries.listPage({
          authorId: userId,
          country: 'Регион из старой записи',
          city: 'Legacy',
          order,
        });
        expect(feed.items.map(({ title }) => title)).toEqual(['Старый город']);
      }
      const legacy = city('Регион из старой записи', 'Legacy');
      const legacyPreview = await deletion.preview(userId, legacy);
      await deletion.remove(userId, legacy, legacyPreview.version);
      expect(await places.listAlbums(userId, 'Japan')).toEqual([
        expect.objectContaining({ id: album.id, postCount: 1 }),
      ]);
      const survivors = await sql<{ title: string }[]>`
        SELECT title FROM posts WHERE user_id IN (${userId}, ${otherId})
      `;
      expect(survivors.map(({ title }) => title).sort()).toEqual(
        ['Вся Япония', 'Другой автор', 'Другая страна', 'Токио'].sort(),
      );
      expect((await places.listPlaces(userId)).countries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            country: 'Japan',
            cities: [expect.objectContaining({ city: 'Tokyo' })],
          }),
          expect.objectContaining({
            country: 'Регион из старой записи',
            cities: [],
            count: 0,
          }),
        ]),
      );
      expect((await places.listPlaces(otherId)).countries[0].cities).toEqual([
        expect.objectContaining({ city: 'Osaka', count: 1 }),
      ]);
      expect(cloud.destroy).not.toHaveBeenCalled();
      await cleanup.retryCleanup();
      expect(cloud.destroy).toHaveBeenCalledTimes(1);
      expect(cloud.destroy).toHaveBeenCalledWith(photo, 'image', undefined);
      expect(cloud.deleteEmptyFolder).not.toHaveBeenCalled();

      await expect(
        stories.create({ ...story, country: 'Portugal', city: 'Osaka' }),
      ).resolves.toMatchObject({ country: 'Portugal', city: 'Osaka' });
      const country = { kind: 'country', country: 'Japan' } as const;
      const countryPreview = await deletion.preview(userId, country);
      expect(countryPreview).toMatchObject({ albumCount: 1, postCount: 2 });
      await deletion.remove(userId, country, countryPreview.version);
      await expect(
        stories.create({ ...story, country: 'Japan' }),
      ).rejects.toThrow('Страна не найдена в вашем журнале');
      await expect(
        media.open(randomUUID(), actor, undefined, 'Japan'),
      ).rejects.toThrow('Страна не найдена в вашем журнале');
      await expect(stories.create(story)).resolves.toMatchObject({
        country: null,
        city: null,
      });
    });
  },
);
