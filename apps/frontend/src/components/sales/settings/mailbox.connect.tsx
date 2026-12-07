'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { useSalesActions } from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';

const GMAIL = {
  smtpHost: 'smtp.gmail.com',
  smtpPort: '587',
  imapHost: 'imap.gmail.com',
  imapPort: '993',
};
const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com'];

const EMPTY = {
  address: '',
  fromName: '',
  smtpHost: '',
  smtpPort: '587',
  imapHost: '',
  imapPort: '993',
  password: '',
  dkimSelector: '',
};

const Field: FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}> = ({ id, label, value, onChange, type }) => (
  <div className="flex flex-col gap-[6px]">
    <label htmlFor={id} className="text-[13px] font-[500]">
      {label}
    </label>
    <input
      id={id}
      type={type}
      className={inputClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  </div>
);

// S#11: connects a mailbox. The password only lives in this form's state until
// the call returns; nothing ever sends it back
export const MailboxConnect: FC<{ onConnected: () => void }> = ({
  onConnected,
}) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [form, setForm] = useState(EMPTY);
  // a host the person typed is never replaced by the Gmail ones
  const [typedHosts, setTypedHosts] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setHost = (patch: Partial<typeof EMPTY>) => {
    setTypedHosts(true);
    setForm({ ...form, ...patch });
  };

  const setAddress = (address: string) => {
    const domain = address.trim().toLowerCase().split('@')[1] || '';
    setForm({
      ...form,
      address,
      ...(!typedHosts && GMAIL_DOMAINS.includes(domain) ? GMAIL : {}),
    });
  };

  const connect = async () => {
    setBusy(true);
    setError('');
    const result = await actions.connectMailbox({
      address: form.address.trim(),
      fromName: form.fromName.trim(),
      smtpHost: form.smtpHost.trim(),
      smtpPort: Number(form.smtpPort),
      imapHost: form.imapHost.trim(),
      imapPort: Number(form.imapPort),
      password: form.password,
      ...(form.dkimSelector.trim()
        ? { dkimSelector: form.dkimSelector.trim() }
        : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(
        failureReason(result) ||
          t('sales_mailbox_connect_failed', 'Could not connect the mailbox.')
      );
      return;
    }
    setForm(EMPTY);
    setTypedHosts(false);
    toaster.show(t('sales_mailbox_connected', 'Mailbox connected.'), 'success');
    onConnected();
  };

  return (
    <aside className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px] w-[360px] shrink-0">
      <div className="flex flex-col">
        <h4 className="text-[15px] font-[600]">
          {t('sales_mailbox_connect', 'Connect a mailbox')}
        </h4>
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_mailbox_connect_note',
            'SMTP to send, IMAP to read replies.'
          )}
        </span>
      </div>
      <Field
        id="mailbox-address"
        label={t('sales_mailbox_address', 'E-mail address')}
        value={form.address}
        onChange={setAddress}
      />
      <Field
        id="mailbox-from"
        label={t('sales_mailbox_from_name', 'From name')}
        value={form.fromName}
        onChange={(fromName) => setForm({ ...form, fromName })}
      />
      <div className="grid grid-cols-[2fr_1fr] gap-[12px]">
        <Field
          id="mailbox-smtp-host"
          label={t('sales_mailbox_smtp_host', 'SMTP host')}
          value={form.smtpHost}
          onChange={(smtpHost) => setHost({ smtpHost })}
        />
        <Field
          id="mailbox-smtp-port"
          label={t('sales_mailbox_smtp_port', 'SMTP port')}
          value={form.smtpPort}
          onChange={(smtpPort) => setHost({ smtpPort })}
        />
      </div>
      <div className="grid grid-cols-[2fr_1fr] gap-[12px]">
        <Field
          id="mailbox-imap-host"
          label={t('sales_mailbox_imap_host', 'IMAP host')}
          value={form.imapHost}
          onChange={(imapHost) => setHost({ imapHost })}
        />
        <Field
          id="mailbox-imap-port"
          label={t('sales_mailbox_imap_port', 'IMAP port')}
          value={form.imapPort}
          onChange={(imapPort) => setHost({ imapPort })}
        />
      </div>
      <Field
        id="mailbox-password"
        type="password"
        label={t('sales_mailbox_password', 'App password')}
        value={form.password}
        onChange={(password) => setForm({ ...form, password })}
      />
      <Field
        id="mailbox-dkim"
        label={t('sales_mailbox_dkim', 'DKIM selector (optional)')}
        value={form.dkimSelector}
        onChange={(dkimSelector) => setForm({ ...form, dkimSelector })}
      />
      <div className="rounded-[10px] border border-newTableBorder p-[12px] text-[13px] text-textItemBlur">
        <b className="text-textColor font-[600]">
          {t('sales_mailbox_gmail_title', 'Gmail and Google Workspace')}
        </b>{' '}
        {t(
          'sales_mailbox_gmail_note',
          'connect with an app password (Google Account › Security › App passwords). Postiz never sees your Google password.'
        )}
      </div>
      {!!error && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {error}
        </span>
      )}
      <button
        type="button"
        disabled={busy || !form.address.trim() || !form.password}
        onClick={connect}
        className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-60"
      >
        {t('sales_mailbox_connect_button', 'Connect')}
      </button>
      <span className="text-[12px] text-textItemBlur">
        {t(
          'sales_mailbox_footnote',
          'Daily cap starts at 30, max 50 while the domain is new. No open tracking: every e-mail carries where we found the contact and a one-click unsubscribe.'
        )}
      </span>
    </aside>
  );
};
