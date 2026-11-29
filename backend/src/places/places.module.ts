import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { PostsModule } from '../posts/posts.module';
import { JournalDeletionService } from './journal-deletion.service';
import { PlacesController } from './places.controller';
import { PlacesService } from './places.service';

@Module({
  imports: [PostsModule, MediaModule],
  controllers: [PlacesController],
  providers: [PlacesService, JournalDeletionService],
})
export class PlacesModule {}
