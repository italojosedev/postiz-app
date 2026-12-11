'use client';

import React, { FC, useCallback, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  BrandEditorMember,
  BrandMemberRole,
  useBrandEditors,
  useBrandPermissions,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';
import { Card } from '@gitroom/frontend/components/brand-hub/brand.context.export';
import {
  Badge,
  messageOf,
} from '@gitroom/frontend/components/brand-hub/brand.products';
import { Switch } from '@gitroom/frontend/components/ui/switch.component';

// One grant change: the USER Role or one member
type GrantChange = { role: 'USER' } | { userId: string };

const ROLE_KEY = 'role';

export const BrandEditors: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data, error, mutate } = useBrandEditors();
  const { mutate: mutatePermissions } = useBrandPermissions();
  const [busy, setBusy] = useState<string[]>([]);

  const roleLabel = useCallback(
    (role: BrandMemberRole) =>
      role === 'SUPERADMIN'
        ? t('brand_editors_role_superadmin', 'Super admin')
        : role === 'ADMIN'
        ? t('brand_editors_role_admin', 'Admin')
        : t('brand_editors_role_user', 'User'),
    [t]
  );

  const change = useCallback(
    async (key: string, target: GrantChange, granted: boolean) => {
      setBusy((previous) => [...previous, key]);
      try {
        const response = await fetch('/brand-hub/editors', {
          method: 'PUT',
          body: JSON.stringify({ ...target, granted }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          toaster.show(
            messageOf(result) ||
              t('brand_save_failed', 'The changes could not be saved.'),
            'warning'
          );
          return;
        }
        await Promise.all([mutate(), mutatePermissions()]);
      } catch (err) {
        toaster.show(
          t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
      } finally {
        setBusy((previous) => previous.filter((item) => item !== key));
      }
    },
    [fetch, toaster, mutate, mutatePermissions, t]
  );

  if (!data && !error) {
    return null;
  }

  const header = (
    <div>
      <h3 className="text-[20px]">{t('brand_editors', 'Brand Editors')}</h3>
      <div className="text-textItemBlur mt-[4px]">
        {t(
          'brand_editors_subtitle',
          'Admins can always change the Brand Hub. Let the User role or specific members change it too.'
        )}
      </div>
    </div>
  );

  // a refused request leaves its error body in the cache, not the editors
  const editors = Array.isArray(data?.members) ? data : undefined;

  if (!editors) {
    return (
      <div className="flex flex-col gap-[16px]">
        {header}
        <div className="flex flex-col items-center justify-center text-center p-[48px] border border-newBorder rounded-[8px] text-textItemBlur">
          {t(
            'brand_editors_load_failed',
            'The Brand Editors could not be loaded.'
          )}
        </div>
      </div>
    );
  }

  const count = editors.members.filter((member) => member.editor).length;

  const memberRow = (member: BrandEditorMember) => {
    const name = member.name || member.email;
    return (
      <div
        key={member.id}
        data-testid="brand-editor-member"
        className="flex items-center gap-[12px] px-[16px] py-[12px] border-b border-newBorder last:border-b-0 mobile:flex-wrap"
      >
        <div className="flex-1 min-w-0">
          <div className="font-[600] truncate">{name}</div>
          {!!member.name && (
            <div className="text-[12px] text-textItemBlur truncate">
              {member.email}
            </div>
          )}
        </div>
        <Badge>{roleLabel(member.role)}</Badge>
        {member.permanent ? (
          <Badge>{t('brand_editors_always', 'Always an editor')}</Badge>
        ) : (
          <div className="flex items-center gap-[12px]">
            {editors.userRole && !member.granted && (
              <div className="text-[12px] text-textItemBlur">
                {t(
                  'brand_editors_through_role',
                  'Editor through the User role'
                )}
              </div>
            )}
            <Switch
              checked={member.granted}
              label={t(
                'brand_editors_member_switch',
                'Brand Editor: {{name}}',
                {
                  name,
                }
              )}
              disabled={busy.includes(member.id)}
              onChange={(granted) =>
                change(member.id, { userId: member.id }, granted)
              }
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-[16px]">
      {header}
      <Card title={t('brand_editors_user_role', 'User role')}>
        <div className="flex items-center gap-[12px] px-[16px] py-[12px]">
          <div className="flex-1 min-w-0">
            {t('brand_editors_everyone_user', 'Everyone with the User role')}
          </div>
          <Switch
            checked={editors.userRole}
            label={t(
              'brand_editors_everyone_user',
              'Everyone with the User role'
            )}
            disabled={busy.includes(ROLE_KEY)}
            onChange={(granted) => change(ROLE_KEY, { role: 'USER' }, granted)}
          />
        </div>
      </Card>
      <Card
        title={t(
          'brand_editors_members',
          'Members · Brand Editors: {{count}}',
          {
            count,
          }
        )}
      >
        {editors.members.map(memberRow)}
      </Card>
    </div>
  );
};
