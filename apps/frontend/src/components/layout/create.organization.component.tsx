'use client';

import React, { FC, useCallback, useMemo, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useSWRConfig } from 'swr';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { CreateOrganizationDto } from '@gitroom/nestjs-libraries/dtos/settings/create.organization.dto';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Input } from '@gitroom/react/form/input';
import { Button } from '@gitroom/react/form/button';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';

const CheckIcon = () => (
  <svg
    className="shrink-0 mt-[3px] text-btnPrimary"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
    <path
      d="M8 12.5L10.5 15L16 9.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const CreateOrganization: FC<{ currentName: string }> = ({
  currentName,
}) => {
  const modals = useModals();
  const fetch = useFetch();
  const toast = useToaster();
  const t = useT();
  const { billingEnabled, isGeneral } = useVariables();
  const { mutate } = useSWRConfig();
  const [redirecting, setRedirecting] = useState(false);
  const resolver = useMemo(() => {
    return classValidatorResolver(CreateOrganizationDto);
  }, []);
  const form = useForm({
    values: {
      name: '',
    },
    resolver,
    mode: 'onChange',
  });

  const submit = useCallback(
    async (values: { name: string }) => {
      const response = await fetch('/user/organizations', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      if (response.status === 429) {
        toast.show(
          t(
            'too_many_organizations_created',
            'You created too many organizations in the last hour. Try again later.'
          ),
          'warning'
        );
        return;
      }
      if (!response.ok) {
        const { message } = await response.json().catch(() => ({} as any));
        toast.show(
          (Array.isArray(message) ? message[0] : message) ||
            t('could_not_create_organization', 'Could not create the organization'),
          'warning'
        );
        return;
      }
      const { id } = await response.json();
      setRedirecting(true);
      const switched = await fetch('/user/change-org', {
        method: 'POST',
        body: JSON.stringify({
          id,
        }),
      })
        .then((res) => res.ok)
        .catch(() => false);
      if (!switched) {
        setRedirecting(false);
        toast.show(
          t(
            'organization_created_switch_failed',
            'The organization was created, but switching to it failed. Pick it in the organization menu.'
          ),
          'warning'
        );
        modals.closeAll();
        mutate('organizations');
        return;
      }
      window.location.href = isGeneral
        ? '/launches?onboarding=true'
        : '/analytics?onboarding=true';
    },
    [isGeneral, t, mutate]
  );

  const hasNameError = !!form.formState.errors.name;
  const loading = form.formState.isSubmitting || redirecting;

  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(submit)}>
        <div className="relative flex gap-[16px] flex-col flex-1 p-[16px] pt-0">
          <div className="text-[14px] text-textItemBlur">
            {t(
              'create_organization_subtitle',
              'A separate workspace for another company, brand or client.'
            )}
          </div>
          <Input
            label={t('organization_name', 'Organization name')}
            name="name"
            className={hasNameError ? '!border-red-400' : ''}
            error={
              hasNameError
                ? t(
                    'organization_name_length_error',
                    'The organization name must have between 3 and 128 characters'
                  )
                : undefined
            }
          />
          <div className="flex flex-col gap-[10px] border border-newTableBorder rounded-[8px] p-[16px] text-[14px]">
            <div className="flex gap-[10px]">
              <CheckIcon />
              <div>
                {t(
                  'create_organization_starts_empty',
                  'It starts empty, with its own channels, posts, media and team members.'
                )}
              </div>
            </div>
            {billingEnabled && (
              <div className="flex gap-[10px]">
                <CheckIcon />
                <div>
                  {t(
                    'create_organization_billing_separate',
                    'Billing is separate from {{name}}. You choose a plan for it after creating it.',
                    {
                      name: currentName,
                      interpolation: { escapeValue: false },
                    }
                  )}
                </div>
              </div>
            )}
            <div className="flex gap-[10px]">
              <CheckIcon />
              <div>
                {t(
                  'create_organization_become_super_admin',
                  'You become its Super Admin and switch to it right away.'
                )}
              </div>
            </div>
          </div>
          <div className="flex gap-[10px]">
            <Button
              type="submit"
              className="flex-1 rounded-[8px]"
              disabled={!form.formState.isValid || loading}
              loading={loading}
            >
              {t('create_organization', 'Create Organization')}
            </Button>
            <Button
              secondary={true}
              className="rounded-[8px]"
              disabled={loading}
              onClick={modals.closeAll}
            >
              {t('cancel', 'Cancel')}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
};
