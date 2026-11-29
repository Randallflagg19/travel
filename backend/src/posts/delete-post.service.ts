import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Sql } from 'postgres';
import { DbService } from '../db/db.service';
import type { JwtUser } from '../auth/jwt-user.type';
import {
  MediaCleanupService,
  type PostMediaResource,
} from '../media/media-cleanup.service';
import { MediaEnvironmentService } from '../media/media-environment.service';

@Injectable()
export class DeletePostService {
  private readonly logger = new Logger(DeletePostService.name);

  constructor(
    private readonly db: DbService,
    private readonly cleanup: MediaCleanupService,
    private readonly environment: MediaEnvironmentService,
  ) {}

  private sql(): Sql {
    if (!this.db.client)
      throw new BadRequestException('Database is not configured');
    return this.db.client;
  }

  async deletePost(id: string, actor?: JwtUser) {
    this.environment.current();
    const sql = this.sql();
    await sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await this.deletePostInTransaction(tx, id, actor);
    });
    await this.flushCleanup();
    return { pendingMediaDeletions: await this.cleanup.pendingCount() };
  }

  async deletePostInTransaction(tx: Sql, id: string, actor?: JwtUser) {
    const [post] = await tx<{ user_id: string }[]>`
      SELECT user_id FROM posts WHERE id = ${id}::uuid FOR UPDATE
    `;
    if (!post) return;
    if (actor?.role === 'AUTHOR' && actor.sub !== post.user_id)
      throw new ForbiddenException('You can only delete your own post');
    const resources = await this.resourcesForPosts(tx, [id]);
    for (const resource of resources) {
      await this.cleanup.queueResource(tx, resource);
    }
    await tx`DELETE FROM posts WHERE id = ${id}::uuid`;
  }

  resourcesForPosts(sql: Sql, postIds: string[]) {
    const ids = sql.array(postIds);
    return sql<PostMediaResource[]>`
      SELECT m.cloud_name, m.cloudinary_public_id AS public_id,
        m.resource_type, m.media_url, u.author_user_id
      FROM post_media m LEFT JOIN media_uploads u ON u.id = m.upload_id
      WHERE m.post_id = ANY(${ids}::uuid[]) AND m.cloudinary_public_id IS NOT NULL
      UNION ALL
      SELECT NULL, p.cloudinary_public_id,
        CASE WHEN p.media_type = 'PHOTO' THEN 'image' ELSE 'video' END, p.media_url, NULL
      FROM posts p
      WHERE p.id = ANY(${ids}::uuid[]) AND p.cloudinary_public_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM post_media m
          WHERE m.post_id = p.id AND m.cloudinary_public_id = p.cloudinary_public_id
        )
    `;
  }

  async flushCleanup() {
    await this.cleanup
      .retryCleanup()
      .catch(() =>
        this.logger.warn('Deletion is queued; immediate media cleanup failed'),
      );
  }
}
