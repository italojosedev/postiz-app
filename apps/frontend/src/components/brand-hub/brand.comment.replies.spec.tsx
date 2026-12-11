// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

const state = vi.hoisted(() => ({
  dna: undefined as any,
  permissions: undefined as any,
  monitors: undefined as any,
  mutateDna: undefined as any,
  mutateExport: undefined as any,
  fetch: undefined as any,
  toast: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandDna: () => ({ data: state.dna, mutate: state.mutateDna }),
  useBrandPermissions: () => ({ data: state.permissions }),
  useBrandExport: () => ({ mutate: state.mutateExport }),
}));

vi.mock('@gitroom/frontend/components/comments/comments.hooks', () => ({
  useCommentMonitors: () => ({ data: state.monitors }),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => state.fetch,
}));

const t = (_key: string, value: string, vars: Record<string, any> = {}) =>
  value.replace(/{{(\w+)}}/g, (_, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: state.toast }),
}));

import { BrandCommentReplies } from '@gitroom/frontend/components/brand-hub/brand.comment.replies';

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const rules = () => ({
  autoReply: true,
  scope: 'questions',
  instructionsMd: 'Be kind.',
  blockedHandles: ['spammer'],
  blockedEmails: ['a@b.com'],
  skipTones: ['offensive', 'spam'],
  updatedAt: null,
  updatedBy: null,
});

const saveButton = () =>
  screen.getByText('Save changes').closest('button') as HTMLButtonElement;
const handlesInput = () =>
  screen.getByLabelText('Blocked @ handles') as HTMLInputElement;
const emailsInput = () =>
  screen.getByLabelText('Blocked e-mails') as HTMLInputElement;
const instructions = () =>
  screen.getByLabelText('Reply instructions') as HTMLTextAreaElement;

const renderTab = (onDirtyChange = vi.fn()) => {
  render(<BrandCommentReplies onDirtyChange={onDirtyChange} />);
  return onDirtyChange;
};

beforeEach(() => {
  state.dna = { commentReplies: rules() };
  state.permissions = { canEdit: true, canManageEditors: true };
  state.monitors = { channels: [], autoReply: true, ownAiKey: true };
  state.mutateDna = vi.fn(async () => undefined);
  state.mutateExport = vi.fn();
  state.fetch = vi.fn();
  state.toast = vi.fn();
});

afterEach(() => {
  cleanup();
});

describe('BrandCommentReplies', () => {
  it('shows the saved rules', () => {
    renderTab();

    expect(
      (
        screen.getByRole('switch', {
          name: 'The AI answers comments on its own',
        }) as HTMLButtonElement
      ).getAttribute('aria-checked')
    ).toBe('true');
    expect(
      (screen.getByLabelText('Only questions') as HTMLInputElement).checked
    ).toBe(true);
    expect(instructions().value).toBe('Be kind.');
    expect(screen.getByText('spammer')).toBeTruthy();
    expect(screen.getByText('a@b.com')).toBeTruthy();
    expect(
      (screen.getByLabelText('Offensive') as HTMLInputElement).checked
    ).toBe(true);
    expect(
      (screen.getByLabelText('Complaint') as HTMLInputElement).checked
    ).toBe(false);
    expect(screen.getByText('4992 left')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('saving sends the whole rules', async () => {
    const saved = { ...state.dna, commentReplies: rules() };
    state.fetch.mockResolvedValue(jsonResponse(200, saved));
    const onDirtyChange = renderTab();

    fireEvent.click(screen.getByLabelText('Complaint'));
    expect(saveButton().disabled).toBe(false);

    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.fetch).toHaveBeenCalledWith('/brand-hub/comment-replies', {
      method: 'PUT',
      body: JSON.stringify({
        autoReply: true,
        scope: 'questions',
        instructionsMd: 'Be kind.',
        blockedHandles: ['spammer'],
        blockedEmails: ['a@b.com'],
        skipTones: ['offensive', 'spam', 'complaint'],
      }),
    });
    expect(state.mutateDna).toHaveBeenCalledWith(saved, { revalidate: false });
    expect(state.mutateExport).toHaveBeenCalled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('shows the toast when saving fails', async () => {
    state.fetch.mockResolvedValue(jsonResponse(400, { message: ['Too long'] }));
    renderTab();

    fireEvent.click(screen.getByLabelText('Complaint'));
    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.toast).toHaveBeenCalledWith('Too long', 'warning');
    expect(state.mutateDna).not.toHaveBeenCalled();
  });

  it('typing @Fulano adds the chip fulano', () => {
    renderTab();

    fireEvent.change(handlesInput(), { target: { value: '@Fulano' } });
    fireEvent.keyDown(handlesInput(), { key: 'Enter' });
    expect(screen.getByText('fulano')).toBeTruthy();

    fireEvent.change(handlesInput(), { target: { value: ' @Beltrano ' } });
    fireEvent.keyDown(handlesInput(), { key: ',' });
    expect(screen.getByText('beltrano')).toBeTruthy();
    expect(handlesInput().value).toBe('');
  });

  it('a blocked handle or e-mail cannot be longer than the server allows', () => {
    renderTab();

    expect(handlesInput().maxLength).toBe(100);
    expect(emailsInput().maxLength).toBe(254);
  });

  it('the e-mail list shows it is not used yet', () => {
    renderTab();

    expect(
      screen.getByText('Not used on Instagram and YouTube yet')
    ).toBeTruthy();

    fireEvent.change(emailsInput(), { target: { value: 'Joe@Mail.com' } });
    fireEvent.keyDown(emailsInput(), { key: 'Enter' });
    expect(screen.getByText('joe@mail.com')).toBeTruthy();
  });

  it('a reader without the right sees no save button and disabled fields', () => {
    state.permissions = { canEdit: false, canManageEditors: false };
    renderTab();

    expect(screen.queryByText('Save changes')).toBeNull();
    expect(
      (
        screen.getByRole('switch', {
          name: 'The AI answers comments on its own',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (screen.getByLabelText('Complaint') as HTMLInputElement).disabled
    ).toBe(true);
    expect(
      (screen.getByLabelText('Only questions') as HTMLInputElement).disabled
    ).toBe(true);
    expect(instructions().readOnly).toBe(true);
    expect(handlesInput().readOnly).toBe(true);
    expect(emailsInput().readOnly).toBe(true);
    expect(screen.queryByLabelText('Remove')).toBeNull();
  });

  it('the AI key notice shows only without an own key', () => {
    state.monitors = undefined;
    renderTab();
    expect(
      screen.queryByText('Automatic replies need your own AI key')
    ).toBeNull();
    cleanup();

    state.monitors = { channels: [], autoReply: true, ownAiKey: true };
    renderTab();
    expect(
      screen.queryByText('Automatic replies need your own AI key')
    ).toBeNull();
    cleanup();

    state.monitors = { channels: [], autoReply: true, ownAiKey: false };
    renderTab();
    const link = screen
      .getByText('Automatic replies need your own AI key')
      .closest('a');
    expect(link?.getAttribute('href')).toBe('/settings?tab=agents');
  });

  it('leaving with unsaved changes reports dirty', () => {
    const onDirtyChange = renderTab();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    fireEvent.change(instructions(), { target: { value: 'Be brief.' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    fireEvent.change(instructions(), { target: { value: 'Be kind.' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});
