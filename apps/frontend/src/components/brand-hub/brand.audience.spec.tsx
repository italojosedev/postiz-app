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
  mutateDna: undefined as any,
  fetch: undefined as any,
  toast: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandDna: () => ({ data: state.dna, mutate: state.mutateDna }),
  useBrandPermissions: () => ({ data: state.permissions }),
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

import { BrandAudience } from '@gitroom/frontend/components/brand-hub/brand.audience';

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const saveButton = () =>
  screen.getByText('Save changes').closest('button') as HTMLButtonElement;
const ageMin = () => screen.getByLabelText('Age from') as HTMLInputElement;
const ageMax = () => screen.getByLabelText('Age to') as HTMLInputElement;
const interestInput = () =>
  screen.getByLabelText('Interests') as HTMLInputElement;

const renderAudience = (onDirtyChange = vi.fn()) => {
  render(<BrandAudience onDirtyChange={onDirtyChange} />);
  return onDirtyChange;
};

beforeEach(() => {
  state.dna = {
    audience: { ageMin: 25, ageMax: 45, interests: ['Marketing', 'SaaS'] },
  };
  state.permissions = { canEdit: true, canManageEditors: true };
  state.mutateDna = vi.fn(async () => undefined);
  state.fetch = vi.fn();
  state.toast = vi.fn();
});

afterEach(() => {
  cleanup();
});

describe('BrandAudience', () => {
  it('shows the saved ages and interests', () => {
    renderAudience();

    expect(ageMin().value).toBe('25');
    expect(ageMax().value).toBe('45');
    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.getByText('SaaS')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('adds an interest with Enter and removes it with its ×', () => {
    renderAudience();

    fireEvent.change(interestInput(), { target: { value: 'Design' } });
    fireEvent.keyDown(interestInput(), { key: 'Enter' });
    expect(screen.getByText('Design')).toBeTruthy();
    expect(interestInput().value).toBe('');

    fireEvent.click(screen.getAllByLabelText('Remove')[0]);
    expect(screen.queryByText('Marketing')).toBeNull();
    expect(screen.getByText('SaaS')).toBeTruthy();
  });

  it('saves through PUT /brand-hub/audience', async () => {
    const saved = {
      audience: { ageMin: 30, ageMax: 45, interests: ['Marketing', 'SaaS'] },
    };
    state.fetch.mockResolvedValue(jsonResponse(200, saved));
    const onDirtyChange = renderAudience();

    fireEvent.change(ageMin(), { target: { value: '30' } });
    expect(saveButton().disabled).toBe(false);

    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.fetch).toHaveBeenCalledWith('/brand-hub/audience', {
      method: 'PUT',
      body: JSON.stringify({
        ageMin: 30,
        ageMax: 45,
        interests: ['Marketing', 'SaaS'],
      }),
    });
    expect(state.mutateDna).toHaveBeenCalledWith(
      { ...state.dna, audience: saved.audience },
      { revalidate: false }
    );
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(saveButton().disabled).toBe(true);
  });

  it('blocks save when only one age is filled', () => {
    renderAudience();

    fireEvent.change(ageMax(), { target: { value: '' } });

    expect(saveButton().disabled).toBe(true);
    expect(
      screen.getByText(
        'Use ages from 13 to 65, both filled or both empty, with the first not above the second.'
      )
    ).toBeTruthy();
  });

  it('is read-only without edit permission', () => {
    state.permissions = { canEdit: false, canManageEditors: false };
    renderAudience();

    expect(screen.queryByText('Save changes')).toBeNull();
    expect(ageMin().readOnly).toBe(true);
    expect(interestInput().readOnly).toBe(true);
    expect(screen.queryByLabelText('Remove')).toBeNull();
  });

  it('reports dirty state to the tab guard', () => {
    const onDirtyChange = renderAudience();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    fireEvent.change(ageMax(), { target: { value: '50' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });
});
