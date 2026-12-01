'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import useSWR from 'swr';
import { Input } from '@gitroom/react/form/input';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

interface AgentSettingsResponse {
  // only the start and the end of the saved key, never the key itself
  apiKey: string;
  model: string;
  defaultModel: string;
}

export const useAgentSettings = () => {
  const fetch = useFetch();

  const load = useCallback(async () => {
    return (await fetch('/settings/agent')).json();
  }, []);

  return useSWR<AgentSettingsResponse>('agent-settings', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    revalidateOnMount: true,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
  });
};

const AgentSettingsForm = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data, isLoading, mutate } = useAgentSettings();

  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);

  // Sync local state with fetched data
  useEffect(() => {
    if (data) {
      setModel(data.model || '');
    }
  }, [data]);

  const save = useCallback(async () => {
    setSaving(true);
    const response = await fetch('/settings/agent', {
      method: 'POST',
      body: JSON.stringify({
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      }),
    }).catch(() => null);
    setSaving(false);

    if (!response?.ok) {
      toaster.show(
        t(
          'agent_settings_invalid',
          'Could not save, check the API key and the model'
        ),
        'warning'
      );
      return;
    }

    setApiKey('');
    mutate(await response.json(), false);
    toaster.show(t('settings_updated', 'Settings updated'), 'success');
  }, [apiKey, model, fetch, mutate, toaster, t]);

  const remove = useCallback(async () => {
    if (
      !(await deleteDialog(
        t(
          'agent_settings_remove_confirm',
          'Are you sure you want to remove the API key and the model of the agent?'
        )
      ))
    ) {
      return;
    }

    const response = await fetch('/settings/agent', {
      method: 'DELETE',
    }).catch(() => null);

    if (!response?.ok) {
      toaster.show(
        t('agent_settings_remove_failed', 'Could not remove the settings'),
        'warning'
      );
      return;
    }

    setApiKey('');
    mutate(await response.json(), false);
    toaster.show(t('settings_updated', 'Settings updated'), 'success');
  }, [fetch, mutate, toaster, t]);

  // The settings are rendered inside of the profile form, enter must not submit it
  const saveOnEnter = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter') {
        return;
      }

      event.preventDefault();
      save();
    },
    [save]
  );

  if (isLoading) {
    return (
      <div className="my-[16px] mt-[16px] bg-sixth border-fifth border rounded-[4px] p-[24px]">
        <div className="animate-pulse">{t('loading', 'Loading...')}</div>
      </div>
    );
  }

  return (
    <div className="my-[16px] mt-[16px] bg-sixth border-fifth border rounded-[4px] p-[24px] flex flex-col gap-[24px]">
      <div className="mt-[4px]">{t('agent_settings', 'Agent Settings')}</div>
      <div className="flex items-center justify-between gap-[24px] mobile:flex-col mobile:items-stretch">
        <div className="flex flex-col flex-1">
          <div className="text-[14px]">
            {t('agent_openai_api_key', 'OpenAI API Key')}
          </div>
          <div className="text-[12px] text-textItemBlur">
            {t(
              'agent_openai_api_key_description',
              'The agent of this organization runs with this key. It is stored encrypted and cannot be shown again.'
            )}
          </div>
          <div className="text-[12px] mt-[4px]">
            {data?.apiKey
              ? t('agent_key_saved', 'Saved key: {{key}}', {
                  key: data.apiKey,
                })
              : t('agent_key_not_saved', 'No key saved, using the default')}
          </div>
        </div>
        <div className="w-[300px] mobile:w-full">
          <Input
            name="agentApiKey"
            label=""
            type="password"
            autoComplete="new-password"
            disableForm={true}
            removeError={true}
            placeholder={
              data?.apiKey
                ? t('agent_key_replace', 'Enter a new key to replace it')
                : 'sk-...'
            }
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            onKeyDown={saveOnEnter}
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-[24px] mobile:flex-col mobile:items-stretch">
        <div className="flex flex-col flex-1">
          <div className="text-[14px]">{t('agent_model', 'Model')}</div>
          <div className="text-[12px] text-textItemBlur">
            {t(
              'agent_model_description',
              'The OpenAI model the agent answers with, used only with your own API key. Leave it empty to use the default.'
            )}
          </div>
        </div>
        <div className="w-[300px] mobile:w-full">
          <Input
            name="agentModel"
            label=""
            disableForm={true}
            removeError={true}
            placeholder={data?.defaultModel}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            onKeyDown={saveOnEnter}
          />
        </div>
      </div>
      <div className="flex justify-end gap-[12px]">
        {(!!data?.apiKey || !!data?.model) && (
          <Button secondary={true} onClick={remove}>
            {t('remove', 'Remove')}
          </Button>
        )}
        <Button loading={saving} onClick={save}>
          {t('save', 'Save')}
        </Button>
      </div>
    </div>
  );
};

// Only the admins of the organization can see and change the settings
const AgentSettingsComponent = () => {
  const user = useUser();
  if (!user?.role || user.role === 'USER') {
    return null;
  }

  return <AgentSettingsForm />;
};

export default AgentSettingsComponent;
