import { Global, Module } from '@nestjs/common';
import {
  PrismaRepository,
  PrismaService,
  PrismaTransaction,
} from './prisma.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { SubscriptionRepository } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.repository';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { MediaRepository } from '@gitroom/nestjs-libraries/database/prisma/media/media.repository';
import { NotificationsRepository } from '@gitroom/nestjs-libraries/database/prisma/notifications/notifications.repository';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { StripeService } from '@gitroom/nestjs-libraries/services/stripe.service';
import { PaymentService } from '@gitroom/nestjs-libraries/services/payment/payment.service';
import { PaymentProviderManager } from '@gitroom/nestjs-libraries/services/payment/payment.provider.manager';
import { RevenueCatProvider } from '@gitroom/nestjs-libraries/services/payment/providers/revenuecat.provider';
import { AttributionService } from '@gitroom/nestjs-libraries/services/attribution/attribution.service';
import { AttributionProviderManager } from '@gitroom/nestjs-libraries/services/attribution/attribution.provider.manager';
import { LeadJourneyProvider } from '@gitroom/nestjs-libraries/services/attribution/providers/leadjourney.provider';
import { ExtractContentService } from '@gitroom/nestjs-libraries/openai/extract.content.service';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import { DeepgramService } from '@gitroom/nestjs-libraries/deepgram/deepgram.service';
import { ClippingService } from '@gitroom/nestjs-libraries/database/prisma/clipping/clipping.service';
import { ClippingRepository } from '@gitroom/nestjs-libraries/database/prisma/clipping/clipping.repository';
import { AgenciesService } from '@gitroom/nestjs-libraries/database/prisma/agencies/agencies.service';
import { AgenciesRepository } from '@gitroom/nestjs-libraries/database/prisma/agencies/agencies.repository';
import { TrackService } from '@gitroom/nestjs-libraries/track/track.service';
import { ShortLinkService } from '@gitroom/nestjs-libraries/short-linking/short.link.service';
import { WebhooksRepository } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.repository';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';
import { SignatureRepository } from '@gitroom/nestjs-libraries/database/prisma/signatures/signature.repository';
import { SignatureService } from '@gitroom/nestjs-libraries/database/prisma/signatures/signature.service';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { CommentsNetworkService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.network.service';
import { CommentsAiService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.ai.service';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import { CommentsProcessorService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.processor.service';
import { CampaignsRepository } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.repository';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsSalesRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { ProspectRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.repository';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { SalesOutreachRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outreach.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesReplyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesPrivacyRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.repository';
import { SalesPrivacyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.service';
import { AdsDraftService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsMetricsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsLimitService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.limit.service';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import { AdsOrdersService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.orders.service';
import { AdsSourcesService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sources.service';
import { AdsTelegramClient } from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.repository';
import { AdsTelegramService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.service';
import { AdsAlertsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.alerts.service';
import { AdsProposalRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.repository';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { MetaAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/meta.ads.provider';
import { GoogleAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/google.ads.provider';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import { StripeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/stripe.sales.provider';
import { PagarmeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/pagarme.sales.provider';
import { MercadoPagoSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/mercadopago.sales.provider';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { AutopostRepository } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository';
import { AutopostService } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service';
import { SetsService } from '@gitroom/nestjs-libraries/database/prisma/sets/sets.service';
import { SetsRepository } from '@gitroom/nestjs-libraries/database/prisma/sets/sets.repository';
import { ThirdPartyRepository } from '@gitroom/nestjs-libraries/database/prisma/third-party/third-party.repository';
import { ThirdPartyService } from '@gitroom/nestjs-libraries/database/prisma/third-party/third-party.service';
import { AgentSettingsRepository } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.repository';
import { AgentSettingsService } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.service';
import { VideoManager } from '@gitroom/nestjs-libraries/videos/video.manager';
import { FalService } from '@gitroom/nestjs-libraries/openai/fal.service';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { AnnouncementsRepository } from '@gitroom/nestjs-libraries/database/prisma/announcements/announcements.repository';
import { AnnouncementsService } from '@gitroom/nestjs-libraries/database/prisma/announcements/announcements.service';
import { ErrorsRepository } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.repository';
import { ErrorsService } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.service';
import { AdminStatsRepository } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.repository';
import { AdminStatsService } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service';
import { ProspectSourceModule } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.module';
import { SalesChannelModule } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.module';

@Global()
@Module({
  imports: [ProspectSourceModule, SalesChannelModule],
  controllers: [],
  providers: [
    PrismaService,
    PrismaRepository,
    PrismaTransaction,
    UsersService,
    UsersRepository,
    OrganizationService,
    OrganizationRepository,
    SubscriptionService,
    SubscriptionRepository,
    NotificationService,
    NotificationsRepository,
    WebhooksRepository,
    WebhooksService,
    IntegrationService,
    IntegrationRepository,
    PostsService,
    PostsRepository,
    StripeService,
    PaymentService,
    PaymentProviderManager,
    RevenueCatProvider,
    AttributionService,
    AttributionProviderManager,
    LeadJourneyProvider,
    SignatureRepository,
    AutopostRepository,
    AutopostService,
    SignatureService,
    BrandHubRepository,
    CommentsRepository,
    CommentsNetworkService,
    CommentsAiService,
    CommentsProcessorService,
    CommentsService,
    CampaignsRepository,
    CampaignsService,
    AdsRepository,
    AdsService,
    ProspectRepository,
    SalesRepository,
    SalesOutreachRepository,
    SalesPrivacyRepository,
    ProspectService,
    SalesService,
    SalesMailboxService,
    SalesSequenceService,
    SalesOutboxService,
    SalesReplyService,
    SalesPrivacyService,
    AdsDraftService,
    AdsAccountsRepository,
    AdsMetricsRepository,
    AdsSalesRepository,
    AdsAccountsService,
    AdsSyncService,
    AdsMetricsService,
    AdsLimitService,
    AdsRoasService,
    AdsOrdersService,
    AdsSourcesService,
    AdsTelegramClient,
    AdsTelegramRepository,
    AdsTelegramService,
    AdsAlertsService,
    AdsProposalRepository,
    AdsProposalService,
    AdsProviderManager,
    MetaAdsProvider,
    GoogleAdsProvider,
    AdsSalesProviderManager,
    StripeSalesProvider,
    PagarmeSalesProvider,
    MercadoPagoSalesProvider,
    BrandHubService,
    BrandContextService,
    MediaService,
    MediaRepository,
    AgenciesService,
    AgenciesRepository,
    IntegrationManager,
    RefreshIntegrationService,
    ExtractContentService,
    OpenaiService,
    DeepgramService,
    ClippingService,
    ClippingRepository,
    FalService,
    EmailService,
    EncryptionService,
    TrackService,
    ShortLinkService,
    SetsService,
    SetsRepository,
    ThirdPartyRepository,
    ThirdPartyService,
    AgentSettingsRepository,
    AgentSettingsService,
    OAuthRepository,
    OAuthService,
    VideoManager,
    AnnouncementsRepository,
    AnnouncementsService,
    ErrorsRepository,
    ErrorsService,
    AdminStatsRepository,
    AdminStatsService,
  ],
  get exports() {
    return [...this.providers, ProspectSourceModule, SalesChannelModule];
  },
})
export class DatabaseModule {}
