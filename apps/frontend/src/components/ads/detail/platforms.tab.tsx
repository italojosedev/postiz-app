'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCampaignView,
  AdDeployedText,
  AdDeploymentView,
  AdPlatform,
  AdSyncErrorReason,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  turnsOff,
} from '@gitroom/frontend/components/ads/ads.format';
import {
  PlatformIcons,
  useObjectiveLabels,
} from '@gitroom/frontend/components/ads/list/ads.table';
import {
  platformName,
  trackingLink,
} from '@gitroom/frontend/components/ads/form/form.aside';

const red = 'text-[#f97066]';
const amber = 'text-[#ffac30]';
const green = 'text-[#32d583]';

const textKinds: AdDeployedText['kind'][] = [
  'HEADLINE',
  'DESCRIPTION',
  'KEYWORD',
];

// The platforms' own names for what runs, as the sync stores them; one not
// listed is shown as it is
export const useNativeTypeLabels = (): Record<string, string> => {
  const t = useT();
  return {
    OUTCOME_SALES: t('ads_native_sales', 'Sales (OUTCOME_SALES)'),
    OUTCOME_LEADS: t('ads_native_leads', 'Leads (OUTCOME_LEADS)'),
    OUTCOME_TRAFFIC: t('ads_native_traffic', 'Traffic (OUTCOME_TRAFFIC)'),
    OUTCOME_AWARENESS: t(
      'ads_native_awareness',
      'Awareness (OUTCOME_AWARENESS)'
    ),
    SEARCH: t('ads_native_search', 'Search'),
  };
};

export const useSyncErrorLabels = (): Record<AdSyncErrorReason, string> => {
  const t = useT();
  return {
    ACCOUNT_EXPIRED: t(
      'ads_sync_error_expired',
      'The access to the account expired'
    ),
    NOT_ENOUGH_TEXT: t(
      'ads_sync_error_text',
      "Not enough texts fit the platform's limits"
    ),
    NO_ASSET: t(
      'ads_sync_error_asset',
      'No image or video the platform accepts'
    ),
    REJECTED: t('ads_sync_error_rejected', 'The platform refused the ads'),
    RATE_LIMITED: t(
      'ads_sync_error_rate',
      'The platform asked to wait, it will try again'
    ),
    ERROR: t('ads_sync_error', 'Something went wrong on the platform'),
  };
};

// After a Pause or an End (off) the sync turns the platform off: until it
// is done it is not "In sync", and a failure is one to turn it off
const SyncBadge: FC<{
  deployment: AdDeploymentView;
  leftOut: number;
  off: boolean;
}> = ({ deployment, leftOut, off }) => {
  const t = useT();
  const errors = useSyncErrorLabels();
  const { account, syncStatus, syncError } = deployment;
  const reason = errors[syncError as AdSyncErrorReason] || errors.ERROR;

  if (account.status === 'EXPIRED') {
    return (
      <span className={`flex items-center gap-[8px] text-[13px] ${amber}`}>
        {t('ads_access_expired', 'Access expired')}
        <Link href="/ads/connections" className="text-newTextColor underline">
          {t('ads_reconnect', 'Reconnect')}
        </Link>
      </span>
    );
  }
  if (syncStatus === 'PENDING') {
    return (
      <span className="text-[13px] text-textItemBlur">
        {off
          ? t('ads_platform_turning_off', 'Turning off…')
          : t('ads_platform_starting', 'Starting…')}
      </span>
    );
  }
  if (syncStatus === 'FAILED') {
    return (
      <span className={`text-[13px] ${red}`}>
        {off
          ? t('ads_platform_not_off', 'Could not turn off: {{reason}}', {
              reason,
            })
          : t('ads_platform_failed', 'Failed: {{reason}}', { reason })}
      </span>
    );
  }
  return leftOut ? (
    <span className={`text-[13px] ${amber}`}>
      {t('ads_platform_left_out', '{{n}} left out', { n: leftOut })}
    </span>
  ) : (
    <span className={`text-[13px] ${green}`}>
      {t('ads_platform_in_sync', 'In sync')}
    </span>
  );
};

const Row: FC<{ label: string; value: ReactNode }> = ({ label, value }) => (
  <div className="flex items-start justify-between gap-[12px] text-[13px]">
    <span className="text-textItemBlur">{label}</span>
    <span className="text-end">{value}</span>
  </div>
);

// One level of what was created on the platform: campaign, ad set, ads
const Level: FC<{
  label: string;
  title: string;
  nested?: boolean;
  children?: ReactNode;
}> = ({ label, title, nested, children }) => (
  <div
    className={clsx(
      'flex flex-col gap-[6px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px]',
      nested && 'ms-[12px] md:ms-[22px]'
    )}
  >
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b className="text-[14px] font-semibold">{title}</b>
    {children}
  </div>
);

const TextRow: FC<{ text: AdDeployedText; platform: string }> = ({
  text,
  platform,
}) => {
  const t = useT();
  const leftOut = !text.sent;
  return (
    <div
      data-left-out={leftOut}
      className={clsx(
        'flex items-center justify-between gap-[12px] rounded-[8px] border px-[12px] py-[8px] text-[13px]',
        leftOut ? 'border-[#f97066]' : 'border-newTableBorder'
      )}
    >
      <span className="flex min-w-0 flex-col">
        <span className="break-words">{text.text}</span>
        {leftOut && (
          <small className={`text-[12px] ${red}`}>
            {text.reason === 'TOO_LONG'
              ? t(
                  'ads_text_too_long',
                  '{{n}} characters too long. Not sent to {{platform}}.',
                  { n: text.text.length - text.max, platform }
                )
              : t(
                  'ads_text_not_allowed',
                  'Not allowed by the platform. Not sent.'
                )}
          </small>
        )}
      </span>
      <code
        className={clsx(
          'shrink-0 font-mono text-[12px]',
          leftOut ? red : 'text-textItemBlur'
        )}
      >
        {`${text.text.length}/${text.max}`}
      </code>
    </div>
  );
};

const TextLists: FC<{ texts: AdDeployedText[]; platform: string }> = ({
  texts,
  platform,
}) => {
  const t = useT();
  const title = (kind: AdDeployedText['kind'], max: number) =>
    ({
      HEADLINE: t(
        'ads_texts_headlines',
        'Headlines, {{max}} characters at most',
        { max }
      ),
      DESCRIPTION: t(
        'ads_texts_descriptions',
        'Descriptions, {{max}} characters at most',
        { max }
      ),
      KEYWORD: t('ads_texts_keywords', 'Keywords, {{max}} characters at most', {
        max,
      }),
    }[kind]);
  return (
    <>
      {textKinds.map((kind) => {
        const list = texts.filter((text) => text.kind === kind);
        if (!list.length) {
          return null;
        }
        return (
          <div key={kind} className="flex flex-col gap-[8px]">
            <span className="text-[12px] text-textItemBlur">
              {title(kind, list[0].max)}
            </span>
            {list.map((text, index) => (
              <TextRow
                key={`${kind}-${index}`}
                text={text}
                platform={platform}
              />
            ))}
          </div>
        );
      })}
    </>
  );
};

const Card: FC<{
  platform: AdPlatform;
  subtitle?: string;
  badge?: ReactNode;
  dashed?: boolean;
  children?: ReactNode;
}> = ({ platform, subtitle, badge, dashed, children }) => (
  <div
    data-testid={`platform-card-${platform}`}
    data-dashed={!!dashed}
    className={clsx(
      'flex flex-col rounded-[12px] border border-newTableBorder bg-newBgColorInner',
      dashed && 'border-dashed'
    )}
  >
    <div
      className={clsx(
        'flex items-center gap-[12px] px-[16px] py-[14px] md:px-[20px]',
        !!children && 'border-b border-newTableBorder'
      )}
    >
      <PlatformIcons platforms={[platform]} />
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-[15px] font-semibold">{platformName(platform)}</b>
        {subtitle && (
          <small className="text-[12px] text-textItemBlur">{subtitle}</small>
        )}
      </span>
      {badge}
    </div>
    {children && (
      <div className="flex flex-col gap-[12px] px-[16px] py-[14px] md:px-[20px]">
        {children}
      </div>
    )}
  </div>
);

const DeploymentCard: FC<{
  campaign: AdCampaignView;
  deployment: AdDeploymentView;
  mobile?: boolean;
}> = ({ campaign, deployment, mobile }) => {
  const t = useT();
  const objectives = useObjectiveLabels();
  const nativeTypes = useNativeTypeLabels();
  const { platform, texts, interests, nativeType } = deployment;
  const name = platformName(platform);
  const money = (cents: number, whole = false) =>
    formatAdMoney(cents, campaign.currency, { whole });
  const leftOut = texts.filter(({ sent }) => !sent).length;

  const objective = [
    campaign.objective ? objectives[campaign.objective] : '',
    nativeType ? nativeTypes[nativeType] || nativeType : '',
  ]
    .filter(Boolean)
    .join(' → ');

  const { ageMin, ageMax } = campaign.audience;
  const ages =
    ageMin !== null && ageMax !== null
      ? t('ads_ages_range', '{{from}} to {{to}}', { from: ageMin, to: ageMax })
      : '';
  const labels = campaign.audience.interests.map(({ label }) => label);
  const found = interests.filter(({ ids }) => ids.length);
  const missing = interests.filter(({ ids }) => !ids.length);

  // Each ad is a variant that runs: copy and asset on, nothing waiting
  const live = (
    id: string,
    list: { id: string; enabled: boolean; pending: boolean }[]
  ) => list.some((item) => item.id === id && item.enabled && !item.pending);
  const codes = campaign.variants
    .filter(
      ({ copyId, assetId }) =>
        live(copyId, campaign.copies) && live(assetId, campaign.assets)
    )
    .map(({ code }) => code);

  const body = () => {
    if (!nativeType && !texts.length) {
      return deployment.syncStatus === 'PENDING' ? (
        <span className="text-[13px] text-textItemBlur">
          {t('ads_platform_waiting', 'Shown once {{platform}} answers.', {
            platform: name,
          })}
        </span>
      ) : null;
    }
    // A platform that writes its own texts runs them, not the variants
    if (texts.length) {
      return (
        <>
          <Row
            label={t('ads_platform_campaign_type', 'Campaign type')}
            value={objective}
          />
          <TextLists texts={texts} platform={name} />
          {campaign.assets.length > 0 && (
            <span className="text-[12px] text-textItemBlur">
              {t(
                'ads_platform_text_only',
                '{{platform}} runs text only. Images and videos are not sent.',
                { platform: name }
              )}
            </span>
          )}
        </>
      );
    }
    return (
      <div className="flex flex-col gap-[10px]">
        <Level
          label={t('ads_platform_campaign', 'Campaign')}
          title={campaign.name}
        >
          <Row label={t('ads_objective', 'Objective')} value={objective} />
        </Level>
        <Level
          nested
          label={t('ads_platform_ad_set', 'Ad set')}
          title={
            [
              ages &&
                t('ads_audience_ages', 'Ages {{from}} to {{to}}', {
                  from: ageMin,
                  to: ageMax,
                }),
              labels.join(', '),
            ]
              .filter(Boolean)
              .join(', ') ||
            t('ads_audience_empty', 'Everyone the platform reaches.')
          }
        >
          <Row
            label={t('ads_platform_budget', 'Budget')}
            value={t('ads_platform_per_day', '{{amount}} per day', {
              amount: money(deployment.dailyBudgetCents),
            })}
          />
          {!mobile && !!ages && (
            <Row label={t('ads_platform_age', 'Age')} value={ages} />
          )}
          {!!found.length && (
            <Row
              label={t('ads_platform_interests', 'Interests')}
              value={t(
                'ads_platform_interests_found',
                '{{labels}} → {{n}} {{platform}} interests',
                {
                  labels: found.map(({ label }) => label).join(', '),
                  n: found.length,
                  platform: name,
                }
              )}
            />
          )}
          {!!missing.length && (
            <span className={`text-[12px] ${amber}`}>
              {t(
                'ads_platform_interests_missing',
                'Not found on {{platform}}: {{labels}}',
                {
                  platform: name,
                  labels: missing.map(({ label }) => label).join(', '),
                }
              )}
            </span>
          )}
        </Level>
        <div className="ms-[12px] md:ms-[22px]">
          <Level
            nested
            label={t('ads_platform_ads', 'Ads')}
            title={t('ads_platform_ads_count', '{{n}} ads, one per variant', {
              n: codes.length,
            })}
          >
            <span className="flex flex-wrap gap-[6px]">
              {codes.map((code) => (
                <code
                  key={code}
                  data-testid="variant-chip"
                  className="rounded-[4px] bg-btnSimple px-[6px] py-[2px] font-mono text-[12px]"
                >
                  {code}
                </code>
              ))}
            </span>
          </Level>
        </div>
      </div>
    );
  };

  return (
    <Card
      platform={platform}
      subtitle={t(
        'ads_platform_share',
        '{{amount}} of the {{total}} daily budget',
        {
          amount: money(deployment.dailyBudgetCents, true),
          total: money(campaign.dailyBudgetCents, true),
        }
      )}
      badge={
        <SyncBadge
          deployment={deployment}
          leftOut={leftOut}
          off={turnsOff(campaign.status)}
        />
      }
    >
      {body()}
    </Card>
  );
};

const TrackingLinks: FC<{ campaign: AdCampaignView; mobile?: boolean }> = ({
  campaign,
  mobile,
}) => {
  const t = useT();
  const code = campaign.variants[0]?.code;
  if (!code) {
    return null;
  }
  return (
    <div className="flex flex-col rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="flex flex-col border-b border-newTableBorder px-[16px] py-[14px] md:px-[20px]">
        <b className="text-[15px] font-semibold">
          {t('ads_tracking_links', 'Tracking links')}
        </b>
        <small className="text-[12px] text-textItemBlur">
          {t(
            'ads_tracking_links_note',
            'Added to every link before it is sent, so each sale can be traced to the platform, the campaign and the variant.'
          )}
        </small>
      </div>
      <div className="flex flex-col gap-[10px] px-[16px] py-[14px] md:px-[20px]">
        {!mobile && (
          <Row
            label={t('ads_landing_page', 'Landing page')}
            value={
              <code className="font-mono text-[12px]">
                {campaign.landingUrl}
              </code>
            }
          />
        )}
        {campaign.platforms.map((platform) => {
          const url = trackingLink(
            campaign.landingUrl,
            campaign.trackingKey,
            platform,
            campaign.id,
            code
          );
          return (
            <div
              key={platform}
              className="flex items-center gap-[12px] rounded-[8px] border border-newTableBorder px-[12px] py-[10px]"
            >
              <PlatformIcons platforms={[platform]} />
              <code
                data-testid="tracking-link"
                className="min-w-0 break-all font-mono text-[12px]"
              >
                {url.slice(0, campaign.landingUrl.length)}
                <span className="text-ai">
                  {url.slice(campaign.landingUrl.length)}
                </span>
              </code>
            </div>
          );
        })}
        <small className="text-[12px] text-textItemBlur">
          {t(
            'ads_tracking_links_variant',
            'Shown for variant {{code}}. The last part changes for each of the {{n}} variants.',
            { code, n: campaign.variants.length }
          )}
        </small>
      </div>
    </div>
  );
};

// #3 / #29: how the one campaign was translated for each platform. Read-only;
// what is shown comes from the deployments the sync wrote
export const PlatformsTab: FC<{
  campaign: AdCampaignView;
  mobile?: boolean;
}> = ({ campaign, mobile }) => {
  const t = useT();
  const deployments = campaign.deployments || [];
  const started = deployments.length > 0;
  const platforms = [
    ...new Set([
      ...campaign.platforms,
      ...deployments.map(({ platform }) => platform),
    ]),
  ];

  return (
    <div data-testid="platforms-tab" className="flex flex-col gap-[16px]">
      <div className="grid items-start gap-[16px] xl:grid-cols-2">
        {platforms.map((platform) => {
          const deployment = deployments.find(
            (item) => item.platform === platform
          );
          if (deployment) {
            return (
              <DeploymentCard
                key={platform}
                campaign={campaign}
                deployment={deployment}
                mobile={mobile}
              />
            );
          }
          const connected = (campaign.connectedPlatforms || []).includes(
            platform
          );
          return (
            <Card
              key={platform}
              platform={platform}
              dashed
              subtitle={
                // Start runs an APPROVED campaign on every connected
                // platform; one started already keeps its platforms
                connected && (campaign.status === 'APPROVED' || !started)
                  ? t(
                      'ads_platform_not_started',
                      'Runs here once someone presses Start.'
                    )
                  : connected
                  ? t(
                      'ads_platform_not_part',
                      'Not part of this campaign. It was started before this account was connected.'
                    )
                  : t(
                      'ads_platform_not_connected',
                      '{{platform}} is not connected for {{org}}',
                      {
                        platform: platformName(platform),
                        org: campaign.organization.name,
                      }
                    )
              }
              badge={
                !connected && (
                  <Link
                    href="/ads/connections"
                    className="text-[13px] text-newTextColor underline"
                  >
                    {t('ads_platform_connect', 'Connect')}
                  </Link>
                )
              }
            />
          );
        })}
      </div>
      <TrackingLinks campaign={campaign} mobile={mobile} />
    </div>
  );
};
