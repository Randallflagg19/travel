import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { DbService } from '../db/db.service';
import { MediaCleanupService } from './media-cleanup.service';
import { MediaFolderCleanupService } from './media-folder-cleanup.service';

@Injectable()
export class MediaCleanupWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MediaCleanupWorker.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly db: DbService,
    private readonly cleanup: MediaCleanupService,
    private readonly folders: MediaFolderCleanupService,
  ) {}

  onApplicationBootstrap() {
    if (!this.db.client) return;
    const run = () => {
      void this.cleanup
        .retryCleanup()
        .then(() => this.folders.retryCleanup())
        .catch(() =>
          this.logger.warn('Media cleanup failed; it will retry automatically'),
        );
    };
    this.timer = setInterval(run, 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
}
