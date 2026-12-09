// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const state = vi.hoisted(() => ({
  copilotKit: undefined as any,
  copilotChat: undefined as any,
  open: undefined as any,
}));

vi.mock('@copilotkit/react-core', () => ({
  CopilotKit: (props: any) => {
    state.copilotKit = props;
    return props.children;
  },
  useCopilotAction: () => undefined,
  useCopilotMessagesContext: () => ({ messages: [], setMessages: () => {} }),
}));

vi.mock('@copilotkit/react-ui', () => ({
  CopilotChat: (props: any) => {
    state.copilotChat = props;
    return null;
  },
}));

vi.mock('@copilotkit/runtime-client-gql', () => ({ TextMessage: class {} }));

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: () => {} }),
  useDecisionModal: () => ({ open: state.open }),
}));

vi.mock('@gitroom/frontend/components/agents/agent', async () => {
  const { createContext } = await vi.importActual<typeof React>('react');
  return {
    MediaPortal: () => null,
    PropertiesContext: createContext({ properties: [] }),
  };
});

vi.mock('@gitroom/frontend/components/agents/agent.input', () => ({
  Input: () => null,
}));
vi.mock('@gitroom/frontend/components/agents/agent.approval', () => ({
  AgentApproval: () => null,
}));
vi.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({
  AddEditModal: () => null,
}));
vi.mock(
  '@gitroom/frontend/components/launches/helpers/use.existing.data',
  () => ({
    ExistingDataContextProvider: () => null,
  })
);
vi.mock('@gitroom/frontend/components/layout/set.timezone', () => ({
  fromUtc: () => undefined,
}));
vi.mock('@gitroom/frontend/app/(app)/auth/return.url.component', () => ({
  useReturnUrl: () => ({ getAndClear: () => null }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: async () => false,
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async () => ({ json: async () => ({ messages: [] }) }),
  FetchWrapperComponent: (props: any) => props.children,
}));
vi.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ backendUrl: 'http://backend' }),
}));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'new' }) }));

const t = (_key: string, value: string) => value;
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

import { setLoadedOrg } from '@gitroom/helpers/utils/custom.fetch.func';
import { AgentChat } from '@gitroom/frontend/components/agents/agent.chat';

const httpError = (status: number, payload: unknown) => ({
  error: Object.assign(new Error(`HTTP ${status}`), { status, payload }),
});

describe('AgentChat', () => {
  let close: (value: boolean) => void;

  beforeEach(() => {
    state.open = vi.fn(
      () =>
        new Promise<boolean>((res) => {
          close = res;
        })
    );
    setLoadedOrg('org-a');
    render(<AgentChat />);
  });

  afterEach(() => cleanup());

  it('sends the Organization the page loaded with', () => {
    expect(state.copilotKit.headers).toEqual({ 'x-loaded-org': 'org-a' });
    expect(state.copilotKit.runtimeUrl).toBe('http://backend/copilot/agent');
  });

  it('opens the Reload dialog once for the stale-tab 409', async () => {
    const mismatch = httpError(409, { code: 'loaded_org_mismatch' });

    await act(async () => {
      state.copilotChat.onError(mismatch);
      state.copilotChat.onError(mismatch);
    });

    expect(state.open).toHaveBeenCalledTimes(1);
    expect(state.open.mock.calls[0][0]).toMatchObject({
      title: 'Organization changed',
      description: 'Your active organization changed. Reload to continue.',
    });

    await act(async () => close(false));
  });

  it('ignores any other error', async () => {
    await act(async () => {
      state.copilotChat.onError(httpError(409, { message: 'other' }));
      state.copilotChat.onError(
        httpError(500, { code: 'loaded_org_mismatch' })
      );
      state.copilotChat.onError({ error: new Error('network') });
    });

    expect(state.open).not.toHaveBeenCalled();
  });
});
