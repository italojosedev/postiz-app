// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({ action: undefined as any }));

vi.mock('@copilotkit/react-core', () => ({
  useLangGraphInterrupt: (action: any) => {
    state.action = action;
  },
}));

const t = (_key: string, value: string) => value;

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

import {
  actionName,
  AgentApproval,
} from '@gitroom/frontend/components/agents/agent.approval';

// What the bridge sends for deletePostTool, as a standard interrupt and as
// the legacy on_interrupt value
const standard = {
  id: 'mastra-approval::run-1::call-1',
  reason: 'mastra:tool_approval',
  toolCallId: 'call-1',
  metadata: {
    mastra: {
      type: 'mastra_tool_approval',
      toolName: 'deletePostTool',
      args: { id: 'post-1' },
      runId: 'run-1',
    },
  },
};
const legacy = JSON.stringify({
  type: 'mastra_tool_approval',
  toolCallId: 'call-1',
  toolName: 'deletePostTool',
  args: { id: 'post-1' },
  runId: 'run-1',
});

const agentMetadata = { agentName: 'postiz' };

const renderPrompt = (value: any) => {
  const resolve = vi.fn();
  const element = state.action.render({ event: { value }, result: null, resolve });
  render(<>{element}</>);
  return resolve;
};

describe('AgentApproval', () => {
  beforeEach(() => {
    state.action = undefined;
    render(<AgentApproval />);
  });

  afterEach(() => cleanup());

  it('listens to the postiz agent', () => {
    expect(state.action.agentId).toBe('postiz');
  });

  it('names the action and shows its arguments', () => {
    renderPrompt(standard);

    expect(screen.getByText('Approve this action?')).toBeTruthy();
    expect(screen.getByTestId('agent-approval-action').textContent).toBe(
      'Delete post'
    );
    expect(screen.queryByText(/"id": "post-1"/)).toBeNull();
    fireEvent.click(screen.getByText('Details'));
    expect(screen.getByText(/"id": "post-1"/)).toBeTruthy();
  });

  it('approves with { approved: true }', () => {
    const resolve = renderPrompt(standard);

    fireEvent.click(screen.getByText('Approve'));

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith({ approved: true });
  });

  it('declines with { approved: false }', () => {
    const resolve = renderPrompt(legacy);

    fireEvent.click(screen.getByText('Decline'));
    fireEvent.click(screen.getByText('Approve'));

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith({ approved: false });
  });

  it('only handles tool approvals', () => {
    const enabled = (eventValue: any) =>
      state.action.enabled({ eventValue, agentMetadata });

    expect(enabled(standard)).toBe(true);
    expect(enabled(JSON.parse(legacy))).toBe(true);
    expect(enabled(legacy)).toBe(true);
    expect(
      enabled({
        ...standard,
        metadata: { mastra: { type: 'mastra_suspend', toolName: 'x' } },
      })
    ).toBe(false);
    expect(enabled({ type: 'mastra_suspend', toolName: 'x' })).toBe(false);
    expect(enabled('approved')).toBe(false);
    expect(enabled(undefined)).toBe(false);
  });

  it('derives the action name from any tool name', () => {
    expect(actionName('deletePostTool')).toBe('Delete post');
    expect(actionName('postSettingsTool')).toBe('Post settings');
    expect(actionName('integrationSchedulePostTool')).toBe(
      'Integration schedule post'
    );
    expect(actionName('triggerTool')).toBe('Trigger');
  });
});
