import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { BrandDocumentDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.document.dto';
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
}
