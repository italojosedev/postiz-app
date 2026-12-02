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
  search: '',
  replace: undefined as any,
  push: undefined as any,
  deleteDialog: undefined as any,
  permissions: undefined as any,
  permissionsError: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandPermissions: () => ({
    data: state.permissions,
    error: state.permissionsError,
  }),
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand.editors', () => ({
  BrandEditors: () => <div data-testid="brand-editors">editors</div>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: state.replace, push: state.push }),
  useSearchParams: () => new URLSearchParams(state.search),
}));

const t = (_key: string, value: string) => value;

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: (...args: any[]): Promise<boolean> =>
    state.deleteDialog(...args),
}));

vi.mock('@gitroom/frontend/components/launches/launches.component', () => ({
  SVGLine: (): null => null,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand.document.editor', () => ({
  BrandDocumentEditor: ({
    section,
    onDirtyChange,
  }: {
    section: string;
    onDirtyChange: (dirty: boolean) => void;
  }) => (
    <div>
      <div data-testid="editor">{section}</div>
      <button onClick={() => onDirtyChange(true)}>make dirty</button>
    </div>
  ),
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand.visual.identity', () => ({
  BrandVisualIdentity: ({
    onDirtyChange,
  }: {
    onDirtyChange: (dirty: boolean) => void;
  }) => (
    <div>
      <div data-testid="visual-identity">visual identity</div>
      <button onClick={() => onDirtyChange(true)}>make kit dirty</button>
    </div>
  ),
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand.products', () => ({
  BrandProducts: ({
    onDirtyChange,
  }: {
    onDirtyChange: (dirty: boolean) => void;
  }) => (
    <div>
      <div data-testid="products">products</div>
      <button onClick={() => onDirtyChange(true)}>make products dirty</button>
    </div>
  ),
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand.context.export', () => ({
  BrandContextExport: ({ onOpenTab }: { onOpenTab: (tab: string) => void }) => (
    <div>
      <div data-testid="context-export">export</div>
      <button onClick={() => onOpenTab('positioning')}>open positioning</button>
    </div>
  ),
}));

import { BrandHubComponent } from '@gitroom/frontend/components/brand-hub/brand-hub.component';

const tab = (label: string) => screen.getAllByText(label)[0];

const renderHub = () =>
  render(
    <div>
      <a href="/media">Media link</a>
      <BrandHubComponent />
    </div>
  );

beforeEach(() => {
  state.search = '';
  state.replace = vi.fn();
  state.push = vi.fn();
  state.deleteDialog = vi.fn(async () => true);
  state.permissions = { canEdit: true, canManageEditors: true };
  state.permissionsError = undefined;
});

afterEach(() => {
  cleanup();
});

describe('BrandHubComponent', () => {
  it('hides the Brand Editors entry from a member who cannot manage them', () => {
    state.permissions = { canEdit: true, canManageEditors: false };
    renderHub();
    expect(screen.queryByText('Brand Editors')).toBeNull();
  });

  it('shows the Brand Editors entry to a manager and opens it', async () => {
    renderHub();

    await act(async () => {
      fireEvent.click(tab('Brand Editors'));
    });

    expect(state.replace).toHaveBeenCalledWith('/brand?tab=brand-editors');
    expect(screen.getByTestId('brand-editors')).toBeTruthy();
  });

  it('opens ?tab=brand-editors for a manager', () => {
    state.search = 'tab=brand-editors';
    renderHub();
    expect(screen.getByTestId('brand-editors')).toBeTruthy();
  });

  it('falls back to Brand Voice from ?tab=brand-editors for a non-manager', () => {
    state.search = 'tab=brand-editors';
    state.permissions = { canEdit: false, canManageEditors: false };
    renderHub();

    expect(screen.queryByTestId('brand-editors')).toBeNull();
    expect(state.replace).toHaveBeenCalledWith('/brand?tab=brand-voice');
    expect(screen.getByTestId('editor').textContent).toBe('brand-voice');
  });

  it('falls back to Brand Voice from ?tab=brand-editors when the permissions fail', () => {
    state.search = 'tab=brand-editors';
    state.permissions = undefined;
    state.permissionsError = new Error('offline');
    renderHub();

    expect(screen.queryByTestId('brand-editors')).toBeNull();
    expect(state.replace).toHaveBeenCalledWith('/brand?tab=brand-voice');
    expect(screen.getByTestId('editor').textContent).toBe('brand-voice');
  });

  it('waits for the permissions before opening ?tab=brand-editors', () => {
    state.search = 'tab=brand-editors';
    state.permissions = undefined;
    renderHub();

    expect(screen.queryByTestId('brand-editors')).toBeNull();
    expect(state.replace).not.toHaveBeenCalled();
  });

  it('opens the tab from the URL', () => {
    state.search = 'tab=positioning';
    renderHub();
    expect(screen.getByTestId('editor').textContent).toBe('positioning');
  });

  it('falls back to Brand Voice for an unknown tab', () => {
    state.search = 'tab=nope';
    renderHub();
    expect(screen.getByTestId('editor').textContent).toBe('brand-voice');
  });

  it('switches a clean tab without a dialog and updates the URL', async () => {
    renderHub();

    await act(async () => {
      fireEvent.click(tab('Positioning'));
    });

    expect(state.deleteDialog).not.toHaveBeenCalled();
    expect(state.replace).toHaveBeenCalledWith('/brand?tab=positioning');
    expect(screen.getByTestId('editor').textContent).toBe('positioning');
  });

  it('renders the Products screen for its tab', async () => {
    renderHub();

    await act(async () => {
      fireEvent.click(tab('Products'));
    });

    expect(screen.queryByTestId('editor')).toBeNull();
    expect(screen.getByTestId('products')).toBeTruthy();
    expect(state.replace).toHaveBeenCalledWith('/brand?tab=products');
  });

  it('asks before leaving Products with unsaved changes', async () => {
    state.deleteDialog = vi.fn(async () => false);
    state.search = 'tab=products';
    renderHub();
    fireEvent.click(screen.getByText('make products dirty'));

    await act(async () => {
      fireEvent.click(tab('Positioning'));
    });

    expect(state.deleteDialog).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('products')).toBeTruthy();
  });

  it('renders the Visual Identity screen for its tab', () => {
    state.search = 'tab=visual-identity';
    renderHub();

    expect(screen.getByTestId('visual-identity')).toBeTruthy();
    expect(screen.queryByTestId('editor')).toBeNull();
    expect(screen.queryByTestId('products')).toBeNull();
  });

  it('asks before leaving a Visual Identity with unsaved changes', async () => {
    state.deleteDialog = vi.fn(async () => false);
    state.search = 'tab=visual-identity';
    renderHub();
    fireEvent.click(screen.getByText('make kit dirty'));

    await act(async () => {
      fireEvent.click(tab('Positioning'));
    });

    expect(state.deleteDialog).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('visual-identity')).toBeTruthy();
  });

  it('renders the export screen for the context-export tab', () => {
    state.search = 'tab=context-export';
    renderHub();

    expect(screen.getByTestId('context-export')).toBeTruthy();
    expect(screen.queryByTestId('editor')).toBeNull();
    expect(screen.queryByTestId('products')).toBeNull();
  });

  it('opens a tab from the export screen through the hub switch', async () => {
    state.search = 'tab=context-export';
    renderHub();

    await act(async () => {
      fireEvent.click(screen.getByText('open positioning'));
    });

    expect(state.replace).toHaveBeenCalledWith('/brand?tab=positioning');
    expect(screen.getByTestId('editor').textContent).toBe('positioning');
  });

  it('keeps the tab when the user stays', async () => {
    state.deleteDialog = vi.fn(async () => false);
    renderHub();
    fireEvent.click(screen.getByText('make dirty'));

    await act(async () => {
      fireEvent.click(tab('Positioning'));
    });

    expect(state.deleteDialog).toHaveBeenCalledTimes(1);
    expect(state.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('editor').textContent).toBe('brand-voice');
  });

  it('switches the tab when the user leaves', async () => {
    renderHub();
    fireEvent.click(screen.getByText('make dirty'));

    await act(async () => {
      fireEvent.click(tab('Positioning'));
    });

    expect(state.deleteDialog).toHaveBeenCalledTimes(1);
    expect(state.replace).toHaveBeenCalledWith('/brand?tab=positioning');
    expect(screen.getByTestId('editor').textContent).toBe('positioning');
  });

  it('stops an internal link while dirty and follows it only after confirm', async () => {
    let answer: (leave: boolean) => void = () => undefined;
    state.deleteDialog = vi.fn(
      () =>
        new Promise<boolean>((r) => {
          answer = r;
        })
    );
    renderHub();
    fireEvent.click(screen.getByText('make dirty'));

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      screen.getByText('Media link').dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(state.deleteDialog).toHaveBeenCalledTimes(1);
    expect(state.push).not.toHaveBeenCalled();

    await act(async () => {
      answer(true);
    });

    expect(state.push).toHaveBeenCalledWith('/media');
  });

  it('does not follow the link when the user stays', async () => {
    state.deleteDialog = vi.fn(async () => false);
    renderHub();
    fireEvent.click(screen.getByText('make dirty'));

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      screen.getByText('Media link').dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(state.push).not.toHaveBeenCalled();
  });

  it('does not intercept a link while clean', async () => {
    renderHub();

    // records what the guard did, then stops jsdom from navigating
    let prevented: boolean | undefined;
    const link = screen.getByText('Media link');
    link.addEventListener('click', (e) => {
      prevented = e.defaultPrevented;
      e.preventDefault();
    });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      link.dispatchEvent(event);
    });

    expect(prevented).toBe(false);
    expect(state.deleteDialog).not.toHaveBeenCalled();
    expect(state.push).not.toHaveBeenCalled();
  });
});
