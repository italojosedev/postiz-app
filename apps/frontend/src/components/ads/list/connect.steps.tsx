'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdAccountView,
  AdPlatform,
  AdSalesSourceView,
  useAdAccounts,
  useAdLeadSources,
  useAdPlatforms,
  useAdSalesGateways,
  useAdSalesSources,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import {
  SourceIcon,
  StatusDot,
  useStartConnect,
} from '@gitroom/frontend/components/ads/connections/connect.menu';
import { useConnectSource } from '@gitroom/frontend/components/ads/connections/connect.source.dialog';
import { LeadIcon } from '@gitroom/frontend/components/ads/connections/lead.sources';

// C3-14: an organization of the list has no ad account or no sales source.
// False until both lists are loaded
export const missingConnection = (
  orgIds: string[],
  accounts: AdAccountView[] | undefined,
  sources: AdSalesSourceView[] | undefined
) =>
  !!accounts &&
  !!sources &&
  orgIds.some(
    (id) =>
      !accounts.some(({ organization }) => organization.id === id) ||
      !sources.some(({ organization }) => organization.id === id)
  );

const buttonClass =
  'h-[44px] w-full rounded-[8px] bg-btnPrimary px-[16px] text-[14px] font-semibold text-white disabled:opacity-50';

const StepTitle: FC<{ n: number; title: string; children?: ReactNode }> = ({
  n,
  title,
  children,
}) => (
  <div className="flex flex-wrap items-center gap-[10px]">
    <span className="flex h-[24px] w-[24px] items-center justify-center rounded-full bg-newColColor text-[12px]">
      {n}
    </span>
    <b className="text-[16px] font-semibold">{title}</b>
    {children}
  </div>
);

// Connected with its names once done, the connect button before
const Card: FC<{
  testId: string;
  icon: ReactNode;
  name: string;
  note?: string;
  done: string[];
  action: ReactNode;
}> = ({ testId, icon, name, note, done, action }) => {
  const t = useT();
  return (
    <div
      data-testid={testId}
      className="flex flex-1 flex-col gap-[12px] rounded-[12px] border border-newTableBorder p-[16px]"
    >
      <span className="flex items-center gap-[10px]">
        {icon}
        <b className="text-[15px] font-semibold">{name}</b>
      </span>
      {note && <span className="text-[13px] text-textItemBlur">{note}</span>}
      {done.length ? (
        <StatusDot ok>
          {t('ads_step_connected', 'Connected · {{names}}', {
            names: done.join(', '),
          })}
        </StatusDot>
      ) : (
        action
      )}
    </div>
  );
};

// #10: replaces "No campaigns yet" while an organization of the list misses
// an ad account or a sales source. New campaign stays open (C3-14)
export const ConnectSteps: FC<{ orgIds: string[]; mobile?: boolean }> = ({
  orgIds,
  mobile,
}) => {
  const t = useT();
  const start = useStartConnect();
  const connect = useConnectSource();
  const { data: platforms } = useAdPlatforms();
  const { data: accounts } = useAdAccounts();
  const { data: gateways } = useAdSalesGateways();
  const { data: sales } = useAdSalesSources();
  const { data: leads } = useAdLeadSources();
  const mine = <T extends { organization: { id: string } }>(list?: T[]) =>
    (list || []).filter(({ organization }) => orgIds.includes(organization.id));

  const blurbs: Record<AdPlatform, string> = {
    META: t(
      'ads_step_meta',
      'Facebook and Instagram ads. A campaign, an ad set and one ad per variant.'
    ),
    GOOGLE_ADS: t(
      'ads_step_google',
      'Search and Performance Max. Copies are fitted to the headline and description limits.'
    ),
  };
  const row = mobile ? 'flex flex-col gap-[12px]' : 'flex gap-[12px]';

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-col gap-[20px] py-[16px]">
      <div className="flex flex-col items-center gap-[4px] text-center">
        <b className="text-[24px] font-semibold">
          {t('ads_steps_title', 'Two connections before the first campaign')}
        </b>
        <span className="text-[14px] text-textItemBlur">
          {t(
            'ads_steps_subtitle',
            'One place where the ads run, and one place where the sales are confirmed.'
          )}
        </span>
      </div>
      <StepTitle n={1} title={t('ads_step_ads', 'Where the ads run')}>
        <small className="text-[12px] text-textItemBlur">
          {t('ads_step_ads_note', 'at least one')}
        </small>
      </StepTitle>
      <div className={row}>
        {(platforms || []).map(({ platform, available }) => (
          <Card
            key={platform}
            testId={`step-${platform}`}
            icon={<PlatformIcons platforms={[platform]} />}
            name={platformName(platform)}
            note={blurbs[platform]}
            done={mine(accounts)
              .filter((account) => account.platform === platform)
              .map(({ name }) => name)}
            action={
              <button
                type="button"
                disabled={!available}
                onClick={() => start(platform)}
                className={buttonClass}
              >
                {t('ads_step_connect', 'Connect {{name}}', {
                  name: platformName(platform),
                })}
              </button>
            }
          />
        ))}
      </div>
      <StepTitle
        n={2}
        title={t('ads_step_sales', 'Where the sales are confirmed')}
      >
        <span className="rounded-[6px] bg-newColColor px-[8px] py-[2px] text-[12px]">
          {t('ads_step_required', 'Required')}
        </span>
        <small className="text-[12px] text-textItemBlur">
          {t('ads_step_sales_note', 'pick the gateway your store uses')}
        </small>
      </StepTitle>
      <div className={row}>
        {(gateways || []).map((gateway) => (
          <Card
            key={gateway.gateway}
            testId={`step-${gateway.gateway}`}
            icon={<SourceIcon name={gateway.name} />}
            name={gateway.name}
            done={mine(sales)
              .filter((source) => source.gateway === gateway.gateway)
              .map(({ name }) => name)}
            action={
              <button
                type="button"
                onClick={() => connect.sales(gateway, orgIds[0])}
                className={buttonClass}
              >
                {t('ads_step_connect', 'Connect {{name}}', {
                  name: gateway.name,
                })}
              </button>
            }
          />
        ))}
      </div>
      <p className="flex gap-[8px] text-[13px] leading-[1.5] text-textItemBlur">
        <span aria-hidden="true">ⓘ</span>
        <span>
          <b className="font-semibold text-newTextColor">
            {t('ads_step_why', 'Why it is required.')}
          </b>{' '}
          {t(
            'ads_step_why_note',
            'The gateway sends Postiz each paid order, and Postiz matches it to the ad by its tracking link. Without it, purchases would be whatever Meta and Google report about themselves, and the AI agent would learn from those numbers.'
          )}
        </span>
      </p>
      <StepTitle
        n={3}
        title={t('ads_step_leads', 'Where the leads are confirmed')}
      >
        <small className="text-[12px] text-textItemBlur">
          {t('ads_step_leads_note', 'only for Lead generation campaigns')}
        </small>
      </StepTitle>
      <Card
        testId="step-LEADS"
        icon={<LeadIcon />}
        name={t('ads_step_form', 'Your form or CRM')}
        note={t(
          'ads_step_form_note',
          'A gateway confirms sales, not sign-ups. Your form sends each new lead to Postiz, and only those count toward cost per lead.'
        )}
        done={mine(leads).map(({ name }) => name)}
        action={
          <button
            type="button"
            onClick={() => connect.lead(orgIds[0])}
            className="h-[44px] rounded-[8px] bg-btnSimple px-[16px] text-[14px] font-semibold"
          >
            {t('ads_connect_lead_source', 'Connect a lead source')}
          </button>
        }
      />
      <span className="border-t border-newTableBorder pt-[16px] text-center text-[13px] text-textItemBlur">
        {t(
          'ads_steps_footer',
          'Nothing is spent until a person approves a campaign.'
        )}
      </span>
    </div>
  );
};
