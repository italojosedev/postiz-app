'use client';

import { FC, ReactNode, useEffect } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';

export type ApprovalToastTone = 'success' | 'warning' | 'danger';

const tones: Record<ApprovalToastTone, string> = {
  success: 'border-[#32d583] text-[#32d583]',
  warning: 'border-[#ffac30] text-[#ffac30]',
  danger: 'border-[#f97066] text-[#f97066]',
};

const symbols: Record<ApprovalToastTone, string> = {
  success: '✓',
  warning: '↻',
  danger: '!',
};

// Local toast of the mobile deck. Without onClose it stays until its owner removes it.
export const ApprovalToast: FC<{
  tone: ApprovalToastTone;
  title: ReactNode;
  children?: ReactNode;
  onClose?: () => void;
  // A link under the text, like "Open in Ads"
  action?: { label: string; onClick: () => void };
}> = ({ tone, title, children, onClose, action }) => {
  useEffect(() => {
    if (!onClose) {
      return;
    }
    const timer = setTimeout(onClose, 6000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      role="status"
      onClick={onClose}
      className={clsx(
        'flex gap-[10px] rounded-[12px] border bg-newBgColorInner px-3 py-[10px] shadow-lg',
        onClose && 'cursor-pointer',
        tones[tone]
      )}
    >
      <span className="mt-[1px] w-[20px] h-[20px] shrink-0 rounded-full border border-current flex items-center justify-center text-[12px] font-bold">
        {symbols[tone]}
      </span>
      <div className="flex flex-col gap-[2px] text-[13px] leading-[1.4]">
        <b className="text-[15px] text-newTextColor">{title}</b>
        {!!children && <div className="text-textItemBlur">{children}</div>}
        {!!action && (
          <button
            type="button"
            onClick={action.onClick}
            className="self-start text-newTextColor font-semibold underline"
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
};

// Shown instead of the green toast when the approved video waits for the render worker
export const RenderWorkerToast: FC<{
  campaign: CampaignView;
  busy: boolean;
  onCheck: () => void;
  onDismiss: () => void;
}> = ({ campaign, busy, onCheck, onDismiss }) => {
  const t = useT();
  const count = campaign.channels.length;
  const date = dayjs(campaign.publishDate).format('ddd, MMM D');
  const minutes = campaign.workerLastSeenAt
    ? dayjs().diff(dayjs(campaign.workerLastSeenAt), 'minute')
    : 0;
  const vars = {
    org: campaign.organization.name,
    name: campaign.name,
    minutes,
  };

  return (
    <div
      role="status"
      className="flex flex-col gap-[10px] rounded-[12px] border border-[#ffac30] bg-newBgColorInner px-3 py-[10px] text-[13px] leading-[1.4] shadow-lg"
    >
      <div className="flex flex-col gap-[2px]">
        <b className="text-[15px] text-newTextColor">
          {t('campaign_worker_title', 'Approved, but the video is not queued')}
        </b>
        <span className="text-textItemBlur">
          {campaign.workerLastSeenAt
            ? t(
                'campaign_worker_last_seen',
                '{{org}} {{name}}: the local render worker has not checked in for {{minutes}} minutes.',
                vars
              )
            : t(
                'campaign_worker_never_seen',
                '{{org}} {{name}}: the local render worker has never checked in.',
                vars
              )}
        </span>
      </div>
      <div className="flex flex-col gap-[4px] border-t border-newTableBorder pt-[8px] text-newTextColor">
        <span className="flex items-center gap-[8px]">
          <span className="text-[#32d583]">✓</span>
          {count === 1
            ? t(
                'campaign_worker_scheduled_one',
                '1 post scheduled for {{date}}',
                { date }
              )
            : t(
                'campaign_worker_scheduled',
                '{{count}} posts scheduled for {{date}}',
                { count, date }
              )}
        </span>
        <span className="flex items-center gap-[8px]">
          <span className="text-[#ffac30]">!</span>
          {t('campaign_worker_waiting', 'Video render waiting for the worker')}
        </span>
      </div>
      <div className="flex gap-[8px]">
        <button
          type="button"
          disabled={busy}
          onClick={onCheck}
          className="flex-1 h-[40px] rounded-[8px] bg-btnSimple text-newTextColor text-[14px] font-semibold disabled:opacity-60"
        >
          {t('campaign_worker_check_again', 'Check again')}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="flex-1 h-[40px] rounded-[8px] border border-newTableBorder text-newTextColor text-[14px] font-semibold"
        >
          {t('campaign_worker_dismiss', 'Dismiss')}
        </button>
      </div>
      <small className="text-[12px] text-textItemBlur">
        {t(
          'campaign_worker_footnote',
          'The posts that need the video will not go out until it is rendered.'
        )}
      </small>
    </div>
  );
};
