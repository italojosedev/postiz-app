import {
  Body,
  Controller,
  Get,
  Put,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { BrandDocumentDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.document.dto';
import {
  KIT_PART_MAX_BYTES,
  LOGO_KEYS,
  MAX_ELEMENTS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import { RequireLoadedOrg } from '@gitroom/backend/services/auth/loaded.org.guard';

@ApiTags('Brand Hub')
@Controller('/brand-hub')
export class BrandHubController {
  constructor(
    private _brandHubService: BrandHubService,
    private _brandContextService: BrandContextService
  ) {}

  @Get('/')
  async getBrandDna(@GetOrgFromRequest() org: Organization) {
    return this._brandHubService.getBrandDna(org.id);
  }

  @Get('/permissions')
  async getPermissions(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User
  ) {
    return this._brandHubService.getPermissions(org.id, user.id);
  }

  @Get('/export')
  @RequireLoadedOrg()
  async getExport(@GetOrgFromRequest() org: Organization) {
    return this._brandContextService.getExportPayload(org.id);
  }

  @Put('/brand-voice')
  @RequireLoadedOrg()
  async saveBrandVoice(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: BrandDocumentDto
  ) {
    return this._brandHubService.saveBrandVoice(org.id, user.id, body.markdown);
  }

  @Put('/positioning')
  @RequireLoadedOrg()
  async savePositioning(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: BrandDocumentDto
  ) {
    return this._brandHubService.savePositioning(
      org.id,
      user.id,
      body.markdown
    );
  }

  // One multipart request: a JSON kit field plus one SVG part per changed
  // Logo Slot (logos.{key}) or Graphic Element (elements.{index}). Parts stay
  // in memory, they never go through the upload provider or the Media table
  @Put('/visual-identity')
  @RequireLoadedOrg()
  @UseInterceptors(
    AnyFilesInterceptor({
      limits: {
        fileSize: KIT_PART_MAX_BYTES,
        files: LOGO_KEYS.length + MAX_ELEMENTS,
      },
      // multer reads file names as latin1 unless told otherwise
      defParamCharset: 'utf8',
    })
  )
  async saveVisualIdentity(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body('kit') kit: string,
    @UploadedFiles() files: Express.Multer.File[]
  ) {
    return this._brandHubService.saveVisualIdentity(
      org.id,
      user.id,
      kit,
      files || []
    );
  }
}
