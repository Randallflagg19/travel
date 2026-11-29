import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { AuthRoles } from '../auth/auth-roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtUser } from '../auth/jwt-user.type';
import { JournalDeletionService } from './journal-deletion.service';
import { PlacesService } from './places.service';

function readCountry(value: unknown) {
  const country = typeof value === 'string' ? value.trim() : '';
  if (!country) throw new BadRequestException('Укажите страну');
  return country;
}

function readCity(value: unknown) {
  const city = typeof value === 'string' ? value.trim() : '';
  if (!city) throw new BadRequestException('Укажите город');
  return city;
}

function readDeletionVersion(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) {
    throw new BadRequestException('Откройте подтверждение удаления ещё раз.');
  }
  return value;
}

@Controller('places')
export class PlacesController {
  constructor(
    private readonly places: PlacesService,
    private readonly deletion: JournalDeletionService,
  ) {}

  /**
   * Public endpoint for frontend navigation:
   * returns list of countries/cities available in DB.
   */
  @Get()
  async list(
    @Query('authorId', new ParseUUIDPipe({ optional: true })) authorId?: string,
  ) {
    return await this.places.listPlaces(authorId);
  }

  @Post('countries')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  async addCountry(
    @CurrentUser() user: JwtUser,
    @Body() body: { name?: unknown },
  ) {
    const name = typeof body?.name === 'string' ? body.name : '';
    return { country: await this.places.addCountry(user.sub, name) };
  }

  @Post('cities')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  async addCity(
    @CurrentUser() user: JwtUser,
    @Body() body: { country?: unknown; name?: unknown },
  ) {
    const name = typeof body?.name === 'string' ? body.name : '';
    return this.places.addCity(user.sub, readCountry(body?.country), name);
  }

  @Get('cities/deletion')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  previewCityDeletion(
    @CurrentUser() user: JwtUser,
    @Query('country') country: unknown,
    @Query('city') city: unknown,
  ) {
    return this.deletion.preview(user.sub, {
      kind: 'city',
      country: readCountry(country),
      city: readCity(city),
    });
  }

  @Delete('cities')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  async deleteCity(
    @CurrentUser() user: JwtUser,
    @Query('country') country: unknown,
    @Query('city') city: unknown,
    @Query('version') version: unknown,
  ) {
    await this.deletion.remove(
      user.sub,
      {
        kind: 'city',
        country: readCountry(country),
        city: readCity(city),
      },
      readDeletionVersion(version),
    );
    return { ok: true };
  }

  @Get('countries/deletion')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  previewCountryDeletion(
    @CurrentUser() user: JwtUser,
    @Query('country') country: unknown,
  ) {
    return this.deletion.preview(user.sub, {
      kind: 'country',
      country: readCountry(country),
    });
  }

  @Delete('countries')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  async deleteCountry(
    @CurrentUser() user: JwtUser,
    @Query('country') country: unknown,
    @Query('version') version: unknown,
  ) {
    await this.deletion.remove(
      user.sub,
      {
        kind: 'country',
        country: readCountry(country),
      },
      readDeletionVersion(version),
    );
    return { ok: true };
  }

  @Get('albums')
  async listAlbums(
    @Query('authorId', new ParseUUIDPipe()) authorId: string,
    @Query('country') value: unknown,
  ) {
    const country = readCountry(value);
    return { albums: await this.places.listAlbums(authorId, country) };
  }

  @Post('albums')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  async createAlbum(
    @CurrentUser() user: JwtUser,
    @Body() body: { country?: unknown; title?: unknown },
  ) {
    const country =
      typeof body?.country === 'string' ? body.country.trim() : '';
    const title = typeof body?.title === 'string' ? body.title.trim() : '';

    if (!country || !title) {
      throw new BadRequestException('Укажите страну и название альбома');
    }

    return { album: await this.places.createAlbum(user.sub, country, title) };
  }

  @Get('albums/:id/deletion')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  previewAlbumDeletion(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtUser,
  ) {
    return this.deletion.preview(user.sub, { kind: 'album', id });
  }

  @Delete('albums/:id')
  @AuthRoles('AUTHOR', 'ADMIN', 'SUPERADMIN')
  async deleteAlbum(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtUser,
    @Query('version') version: unknown,
  ) {
    await this.deletion.remove(
      user.sub,
      { kind: 'album', id },
      readDeletionVersion(version),
    );
    return { ok: true };
  }
}
