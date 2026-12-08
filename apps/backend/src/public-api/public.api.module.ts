import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { StripeService } from '@gitroom/nestjs-libraries/services/stripe.service';
import { PoliciesGuard } from '@gitroom/backend/services/auth/permissions/permissions.guard';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { UploadModule } from '@gitroom/nestjs-libraries/upload/upload.module';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import { ExtractContentService } from '@gitroom/nestjs-libraries/openai/extract.content.service';
import { CodesService } from '@gitroom/nestjs-libraries/services/codes.service';
import { PublicIntegrationsController } from '@gitroom/backend/public-api/routes/v1/public.integrations.controller';
import { PublicCampaignsController } from '@gitroom/backend/public-api/routes/v1/public.campaigns.controller';
import { PublicAdsController } from '@gitroom/backend/public-api/routes/v1/public.ads.controller';
import { PublicContextController } from '@gitroom/backend/public-api/routes/v1/public.context.controller';
import { PublicAuthMiddleware } from '@gitroom/backend/services/auth/public.auth.middleware';
import { RefuseTenantOverrideMiddleware } from '@gitroom/backend/services/auth/refuse.tenant.override.middleware';
import { SuperAdminGuard } from '@gitroom/backend/services/auth/super.admin.guard';

const authenticatedController = [PublicIntegrationsController];
@Module({
  imports: [UploadModule],
  controllers: process.env.MCP_ONLY
    ? []
    : [
        ...authenticatedController,
        PublicCampaignsController,
        PublicAdsController,
        PublicContextController,
      ],
  providers: [
    AuthService,
    StripeService,
    OpenaiService,
    ExtractContentService,
    PoliciesGuard,
    PermissionsService,
    CodesService,
    IntegrationManager,
    SuperAdminGuard,
  ],
  get exports() {
    return [...this.imports, ...this.providers];
  },
})
export class PublicApiModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(PublicAuthMiddleware).forRoutes(...authenticatedController);
    // The render worker contract never accepts an Organization override
    consumer
      .apply(RefuseTenantOverrideMiddleware, PublicAuthMiddleware)
      .forRoutes(PublicCampaignsController, PublicAdsController);
    // The context export never accepts an Organization override
    consumer
      .apply(RefuseTenantOverrideMiddleware, PublicAuthMiddleware)
      .forRoutes(PublicContextController);
  }
}
