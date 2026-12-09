'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  AdCampaignView,
  AdLosingMoneyChoice,
  useAdActions,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { WarningIcon } from '@gitroom/frontend/components/ads/ads.status';
import { usePlatformList } from '@gitroom/frontend/components/ads/detail/telemetry.tab';

const buttonClass =
  'h-[44px] flex-1 whitespace-nowrap rounded-[8px] px-[20px] text-[14px] font-semibold disabled:opacity-50';

// #4 / #18 (C3-11, C3-12): the ROAS of the last 48 hours is below 1.0 and
// nobody chose yet. "Keep running" silences the alert for 48 hours, "Turn
// off only" pauses the campaign; "Turn off and propose V2" (C5-3) pauses it
// too and opens the proposal the agent starts writing
export const LosingMoneyBanner: FC<{
  campaign: AdCampaignView;
  mobile?: boolean;
}> = ({ campaign, mobile }) => {
  const t = useT();
  const toaster = useToaster();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const platformList = usePlatformList();
  const [busy, setBusy] = useState(false);

  const losing = campaign.losingMoney;
  if (!losing || campaign.status !== 'ACTIVE') {
    return null;
  }

  const v = campaign.version;
  const next = campaign.version + 1;

  const refresh = () =>
    mutate((key) => typeof key === 'string' && key.startsWith('ads-'));

  // Every answer ends in a toast
  const choose = async (choice: AdLosingMoneyChoice) => {
    setBusy(true);
    try {
      const result = await actions.losingMoney(campaign.id, choice);
      if (!result.ok) {
        toaster.show(
          t('ads_action_failed', 'Could not update the campaign.'),
          'warning'
        );
        return;
      }
      // someone chose first, or the campaign stopped running
      if (!result.data.ok) {
        toaster.show(
          t('ads_changed', 'The campaign changed, open it again.'),
          'warning'
        );
        await refresh();
        return;
      }
      toaster.show(
        choice === 'KEEP'
          ? t('ads_kept_running_done', 'Campaign keeps running')
          : choice === 'V2'
          ? t(
              'ads_proposal_title',
              'Turning V{{v}} off and writing V{{next}}',
              { v, next }
            )
          : t('ads_paused_done', 'Campaign paused'),
        'success'
      );
      await refresh();
      if (choice === 'V2') {
        router.push(`/ads/${campaign.id}/proposal`);
      }
    } catch {
      toaster.show(
        t('ads_action_failed', 'Could not update the campaign.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const keep = (
    <button
      key="keep"
      type="button"
      disabled={busy}
      onClick={() => choose('KEEP')}
      className={clsx(
        buttonClass,
        'border border-newTableBorder text-newTextColor'
      )}
    >
      {t('ads_keep_running', 'Keep running')}
    </button>
  );
  const turnOff = (
    <button
      key="turn-off"
      type="button"
      disabled={busy}
      onClick={() => choose('TURN_OFF')}
      className={clsx(buttonClass, 'bg-btnSimple text-newTextColor')}
    >
      {t('ads_turn_off_only', 'Turn off only')}
    </button>
  );
  const propose = (
    <button
      key="propose"
      type="button"
      disabled={busy}
      onClick={() => choose('V2')}
      className={clsx(buttonClass, 'bg-btnPrimary text-white')}
    >
      {t('ads_turn_off_propose', 'Turn off and propose V{{next}}', { next })}
    </button>
  );

  return (
    <div
      role="alert"
      data-testid="losing-money-banner"
      className={clsx(
        'flex gap-[16px] rounded-[12px] border border-[#f97066] bg-[#f97066]/10 px-[20px] py-[16px] text-newTextColor',
        mobile ? 'flex-col' : 'items-center'
      )}
    >
      <span className="flex flex-1 items-center gap-[16px]">
        <span className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-[#f97066]/15 text-[#f97066]">
          <WarningIcon size={22} />
        </span>
        <span className="flex flex-col gap-[2px]">
          <b className="text-[16px] font-semibold">
            {t('ads_losing_money_title', 'This campaign is losing money')}
          </b>
          <span className="text-[14px] leading-[1.5] text-textItemBlur">
            {t(
              'ads_losing_money_text',
              'ROAS has been below 1.0 for the last 48 hours: {{spent}} spent, {{back}} back. Turn it off on {{platforms}}?',
              {
                spent: formatAdMoney(losing.spentCents, campaign.currency),
                back: formatAdMoney(losing.revenueCents, campaign.currency),
                platforms: platformList(campaign.platforms),
              }
            )}
          </span>
        </span>
      </span>
      <span className={clsx('flex shrink-0 gap-[8px]', mobile && 'flex-col')}>
        {mobile ? [propose, turnOff, keep] : [keep, turnOff, propose]}
      </span>
    </div>
  );
};
