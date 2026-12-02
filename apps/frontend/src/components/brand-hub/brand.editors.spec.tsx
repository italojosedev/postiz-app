// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

const state = vi.hoisted(() => ({
  editors: undefined as any,
  error: undefined as any,
  mutateEditors: undefined as any,
  mutatePermissions: undefined as any,
  fetch: undefined as any,
  toast: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandEditors: () => ({
    data: state.editors,
    error: state.error,
    mutate: state.mutateEditors,
  }),
  useBrandPermissions: () => ({
    data: { canEdit: true, canManageEditors: true },
    mutate: state.mutatePermissions,
  }),
  useBrandExport: () => ({ data: undefined as any, mutate: vi.fn() }),
  useBrandProducts: () => ({ data: undefined as any, mutate: vi.fn() }),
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

vi.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ backendUrl: 'https://api.example.test' }),
}));

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn() }),
}));

import { BrandEditors } from '@gitroom/frontend/components/brand-hub/brand.editors';

const member = (
  id: string,
  name: string | null,
  role: 'SUPERADMIN' | 'ADMIN' | 'USER',
  granted = false,
  userRole = false
) => {
  const permanent = role !== 'USER';
  return {
    id,
    name,
    email: `${id}@example.test`,
    role,
    permanent,
    granted,
    editor: permanent || granted || (userRole && role === 'USER'),
  };
};

const editors = (userRole = false, grantedUser = false) => ({
  userRole,
  members: [
    member('owner', 'Olivia Owner', 'SUPERADMIN'),
    member('admin', 'Adam Admin', 'ADMIN'),
    member('ursula', 'Ursula User', 'USER', grantedUser, userRole),
    member('nameless', null, 'USER', false, userRole),
  ],
});

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const row = (text: string) =>
  screen
    .getAllByTestId('brand-editor-member')
    .find((element) => within(element).queryByText(text)) as HTMLElement;

beforeEach(() => {
  state.editors = editors();
  state.error = undefined;
  state.mutateEditors = vi.fn(async () => undefined);
  state.mutatePermissions = vi.fn(async () => undefined);
  state.fetch = vi.fn(async () => jsonResponse(200, editors()));
  state.toast = vi.fn();
});

afterEach(() => {
  cleanup();
});

describe('BrandEditors', () => {
  it('lists the members with their role, permanent badge and switch', () => {
    render(<BrandEditors />);

    expect(screen.getByText('Brand Editors')).toBeTruthy();
    expect(screen.getByText('Members · Brand Editors: 2')).toBeTruthy();

    const owner = row('Olivia Owner');
    expect(within(owner).getByText('Super admin')).toBeTruthy();
    expect(within(owner).getByText('Always an editor')).toBeTruthy();
    expect(within(owner).queryByRole('switch')).toBeNull();

    const admin = row('Adam Admin');
    expect(within(admin).getByText('Admin')).toBeTruthy();
    expect(within(admin).getByText('Always an editor')).toBeTruthy();

    const ursula = row('Ursula User');
    expect(within(ursula).getByText('ursula@example.test')).toBeTruthy();
    expect(within(ursula).getByText('User')).toBeTruthy();
    const ursulaSwitch = within(ursula).getByRole('switch', {
      name: 'Brand Editor: Ursula User',
    });
    expect(ursulaSwitch.getAttribute('aria-checked')).toBe('false');

    // a member without a name shows the email
    expect(
      screen.getByRole('switch', {
        name: 'Brand Editor: nameless@example.test',
      })
    ).toBeTruthy();

    expect(
      screen
        .getByRole('switch', { name: 'Everyone with the User role' })
        .getAttribute('aria-checked')
    ).toBe('false');
    expect(screen.queryByText('Editor through the User role')).toBeNull();
  });

  it('shows the members who are editors through the User role', () => {
    state.editors = editors(true, true);
    render(<BrandEditors />);

    expect(
      screen
        .getByRole('switch', { name: 'Everyone with the User role' })
        .getAttribute('aria-checked')
    ).toBe('true');
    expect(screen.getByText('Members · Brand Editors: 4')).toBeTruthy();
    expect(
      within(row('Ursula User')).queryByText('Editor through the User role')
    ).toBeNull();
    expect(
      within(row('nameless@example.test')).getByText(
        'Editor through the User role'
      )
    ).toBeTruthy();
  });

  it('sends the User role change and revalidates the editors and permissions', async () => {
    const response = editors(true);
    state.fetch = vi.fn(async () => jsonResponse(200, response));
    render(<BrandEditors />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Everyone with the User role' })
      );
    });

    expect(state.fetch).toHaveBeenCalledWith('/brand-hub/editors', {
      method: 'PUT',
      body: JSON.stringify({ role: 'USER', granted: true }),
    });
    expect(state.mutateEditors).toHaveBeenCalledWith();
    expect(state.mutatePermissions).toHaveBeenCalled();
  });

  it('sends a member change with the member id', async () => {
    state.editors = editors(false, true);
    render(<BrandEditors />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Brand Editor: Ursula User' })
      );
    });

    expect(state.fetch).toHaveBeenCalledWith('/brand-hub/editors', {
      method: 'PUT',
      body: JSON.stringify({ userId: 'ursula', granted: false }),
    });
    expect(state.mutateEditors).toHaveBeenCalled();
    expect(state.mutatePermissions).toHaveBeenCalled();
  });

  it('disables a switch while its request runs', async () => {
    let answer: (response: Response) => void = () => undefined;
    state.fetch = vi.fn(
      () =>
        new Promise<Response>((r) => {
          answer = r;
        })
    );
    render(<BrandEditors />);
    const toggle = screen.getByRole('switch', {
      name: 'Brand Editor: Ursula User',
    }) as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(toggle.disabled).toBe(true);

    await act(async () => {
      answer(jsonResponse(200, editors()));
    });
    expect(toggle.disabled).toBe(false);
  });

  it('shows the server message of a refused change', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(404, { statusCode: 404, message: 'Member not found' })
    );
    render(<BrandEditors />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Brand Editor: Ursula User' })
      );
    });

    expect(state.toast).toHaveBeenCalledWith('Member not found', 'warning');
    expect(state.mutateEditors).not.toHaveBeenCalled();
    expect(state.mutatePermissions).not.toHaveBeenCalled();
  });

  it('warns and enables the switch again when the request fails', async () => {
    state.fetch = vi.fn(async () => {
      throw new Error('offline');
    });
    render(<BrandEditors />);
    const toggle = screen.getByRole('switch', {
      name: 'Brand Editor: Ursula User',
    }) as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(toggle);
    });

    expect(state.toast).toHaveBeenCalledWith(
      'The changes could not be saved.',
      'warning'
    );
    expect(toggle.disabled).toBe(false);
    expect(state.mutateEditors).not.toHaveBeenCalled();
    expect(state.mutatePermissions).not.toHaveBeenCalled();
  });

  it('shows the load failure when the editors could not be loaded', () => {
    state.editors = { statusCode: 403, message: 'Forbidden' };
    render(<BrandEditors />);

    expect(
      screen.getByText('The Brand Editors could not be loaded.')
    ).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('renders nothing while loading', () => {
    state.editors = undefined;
    const { container } = render(<BrandEditors />);
    expect(container.innerHTML).toBe('');
  });
});
