import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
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
import { CommentRepliesPatchDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import { BrandAudienceDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.audience.dto';
import { BrandDocumentDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.document.dto';
import { EditorGrantDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/editor.grant.dto';
import {
  KIT_PART_MAX_BYTES,
  LOGO_KEYS,
  MAX_ELEMENTS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import {
  ASSET_PART_MAX_BYTES,
  CreateProductDto,
  MAX_ASSETS,
  ProductActiveDto,
  ProductDto,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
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

  @Get('/editors')
  async getEditors(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User
  ) {
    return this._brandHubService.getEditors(org.id, user.id);
  }

  // One grant change per call: the USER Role or one member
  @Put('/editors')
  @RequireLoadedOrg()
  async setEditorGrant(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: EditorGrantDto
  ) {
    return this._brandHubService.setEditorGrant(org.id, user.id, body);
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

  @Put('/audience')
  @RequireLoadedOrg()
  async saveAudience(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: BrandAudienceDto
  ) {
    return this._brandHubService.saveAudience(org.id, user.id, body);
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

  @Put('/comment-replies')
  @RequireLoadedOrg()
  async saveCommentReplies(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CommentRepliesPatchDto
  ) {
    return this._brandHubService.saveCommentReplies(org.id, user.id, body);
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

  @Get('/products')
  async getProducts(@GetOrgFromRequest() org: Organization) {
    return this._brandHubService.getProducts(org.id);
  }

  @Post('/products')
  @RequireLoadedOrg()
  async createProduct(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateProductDto
  ) {
    return this._brandHubService.createProduct(org.id, user.id, body);
  }

  @Put('/products/:id')
  @RequireLoadedOrg()
  async updateProduct(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ProductDto
  ) {
    return this._brandHubService.updateProduct(org.id, user.id, id, body);
  }

  @Patch('/products/:id/active')
  @RequireLoadedOrg()
  async setProductActive(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ProductActiveDto
  ) {
    return this._brandHubService.setProductActive(
      org.id,
      user.id,
      id,
      body.active
    );
  }

  @Delete('/products/:id')
  @RequireLoadedOrg()
  async deleteProduct(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._brandHubService.deleteProduct(org.id, user.id, id);
  }

  // One multipart request with any mix of assets: each part's field name is
  // its kind (reference or cutout), and each file succeeds or fails on its own
  @Post('/products/:id/assets')
  @RequireLoadedOrg()
  @UseInterceptors(
    AnyFilesInterceptor({
      limits: { fileSize: ASSET_PART_MAX_BYTES, files: MAX_ASSETS },
      // multer reads file names as latin1 unless told otherwise
      defParamCharset: 'utf8',
    })
  )
  async addProductAssets(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[]
  ) {
    return this._brandHubService.addProductAssets(
      org.id,
      user.id,
      id,
      files || []
    );
  }

  @Delete('/products/:id/assets/:fileId')
  @RequireLoadedOrg()
  async removeProductAsset(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Param('fileId') fileId: string
  ) {
    return this._brandHubService.removeProductAsset(
      org.id,
      user.id,
      id,
      fileId
    );
  }
}
