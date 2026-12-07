'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { MobileSetupNote } from '@gitroom/frontend/components/sales/mobile.setup.note';
import {
  SalesDnsStatus,
  SalesMailboxView,
  useMailboxes,
  useReplies,
  useSalesActions,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { MailboxConnect } from '@gitroom/frontend/components/sales/settings/mailbox.connect';

// A mailbox bar turns amber from 80% of its cap, the same as the usage meters
const NEAR = 0.8;
// A mailbox pauses itself above 2% bounced
const BOUNCE_LIMIT = 0.02;

const DNS_CLASS: Record<SalesDnsStatus, string> = {
  pass: 'bg-btnSimple',
  missing: 'bg-[#f97066]/10 text-[#f97066]',
  unknown: 'bg-btnSimple text-textItemBlur',
};

const Kpi: FC<{
  label: string;
  value: string;
  note: string;
  bad?: boolean;
  good?: boolean;
}> = ({ label, value, note, bad, good }) => (
  <div className="flex flex-1 flex-col gap-[2px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[14px]">
    <span className="text-[13px] text-textItemBlur">{label}</span>
    <b
      className={clsx(
        'text-[26px] font-[500]',
        bad && 'text-[#f97066]',
        good && 'text-[#32d583]'
      )}
    >
      {value}
    </b>
    <span className="text-[12px] text-textItemBlur">{note}</span>
  </div>
);

const DnsChips: FC<{ mailbox: SalesMailboxView }> = ({ mailbox }) => {
  const t = useT();
  const chips: [string, SalesDnsStatus][] = [
    ['SPF', mailbox.dns?.spf ?? 'unknown'],
    ['DKIM', mailbox.dns?.dkim ?? 'unknown'],
    ['DMARC', mailbox.dns?.dmarc ?? 'unknown'],
  ];
  const title: Record<SalesDnsStatus, string> = {
    pass: t('sales_dns_pass', 'Found'),
    missing: t('sales_dns_missing', 'Missing'),
    unknown: t('sales_dns_unknown', 'Not checked'),
  };

  return (
    <div className="flex flex-wrap gap-[6px]">
      {chips.map(([name, status]) => (
        <span
          key={name}
          data-dns={status}
          title={title[status]}
          className={clsx(
            'inline-flex h-[22px] items-center rounded-full px-[8px] text-[11px] font-[600]',
            DNS_CLASS[status]
          )}
        >
          {name}
        </span>
      ))}
    </div>
  );
};

const CapBar: FC<{ mailbox: SalesMailboxView }> = ({ mailbox }) => {
  const t = useT();
  const share = Math.min(1, mailbox.sentToday / mailbox.dailyCap);
  const left = Math.max(0, mailbox.dailyCap - mailbox.sentToday);

  return (
    <div className="flex flex-col gap-[6px] text-[13px]">
      <div className="flex items-baseline gap-[8px]">
        <span className="flex-1">{t('sales_mailbox_today', 'Today')}</span>
        <b className={clsx('font-[600]', share >= 1 && 'text-[#f97066]')}>
          {`${mailbox.sentToday} / ${mailbox.dailyCap}`}
        </b>
      </div>
      <div className="h-[6px] overflow-hidden rounded-full bg-newBgColorInner">
        <div
          style={{ width: `${Math.round(share * 100)}%` }}
          className={clsx(
            'h-full rounded-full',
            share < NEAR && 'bg-btnPrimary',
            share >= NEAR && share < 1 && 'bg-[#ffac30]',
            share >= 1 && 'bg-[#f97066]'
          )}
        />
      </div>
      {share >= NEAR && (
        <small className="text-[12px] text-textItemBlur">
          {t('sales_mailbox_left', '{{n}} left, the rest go tomorrow', {
            n: left,
          })}
        </small>
      )}
    </div>
  );
};

// The admin's row menu
const RowMenu: FC<{
  mailbox: SalesMailboxView;
  onEditCap: () => void;
  onProblem: (reason: string) => void;
}> = ({ mailbox, onEditCap, onProblem }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [open, setOpen] = useState(false);
  const paused = mailbox.status !== 'ACTIVE';

  const fail = (
    result: Parameters<typeof failureReason>[0],
    fallback: string
  ) => onProblem(failureReason(result) || fallback);

  const test = async () => {
    setOpen(false);
    onProblem('');
    const result = await actions.testMailbox(mailbox.id);
    if (!result.ok) {
      return fail(result, t('sales_mailbox_test_failed', 'Could not test it.'));
    }
    if (result.data.reason) {
      return onProblem(result.data.reason);
    }
    toaster.show(t('sales_mailbox_works', 'The mailbox works.'), 'success');
  };

  const dns = async () => {
    setOpen(false);
    onProblem('');
    const result = await actions.recheckDns(mailbox.id);
    if (!result.ok) {
      fail(result, t('sales_mailbox_dns_failed', 'Could not check the DNS.'));
    }
  };

  const toggle = async () => {
    setOpen(false);
    onProblem('');
    const result = paused
      ? await actions.resumeMailbox(mailbox.id)
      : await actions.pauseMailbox(mailbox.id);
    if (!result.ok) {
      fail(
        result,
        paused
          ? t('sales_mailbox_resume_failed', 'Could not resume it.')
          : t('sales_mailbox_pause_failed', 'Could not pause it.')
      );
    }
  };

  const remove = async () => {
    setOpen(false);
    const approved = await deleteDialog(
      t(
        'sales_mailbox_remove_note',
        'Remove this mailbox? Its sequences stop and its unsent messages are skipped.'
      ),
      t('sales_mailbox_remove_yes', 'Yes, remove it'),
      t('sales_mailbox_remove', 'Remove mailbox')
    );
    if (!approved) {
      return;
    }
    const result = await actions.removeMailbox(mailbox.id);
    if (!result.ok) {
      fail(
        result,
        t('sales_mailbox_remove_failed', 'Could not remove the mailbox.')
      );
    }
  };

  const item = 'px-[12px] py-[8px] text-left text-[13px] hover:bg-btnSimple';

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={t('sales_mailbox_menu', 'Mailbox menu')}
        onClick={() => setOpen(!open)}
        className="h-[32px] w-[32px] rounded-[8px] bg-btnSimple text-[16px]"
      >
        ⋯
      </button>
      {open && (
        <div className="absolute right-0 z-10 mt-[4px] flex w-[160px] flex-col overflow-hidden rounded-[8px] border border-newTableBorder bg-newBgColor">
          <button type="button" className={item} onClick={test}>
            {t('sales_mailbox_test', 'Test')}
          </button>
          <button type="button" className={item} onClick={dns}>
            {t('sales_mailbox_check_dns', 'Check DNS')}
          </button>
          <button type="button" className={item} onClick={toggle}>
            {paused
              ? t('sales_mailbox_resume', 'Resume')
              : t('sales_mailbox_pause', 'Pause')}
          </button>
          <button
            type="button"
            className={item}
            onClick={() => {
              setOpen(false);
              onEditCap();
            }}
          >
            {t('sales_mailbox_edit_cap', 'Edit cap')}
          </button>
          <button
            type="button"
            className={clsx(item, 'text-[#f97066]')}
            onClick={remove}
          >
            {t('sales_mailbox_remove', 'Remove mailbox')}
          </button>
        </div>
      )}
    </div>
  );
};

const CapEditor: FC<{ mailbox: SalesMailboxView; onDone: () => void }> = ({
  mailbox,
  onDone,
}) => {
  const t = useT();
  const actions = useSalesActions();
  const [cap, setCap] = useState(String(mailbox.dailyCap));
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    const result = await actions.updateMailbox(mailbox.id, {
      dailyCap: Number(cap),
    });
    if (!result.ok) {
      setError(
        failureReason(result) ||
          t('sales_mailbox_cap_failed', 'Could not change the cap.')
      );
      return;
    }
    onDone();
  };

  return (
    <div className="flex flex-col gap-[6px] px-[16px] pb-[14px]">
      <div className="flex items-center gap-[10px]">
        <label htmlFor={`cap-${mailbox.id}`} className="text-[13px]">
          {t('sales_mailbox_cap', 'Daily cap')}
        </label>
        <input
          id={`cap-${mailbox.id}`}
          type="number"
          className={clsx(inputClass, 'w-[100px]')}
          value={cap}
          onChange={(event) => setCap(event.target.value)}
        />
        <button
          type="button"
          onClick={save}
          className="h-[36px] rounded-[8px] bg-btnPrimary px-[14px] text-[13px] text-white"
        >
          {t('sales_save', 'Save')}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="h-[36px] rounded-[8px] bg-btnSimple px-[14px] text-[13px]"
        >
          {t('sales_cancel', 'Cancel')}
        </button>
      </div>
      {!!error && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {error}
        </span>
      )}
    </div>
  );
};

const MailboxRow: FC<{ mailbox: SalesMailboxView; admin: boolean }> = ({
  mailbox,
  admin,
}) => {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState('');
  const status = {
    ACTIVE: t('sales_mailbox_status_active', 'Sending'),
    PAUSED: t('sales_mailbox_status_paused', 'Paused'),
    INVALID: t('sales_mailbox_status_invalid', 'Needs attention'),
  }[mailbox.status];
  const hosts = mailbox.hosts;

  return (
    <div data-testid="mailbox-row" className="flex flex-col">
      <div className="grid grid-cols-[minmax(0,1fr)_170px_140px_110px_32px] items-center gap-[18px] p-[16px]">
        <div className="min-w-0">
          <b className="block break-all font-[600]">{mailbox.address}</b>
          {hosts && (
            <small className="block text-[12px] text-textItemBlur">
              {t('sales_mailbox_hosts', 'SMTP {{smtp}} · IMAP {{imap}}', {
                smtp: `${hosts.smtpHost}:${hosts.smtpPort}`,
                imap: `${hosts.imapHost}:${hosts.imapPort}`,
              })}
            </small>
          )}
        </div>
        <CapBar mailbox={mailbox} />
        <DnsChips mailbox={mailbox} />
        <span
          className={clsx(
            'text-[13px]',
            mailbox.status !== 'ACTIVE' && 'text-[#f97066]'
          )}
        >
          {status}
        </span>
        {admin ? (
          <RowMenu
            mailbox={mailbox}
            onEditCap={() => setEditing(true)}
            onProblem={setProblem}
          />
        ) : (
          <span />
        )}
      </div>
      {editing && (
        <CapEditor mailbox={mailbox} onDone={() => setEditing(false)} />
      )}
      {!!problem && (
        <span
          role="alert"
          className="px-[16px] pb-[12px] text-[13px] text-[#f97066]"
        >
          {problem}
        </span>
      )}
      {mailbox.status !== 'ACTIVE' && (
        <div className="mx-[16px] mb-[16px] rounded-[10px] border border-[#f97066]/45 bg-[#f97066]/10 p-[12px] text-[13px]">
          <b className="font-[600]">
            {mailbox.status === 'PAUSED'
              ? t('sales_mailbox_was_paused', '{{address}} was paused.', {
                  address: mailbox.address,
                })
              : t('sales_mailbox_is_invalid', '{{address}} cannot send.', {
                  address: mailbox.address,
                })}
          </b>{' '}
          {!!mailbox.statusReason && <span>{mailbox.statusReason}</span>}{' '}
          <span className="text-textItemBlur">
            {t(
              'sales_mailbox_paused_note',
              'Its approved messages wait until you resume it.'
            )}
          </span>
        </div>
      )}
    </div>
  );
};

// S#11: the mailboxes that send the sequences. Everyone sees the list, an
// admin connects and manages them
export const Mailboxes: FC = () => {
  const t = useT();
  const mobile = useIsMobile();
  const user = useUser();
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const { data } = useMailboxes();
  const { data: replies } = useReplies({ days: 1 });
  const [open, setOpen] = useState(false);

  const rows = data ?? [];
  const cap = rows.reduce((sum, row) => sum + row.dailyCap, 0);
  const sent = rows.reduce((sum, row) => sum + row.sentToday, 0);
  // the list has each mailbox's rate and not its counts, so this is their mean
  const bounce = rows.length
    ? rows.reduce((sum, row) => sum + row.bounceRate7d, 0) / rows.length
    : 0;
  const polled = rows
    .map((row) => row.lastPolledAt)
    .filter((at): at is string => !!at)
    .sort()
    .pop();
  const showForm = admin && !!data && (!rows.length || open);

  const filters = (
    <>
      <div className="mt-[4px] text-[12px] text-textItemBlur">
        {t('sales_settings', 'Settings')}
      </div>
      <Link href="/sales/settings" className="text-[13px] text-textItemBlur">
        {t('sales_sources_title', 'Sources and settings')}
      </Link>
      <span className="text-[13px] font-[600]">
        {t('sales_mailboxes', 'Mailboxes')}
      </span>
      <Link
        href="/sales/settings/opt-outs"
        className="text-[13px] text-textItemBlur"
      >
        {t('sales_opt_out_link', 'Opt-out list')}
      </Link>
      <div className="mt-auto text-[12px] text-textItemBlur">
        {t(
          'sales_mailboxes_help',
          'Sales e-mails go out from your own mailboxes, never from Postiz. Each one has a daily cap so new domains warm up slowly.'
        )}
      </div>
    </>
  );

  return (
    <SalesLayout active="settings" filters={filters}>
      {mobile ? (
        <MobileSetupNote />
      ) : (
        <>
          <div className="flex items-center gap-[12px]">
            <div className="flex flex-1 flex-col">
              <h3 className="text-[18px]">
                {t('sales_mailboxes', 'Mailboxes')}
              </h3>
              <span className="text-[13px] text-textItemBlur">
                {t(
                  'sales_mailboxes_note',
                  'The inboxes that send your sequences and read the replies.'
                )}
              </span>
            </div>
            {admin && !!rows.length && (
              <button
                type="button"
                onClick={() => setOpen(!open)}
                className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white"
              >
                {t('sales_mailbox_connect', 'Connect a mailbox')}
              </button>
            )}
          </div>
          <div className="flex gap-[12px]">
            <Kpi
              label={t('sales_mailbox_kpi_sent', 'Sent today')}
              value={`${sent} / ${cap}`}
              note={t('sales_mailbox_kpi_count', '{{n}} mailboxes', {
                n: rows.length,
              })}
            />
            <Kpi
              label={t('sales_mailbox_kpi_bounce', 'Bounce rate, 7 days')}
              value={`${(bounce * 100).toFixed(1)}%`}
              good={bounce < BOUNCE_LIMIT}
              bad={bounce > BOUNCE_LIMIT}
              note={t(
                'sales_mailbox_kpi_bounce_note',
                'A mailbox pauses itself above 2% in a day'
              )}
            />
            <Kpi
              label={t('sales_mailbox_kpi_replies', 'Replies read, 24 hours')}
              value={String(replies?.length ?? 0)}
              note={
                polled
                  ? t('sales_mailbox_last_check', 'Last check {{time}}', {
                      time: dayjs(polled).format('MMM D, HH:mm'),
                    })
                  : t('sales_mailbox_no_check', 'Not checked yet')
              }
            />
          </div>
          <div className="flex items-start gap-[16px]">
            <div className="flex min-w-0 flex-1 flex-col rounded-[12px] border border-newTableBorder bg-newBgColor">
              <div className="flex flex-col border-b border-newTableBorder px-[16px] py-[12px]">
                <b className="text-[15px] font-[600]">
                  {t('sales_mailbox_connected_title', 'Connected')}
                </b>
                <span className="text-[13px] text-textItemBlur">
                  {t(
                    'sales_mailbox_connected_note',
                    'Sending is spread across mailboxes; none goes past its cap.'
                  )}
                </span>
              </div>
              {!data ? (
                <span className="p-[16px] text-textItemBlur">
                  {t('sales_loading', 'Loading…')}
                </span>
              ) : rows.length ? (
                <div className="flex flex-col divide-y divide-newTableBorder">
                  {rows.map((row) => (
                    <MailboxRow key={row.id} mailbox={row} admin={admin} />
                  ))}
                </div>
              ) : (
                <span className="p-[16px] text-[14px] text-textItemBlur">
                  {t(
                    'sales_mailbox_empty',
                    'Connect a mailbox to start sending sequences.'
                  )}
                </span>
              )}
              {!admin && (
                <span className="border-t border-newTableBorder p-[16px] text-[13px] text-textItemBlur">
                  {t(
                    'sales_mailbox_admin_only',
                    'Only an admin can connect mailboxes.'
                  )}
                </span>
              )}
            </div>
            {showForm && <MailboxConnect onConnected={() => setOpen(false)} />}
          </div>
        </>
      )}
    </SalesLayout>
  );
};
