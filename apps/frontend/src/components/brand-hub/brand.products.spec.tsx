// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

const state = vi.hoisted(() => ({
  products: undefined as any,
  permissions: undefined as any,
  mutateProducts: undefined as any,
  mutateExport: undefined as any,
  fetch: undefined as any,
  toast: undefined as any,
  deleteDialog: undefined as any,
  modal: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandProducts: () => ({
    data: state.products,
    mutate: state.mutateProducts,
  }),
  useBrandPermissions: () => ({ data: state.permissions }),
  useBrandExport: () => ({
    data: undefined as any,
    mutate: state.mutateExport,
  }),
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

vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: (...args: any[]): Promise<boolean> =>
    state.deleteDialog(...args),
}));

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({
    openModal: (params: any) => {
      state.modal = params;
    },
  }),
}));

import { BrandProducts } from '@gitroom/frontend/components/brand-hub/brand.products';

const MB = 1024 * 1024;

const asset = (id: string, kind = 'reference') => ({
  id,
  kind,
  name: `${id}.png`,
  contentType: 'image/png',
  url: `https://cdn.example.test/${id}.png`,
});

const product = (id: string, name: string, assets: any[] = []) => ({
  id,
  name,
  description: `${name} description`,
  valueProposition: '## Pains it solves\n- Posting by hand.',
  landingUrl: null as string | null,
  active: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  updatedBy: 'Daniel Silva',
  assets,
});

const threeProducts = () => [
  product('p1', 'Postiz Cloud', [asset('a1'), asset('a2', 'cutout')]),
  product('p2', 'Postiz Agent'),
  product('p3', 'Postiz Self-hosted'),
];

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const pngFile = (name: string, size?: number) => {
  const file = new File(['png'], name, { type: 'image/png' });
  if (size !== undefined) {
    Object.defineProperty(file, 'size', { value: size });
  }
  return file;
};

const chooseFiles = (label: string, files: File[], root: HTMLElement) => {
  const input = within(root)
    .getByText(label)
    .closest('label')!
    .querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files } });
};

const button = (label: string, root: HTMLElement = document.body) =>
  within(root).getByText(label).closest('button') as HTMLButtonElement;

const editor = () => screen.getByTestId('brand-product-editor');

const field = (label: string, root: HTMLElement = editor()) =>
  within(root).getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;

const renderScreen = (onDirtyChange = vi.fn()) => {
  const result = render(<BrandProducts onDirtyChange={onDirtyChange} />);
  return { ...result, onDirtyChange };
};

// Renders the children the screen passed to openModal
const renderModal = () => {
  const close = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(<>{state.modal.children(close)}</>, { container });
  return { close, modal: container };
};

const createObjectURL = URL.createObjectURL;
const revokeObjectURL = URL.revokeObjectURL;

beforeEach(() => {
  state.products = threeProducts();
  state.permissions = { canEdit: true, canManageEditors: true };
  state.mutateProducts = vi.fn(async () => undefined);
  state.mutateExport = vi.fn(async () => undefined);
  state.fetch = vi.fn();
  state.toast = vi.fn();
  state.deleteDialog = vi.fn(async () => true);
  state.modal = undefined;
  URL.createObjectURL = vi.fn(() => 'blob:local/1');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

describe('BrandProducts', () => {
  it('lists the Products and fills the editor with the first one', () => {
    const { container } = renderScreen();

    expect(screen.getByText('Products (3)')).toBeTruthy();
    expect(screen.getByText('Add a product')).toBeTruthy();
    expect(screen.getByTestId('brand-product-card-p1')).toBeTruthy();
    expect(screen.getByTestId('brand-product-card-p2')).toBeTruthy();
    expect(screen.getByTestId('brand-product-card-p3')).toBeTruthy();
    expect(screen.getByText('Postiz Agent description')).toBeTruthy();

    expect(field('Name').value).toBe('Postiz Cloud');
    expect(field('Description').value).toBe('Postiz Cloud description');
    expect(field('Value proposition').value).toBe(
      '## Pains it solves\n- Posting by hand.'
    );
    expect(within(editor()).getByText('Markdown')).toBeTruthy();
    expect(within(editor()).getByText('Media assets')).toBeTruthy();
    expect(within(editor()).getByText('Reference')).toBeTruthy();
    expect(within(editor()).getByText('Cutout')).toBeTruthy();
    expect(within(editor()).getByText('Add file')).toBeTruthy();
    expect(within(editor()).getByText('Delete product')).toBeTruthy();
    expect(button('Discard', editor()).disabled).toBe(true);
    expect(button('Save changes', editor())).toBeTruthy();

    // the card thumbnail is the first asset, every image through img
    const images = Array.from(container.querySelectorAll('img'));
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      'https://cdn.example.test/a1.png',
      'https://cdn.example.test/a1.png',
      'https://cdn.example.test/a2.png',
    ]);
  });

  it('toggles a card at once and revalidates the list and the export', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(200, { ...threeProducts()[1], active: false })
    );
    renderScreen();

    await act(async () => {
      fireEvent.click(
        within(screen.getByTestId('brand-product-card-p2')).getByRole('switch')
      );
    });

    expect(state.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = state.fetch.mock.calls[0];
    expect(url).toBe('/brand-hub/products/p2/active');
    expect(options.method).toBe('PATCH');
    expect(JSON.parse(options.body)).toEqual({ active: false });
    expect(state.mutateProducts).toHaveBeenCalled();
    expect(state.mutateExport).toHaveBeenCalled();
    // the card toggle never selects the card
    expect(field('Name').value).toBe('Postiz Cloud');
  });

  it('toasts a refused toggle and leaves the list unchanged', async () => {
    state.products[1].active = false;
    state.fetch = vi.fn(async () =>
      jsonResponse(400, {
        message:
          'The context export would be 61,200 characters. The limit is 60,000.',
      })
    );
    renderScreen();

    await act(async () => {
      fireEvent.click(
        within(screen.getByTestId('brand-product-card-p2')).getByRole('switch')
      );
    });

    expect(state.toast).toHaveBeenCalledWith(
      'The context export would be 61,200 characters. The limit is 60,000.',
      'warning'
    );
    expect(state.mutateProducts).not.toHaveBeenCalled();
    expect(state.mutateExport).not.toHaveBeenCalled();
  });

  it('toggles from the editor too, never as part of the draft', async () => {
    state.fetch = vi.fn(async () => jsonResponse(200, {}));
    renderScreen();

    await act(async () => {
      fireEvent.click(within(editor()).getByRole('switch'));
    });

    expect(state.fetch.mock.calls[0][0]).toBe('/brand-hub/products/p1/active');
    expect(within(editor()).queryByText('Unsaved changes')).toBeNull();
  });

  it('saves fields, removed assets and queued files in that order', async () => {
    state.fetch = vi.fn(async (url: string, options: any) => {
      if (options.method === 'PUT') {
        return jsonResponse(200, {
          ...threeProducts()[0],
          name: 'Postiz Cloud Pro',
        });
      }
      if (options.method === 'DELETE') {
        return jsonResponse(200, {});
      }
      return jsonResponse(201, {
        files: [{ name: 'hero.png', kind: 'cutout', id: 'a9', url: 'x' }],
      });
    });
    const { onDirtyChange } = renderScreen();

    fireEvent.change(field('Name'), { target: { value: 'Postiz Cloud Pro' } });
    chooseFiles('Add file', [pngFile('hero.png')], editor());
    const queued = screen.getByTestId('brand-product-queued');
    fireEvent.click(within(queued).getByText('Cutout'));
    fireEvent.click(
      within(screen.getByTestId('brand-product-asset-a1')).getByText('Remove')
    );

    expect(screen.queryByTestId('brand-product-asset-a1')).toBeNull();
    expect(within(editor()).getByText('Unsaved changes')).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() => expect(state.fetch).toHaveBeenCalledTimes(3));
    const calls = state.fetch.mock.calls;
    expect(calls[0][0]).toBe('/brand-hub/products/p1');
    expect(calls[0][1].method).toBe('PUT');
    expect(JSON.parse(calls[0][1].body)).toEqual({
      name: 'Postiz Cloud Pro',
      description: 'Postiz Cloud description',
      valueProposition: '## Pains it solves\n- Posting by hand.',
      landingUrl: '',
    });
    expect(calls[1][0]).toBe('/brand-hub/products/p1/assets/a1');
    expect(calls[1][1].method).toBe('DELETE');
    expect(calls[2][0]).toBe('/brand-hub/products/p1/assets');
    expect(calls[2][1].method).toBe('POST');
    const body = calls[2][1].body as FormData;
    expect(body.getAll('cutout')).toHaveLength(1);
    expect(body.getAll('reference')).toHaveLength(0);

    await waitFor(() =>
      expect(within(editor()).queryByText('Unsaved changes')).toBeNull()
    );
    expect(screen.queryByTestId('brand-product-queued')).toBeNull();
    expect(state.mutateProducts).toHaveBeenCalled();
    expect(state.mutateExport).toHaveBeenCalled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('shows a refused field under it and sends nothing else', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(400, {
        message: '1 thing needs fixing before you can save',
        errors: [
          { path: 'name', message: 'A product with this name already exists.' },
        ],
      })
    );
    renderScreen();

    fireEvent.change(field('Name'), { target: { value: 'Postiz Agent' } });
    fireEvent.click(
      within(screen.getByTestId('brand-product-asset-a1')).getByText('Remove')
    );

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() =>
      expect(
        screen.getByText('A product with this name already exists.')
      ).toBeTruthy()
    );
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.toast).not.toHaveBeenCalled();
    expect(state.mutateProducts).not.toHaveBeenCalled();
    expect(within(editor()).getByText('Unsaved changes')).toBeTruthy();
  });

  it('toasts a refusal that is not about a field', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(400, { message: 'The context export would be too big.' })
    );
    renderScreen();

    fireEvent.change(field('Name'), { target: { value: 'Postiz Cloud 2' } });
    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        'The context export would be too big.',
        'warning'
      )
    );
  });

  it('pre-checks files before any request and blocks Save', async () => {
    state.products[0].assets = Array.from({ length: 19 }, (_, index) =>
      asset(`s${index}`)
    );
    renderScreen();

    const big = pngFile('big.png', 12 * MB);
    const video = new File(['mp4'], 'clip.mp4', { type: 'video/mp4' });
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    Object.defineProperty(svg, 'size', { value: 210 * 1024 });
    chooseFiles(
      'Add file',
      [big, video, svg, pngFile('ok.png'), pngFile('extra.png')],
      editor()
    );

    expect(
      screen.getByText('This file is 12 MB. The limit is 10 MB per file.')
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).'
      )
    ).toBeTruthy();
    expect(
      screen.getByText('This SVG is over 200 KB. Upload a smaller file.')
    ).toBeTruthy();
    // 19 saved + ok.png reach the limit, extra.png is the 21st
    expect(
      screen.getAllByText('A product can hold at most 20 assets.')
    ).toHaveLength(1);
    expect(button('Save changes', editor()).disabled).toBe(true);

    // Remove clears each one
    const tiles = screen.getAllByTestId('brand-product-queued');
    for (const index of [4, 2, 1, 0]) {
      fireEvent.click(within(tiles[index]).getByText('Remove'));
    }
    expect(screen.getAllByTestId('brand-product-queued')).toHaveLength(1);
    expect(
      screen.queryByText('A product can hold at most 20 assets.')
    ).toBeNull();
    expect(button('Save changes', editor()).disabled).toBe(false);
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('rounds the size up to one decimal', () => {
    renderScreen();
    chooseFiles('Add file', [pngFile('big.png', 10.01 * MB)], editor());
    expect(
      screen.getByText('This file is 10.1 MB. The limit is 10 MB per file.')
    ).toBeTruthy();
  });

  it('keeps a file the server refused, with its message', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(201, {
        files: [
          {
            name: 'broken.png',
            kind: 'reference',
            error:
              'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).',
          },
        ],
      })
    );
    renderScreen();
    chooseFiles('Add file', [pngFile('broken.png')], editor());

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() =>
      expect(
        within(screen.getByTestId('brand-product-queued')).getByText(
          'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).'
        )
      ).toBeTruthy()
    );
    expect(state.fetch).toHaveBeenCalledTimes(1);
  });

  it('discards the fields, the queue and the removed assets', () => {
    renderScreen();
    fireEvent.change(field('Name'), { target: { value: 'Changed' } });
    chooseFiles('Add file', [pngFile('hero.png')], editor());
    fireEvent.click(
      within(screen.getByTestId('brand-product-asset-a1')).getByText('Remove')
    );

    fireEvent.click(button('Discard', editor()));

    expect(field('Name').value).toBe('Postiz Cloud');
    expect(screen.queryByTestId('brand-product-queued')).toBeNull();
    expect(screen.getByTestId('brand-product-asset-a1')).toBeTruthy();
    expect(within(editor()).queryByText('Unsaved changes')).toBeNull();
  });

  it('asks before selecting another card with unsaved changes', async () => {
    state.deleteDialog = vi.fn(async () => false);
    renderScreen();
    fireEvent.change(field('Name'), { target: { value: 'Changed' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('brand-product-card-p2'));
    });

    expect(state.deleteDialog).toHaveBeenCalledWith(
      'You have unsaved changes. Leave without saving?',
      'Leave',
      'Unsaved changes',
      'Stay'
    );
    expect(field('Name').value).toBe('Changed');

    state.deleteDialog = vi.fn(async () => true);
    await act(async () => {
      fireEvent.click(screen.getByTestId('brand-product-card-p2'));
    });
    expect(field('Name').value).toBe('Postiz Agent');
  });

  it('selects a clean card without a dialog', async () => {
    renderScreen();
    await act(async () => {
      fireEvent.click(screen.getByTestId('brand-product-card-p3'));
    });
    expect(state.deleteDialog).not.toHaveBeenCalled();
    expect(field('Name').value).toBe('Postiz Self-hosted');
  });

  it('deletes after the confirmation and selects the next Product', async () => {
    state.fetch = vi.fn(async () => jsonResponse(200, {}));
    renderScreen();

    await act(async () => {
      fireEvent.click(within(editor()).getByText('Delete product'));
    });

    expect(state.deleteDialog).toHaveBeenCalledWith(
      'Are you sure you want to delete Postiz Cloud? Its description, value proposition and 2 media files will be removed, and it will no longer appear in the context export. This cannot be undone.'
    );
    expect(state.fetch).toHaveBeenCalledWith('/brand-hub/products/p1', {
      method: 'DELETE',
    });
    expect(state.mutateProducts).toHaveBeenCalled();
    expect(state.mutateExport).toHaveBeenCalled();
    expect(field('Name').value).toBe('Postiz Agent');
  });

  it('does nothing when the delete is cancelled', async () => {
    state.deleteDialog = vi.fn(async () => false);
    renderScreen();

    await act(async () => {
      fireEvent.click(within(editor()).getByText('Delete product'));
    });

    expect(state.fetch).not.toHaveBeenCalled();
    expect(field('Name').value).toBe('Postiz Cloud');
  });

  it('shows the empty state with Add a product', () => {
    state.products = [];
    renderScreen();

    expect(screen.getByText('Products (0)')).toBeTruthy();
    expect(screen.getByText('No products yet')).toBeTruthy();
    expect(screen.getAllByText('Add a product')).toHaveLength(1);
    expect(screen.queryByTestId('brand-product-editor')).toBeNull();
  });

  it('shows the empty state without the button when read-only', () => {
    state.products = [];
    state.permissions = { canEdit: false, canManageEditors: false };
    renderScreen();

    expect(screen.getByText('No products yet')).toBeTruthy();
    expect(screen.queryByText('Add a product')).toBeNull();
  });

  it('renders no control that writes when read-only', () => {
    state.permissions = { canEdit: false, canManageEditors: false };

    state.products[1].active = false;
    renderScreen();

    expect(screen.queryByText('Add a product')).toBeNull();
    // the state is shown as a badge, never as a toggle
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(
      within(screen.getByTestId('brand-product-card-p2')).getByText('Inactive')
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('brand-product-card-p1')).getByText('Active')
    ).toBeTruthy();
    expect(field('Name').readOnly).toBe(true);
    expect(field('Description').readOnly).toBe(true);
    expect(field('Value proposition').readOnly).toBe(true);
    expect(screen.queryByText('Add file')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.queryByText('Save changes')).toBeNull();
    expect(screen.queryByText('Discard')).toBeNull();
    expect(screen.queryByText('Delete product')).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('keeps an asset whose delete was refused, with one toast', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(400, { message: 'The asset could not be removed.' })
    );
    renderScreen();
    fireEvent.click(
      within(screen.getByTestId('brand-product-asset-a1')).getByText('Remove')
    );
    fireEvent.click(
      within(screen.getByTestId('brand-product-asset-a2')).getByText('Remove')
    );

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() => expect(state.toast).toHaveBeenCalledTimes(1));
    expect(state.toast).toHaveBeenCalledWith(
      'The asset could not be removed.',
      'warning'
    );
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('brand-product-asset-a1')).toBeNull();
    expect(within(editor()).getByText('Unsaved changes')).toBeTruthy();
    expect(state.mutateProducts).not.toHaveBeenCalled();
  });

  it('puts a whole-request upload failure on every queued file', async () => {
    let calls = 0;
    state.fetch = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return jsonResponse(413, { message: 'File too large' });
      }
      throw new Error('network');
    });
    renderScreen();
    chooseFiles('Add file', [pngFile('a.png'), pngFile('b.png')], editor());

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() =>
      expect(screen.getAllByText('File too large')).toHaveLength(2)
    );
    expect(screen.getAllByTestId('brand-product-queued')).toHaveLength(2);

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() =>
      expect(
        screen.getAllByText('This file could not be uploaded. Try again.')
      ).toHaveLength(2)
    );
    expect(screen.getAllByTestId('brand-product-queued')).toHaveLength(2);
    expect(within(editor()).getByText('Unsaved changes')).toBeTruthy();
  });

  it('toasts a refused product delete and keeps the Product', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(404, { message: 'Product not found' })
    );
    renderScreen();

    await act(async () => {
      fireEvent.click(within(editor()).getByText('Delete product'));
    });

    expect(state.toast).toHaveBeenCalledWith('Product not found', 'warning');
    expect(state.mutateProducts).not.toHaveBeenCalled();
    expect(state.mutateExport).not.toHaveBeenCalled();
    expect(field('Name').value).toBe('Postiz Cloud');
  });

  it('validates the editor fields before any request', async () => {
    renderScreen();
    fireEvent.change(field('Name'), { target: { value: '' } });

    await act(async () => {
      fireEvent.click(button('Save changes', editor()));
    });

    await waitFor(() =>
      expect(within(editor()).getByText('Name is required.')).toBeTruthy()
    );
    expect(state.fetch).not.toHaveBeenCalled();
  });

  describe('Add a product', () => {
    const openModal = async () => {
      const screenResult = renderScreen();
      await act(async () => {
        fireEvent.click(screen.getByText('Add a product'));
      });
      expect(state.modal.title).toBe('Add a product');
      return { ...renderModal(), screenResult };
    };

    const fillValid = (modal: HTMLElement) => {
      fireEvent.change(field('Name', modal), {
        target: { value: 'Postiz Studio' },
      });
      fireEvent.change(field('Value proposition', modal), {
        target: { value: '## Pains it solves\n- Editing by hand.' },
      });
    };

    // The list after the create, rendered again with the new Product
    const showCreated = (screenResult: ReturnType<typeof renderScreen>) => {
      state.products = [...state.products, product('p9', 'Postiz Studio')];
      screenResult.rerender(
        <BrandProducts onDirtyChange={screenResult.onDirtyChange} />
      );
    };

    it('selects the new Product after a create with no files', async () => {
      state.fetch = vi.fn(async () =>
        jsonResponse(201, product('p9', 'Postiz Studio'))
      );
      const { modal, close, screenResult } = await openModal();
      fillValid(modal);

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() => expect(close).toHaveBeenCalled());
      expect(state.fetch).toHaveBeenCalledTimes(1);
      showCreated(screenResult);
      expect(field('Name').value).toBe('Postiz Studio');
    });

    it('selects the new Product even when the modal is closed after a partial upload', async () => {
      state.fetch = vi.fn(async (url: string) =>
        url === '/brand-hub/products'
          ? jsonResponse(201, product('p9', 'Postiz Studio'))
          : jsonResponse(201, {
              files: [
                {
                  name: 'a.png',
                  kind: 'reference',
                  error: 'This file could not be uploaded. Try again.',
                },
              ],
            })
      );
      const { modal, close, screenResult } = await openModal();
      fillValid(modal);
      chooseFiles(
        'Optional. You can add them later.',
        [pngFile('a.png')],
        modal
      );

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() =>
        expect(within(modal).getByText('0 of 1 uploaded')).toBeTruthy()
      );
      expect(close).not.toHaveBeenCalled();
      showCreated(screenResult);
      expect(field('Name').value).toBe('Postiz Studio');
    });

    it('puts a whole-request upload failure on every file and stays open', async () => {
      let uploads = 0;
      state.fetch = vi.fn(async (url: string) => {
        if (url === '/brand-hub/products') {
          return jsonResponse(201, product('p9', 'Postiz Studio'));
        }
        uploads++;
        if (uploads === 1) {
          return jsonResponse(400, { message: 'Choose at least one file.' });
        }
        throw new Error('network');
      });
      const { modal, close } = await openModal();
      fillValid(modal);
      chooseFiles(
        'Optional. You can add them later.',
        [pngFile('a.png'), pngFile('b.png')],
        modal
      );

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() =>
        expect(within(modal).getByText('0 of 2 uploaded')).toBeTruthy()
      );
      expect(
        within(modal).getAllByText('Choose at least one file.')
      ).toHaveLength(2);

      await act(async () => {
        fireEvent.click(button('Retry', modal));
      });

      await waitFor(() =>
        expect(
          within(modal).getAllByText(
            'This file could not be uploaded. Try again.'
          )
        ).toHaveLength(2)
      );
      expect(within(modal).getAllByTestId('brand-product-queued')).toHaveLength(
        2
      );
      expect(close).not.toHaveBeenCalled();
    });

    it('opens over unsaved changes without asking and keeps the draft', async () => {
      renderScreen();
      fireEvent.change(field('Name'), { target: { value: 'Changed' } });

      await act(async () => {
        fireEvent.click(screen.getByText('Add a product'));
      });

      expect(state.deleteDialog).not.toHaveBeenCalled();
      expect(state.modal).toBeTruthy();
      expect(field('Name').value).toBe('Changed');
    });

    it('keeps the editor and its draft when a Product is created over it', async () => {
      state.fetch = vi.fn(async () =>
        jsonResponse(201, product('p9', 'Postiz Studio'))
      );
      const screenResult = renderScreen();
      fireEvent.change(field('Name'), { target: { value: 'Changed' } });
      await act(async () => {
        fireEvent.click(screen.getByText('Add a product'));
      });
      const { modal, close } = renderModal();
      fireEvent.change(field('Name', modal), {
        target: { value: 'Postiz Studio' },
      });
      fireEvent.change(field('Value proposition', modal), {
        target: { value: '## Pains it solves\n- Editing by hand.' },
      });

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });
      await waitFor(() => expect(close).toHaveBeenCalled());

      state.products = [...state.products, product('p9', 'Postiz Studio')];
      screenResult.rerender(
        <BrandProducts onDirtyChange={screenResult.onDirtyChange} />
      );
      expect(field('Name').value).toBe('Changed');
      expect(screen.getByTestId('brand-product-card-p9')).toBeTruthy();
    });

    it('opens with the prefilled form', async () => {
      const { modal } = await openModal();

      expect(field('Name', modal).value).toBe('');
      expect(field('Description', modal).value).toBe('');
      expect(field('Value proposition', modal).value).toBe(
        '## Pains it solves\n-'
      );
      expect(
        within(modal).getByText('Optional. You can add them later.')
      ).toBeTruthy();
      expect(
        within(modal).getByText(
          'Active products are included in the context export.'
        )
      ).toBeTruthy();
      expect(
        within(modal).getByRole('switch').getAttribute('aria-checked')
      ).toBe('true');
      expect(within(modal).getByText('Add product')).toBeTruthy();
      expect(within(modal).getByText('Cancel')).toBeTruthy();
    });

    it('shows the DTO messages and sends nothing', async () => {
      const { modal } = await openModal();

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() =>
        expect(within(modal).getByText('Name is required.')).toBeTruthy()
      );
      expect(
        within(modal).getByText('Write at least one pain this product solves.')
      ).toBeTruthy();
      expect(state.fetch).not.toHaveBeenCalled();
    });

    it('creates the Product, uploads the files and closes', async () => {
      state.fetch = vi.fn(async (url: string) =>
        url === '/brand-hub/products'
          ? jsonResponse(201, product('p9', 'Postiz Studio'))
          : jsonResponse(201, {
              files: [{ name: 'a.png', kind: 'reference', id: 'f1', url: 'x' }],
            })
      );
      const { modal, close } = await openModal();

      fireEvent.change(field('Name', modal), {
        target: { value: 'Postiz Studio' },
      });
      fireEvent.change(field('Value proposition', modal), {
        target: { value: '## Pains it solves\n- Editing by hand.' },
      });
      fireEvent.click(within(modal).getByRole('switch'));
      chooseFiles(
        'Optional. You can add them later.',
        [pngFile('a.png')],
        modal
      );

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() => expect(close).toHaveBeenCalled());
      const [url, options] = state.fetch.mock.calls[0];
      expect(url).toBe('/brand-hub/products');
      expect(options.method).toBe('POST');
      expect(JSON.parse(options.body)).toEqual({
        name: 'Postiz Studio',
        description: '',
        valueProposition: '## Pains it solves\n- Editing by hand.',
        landingUrl: '',
        active: false,
      });
      expect(state.fetch.mock.calls[1][0]).toBe(
        '/brand-hub/products/p9/assets'
      );
      expect(state.mutateProducts).toHaveBeenCalled();
      expect(state.mutateExport).toHaveBeenCalled();
    });

    it('sends landingUrl on save', async () => {
      state.fetch = vi.fn(async () =>
        jsonResponse(201, product('p9', 'Postiz Studio'))
      );
      const { modal } = await openModal();

      fireEvent.change(field('Name', modal), {
        target: { value: 'Postiz Studio' },
      });
      fireEvent.change(field('Value proposition', modal), {
        target: { value: '## Pains it solves\n- Editing by hand.' },
      });
      fireEvent.change(field('Landing page', modal), {
        target: { value: 'https://postiz.com/studio' },
      });
      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() => expect(state.fetch).toHaveBeenCalled());
      expect(JSON.parse(state.fetch.mock.calls[0][1].body).landingUrl).toBe(
        'https://postiz.com/studio'
      );
    });

    it('keeps the Product on a partial upload and offers Retry and Done', async () => {
      let uploads = 0;
      state.fetch = vi.fn(async (url: string) => {
        if (url === '/brand-hub/products') {
          return jsonResponse(201, product('p9', 'Postiz Studio'));
        }
        uploads++;
        return uploads === 1
          ? jsonResponse(201, {
              files: [
                { name: 'a.png', kind: 'reference', id: 'f1', url: 'x' },
                {
                  name: 'b.png',
                  kind: 'reference',
                  error: 'This file could not be uploaded. Try again.',
                },
                {
                  name: 'c.png',
                  kind: 'reference',
                  error: 'This file could not be uploaded. Try again.',
                },
              ],
            })
          : jsonResponse(201, {
              files: [
                { name: 'b.png', kind: 'reference', id: 'f2', url: 'x' },
                {
                  name: 'c.png',
                  kind: 'reference',
                  error: 'This file could not be uploaded. Try again.',
                },
              ],
            });
      });
      const { modal, close } = await openModal();

      fireEvent.change(field('Name', modal), {
        target: { value: 'Postiz Studio' },
      });
      fireEvent.change(field('Value proposition', modal), {
        target: { value: '## Pains it solves\n- Editing by hand.' },
      });
      chooseFiles(
        'Optional. You can add them later.',
        [pngFile('a.png'), pngFile('b.png'), pngFile('c.png')],
        modal
      );

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() =>
        expect(within(modal).getByText('1 of 3 uploaded')).toBeTruthy()
      );
      expect(close).not.toHaveBeenCalled();
      expect(within(modal).getAllByTestId('brand-product-queued')).toHaveLength(
        2
      );
      expect(
        within(modal).getAllByText(
          'This file could not be uploaded. Try again.'
        )
      ).toHaveLength(2);
      expect(state.mutateProducts).toHaveBeenCalled();

      await act(async () => {
        fireEvent.click(button('Retry', modal));
      });

      await waitFor(() =>
        expect(within(modal).getByText('2 of 3 uploaded')).toBeTruthy()
      );
      const retried = state.fetch.mock.calls[2][1].body as FormData;
      expect(retried.getAll('reference')).toHaveLength(2);
      expect(within(modal).getAllByTestId('brand-product-queued')).toHaveLength(
        1
      );

      fireEvent.click(
        within(within(modal).getByTestId('brand-product-queued')).getByText(
          'Remove'
        )
      );
      expect(within(modal).queryByTestId('brand-product-queued')).toBeNull();
      expect(within(modal).getByText('2 of 3 uploaded')).toBeTruthy();

      fireEvent.click(button('Done', modal));
      expect(close).toHaveBeenCalled();
      // the Product was created once
      expect(
        state.fetch.mock.calls.filter(
          ([url]: [string]) => url === '/brand-hub/products'
        )
      ).toHaveLength(1);
    });

    it('blocks Add product while a pre-checked file is listed', async () => {
      const { modal } = await openModal();
      chooseFiles(
        'Optional. You can add them later.',
        [new File(['mp4'], 'clip.mp4', { type: 'video/mp4' })],
        modal
      );

      expect(
        within(modal).getByText(
          'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).'
        )
      ).toBeTruthy();
      expect(button('Add product', modal).disabled).toBe(true);
    });

    it('toasts the 50 limit', async () => {
      state.fetch = vi.fn(async () =>
        jsonResponse(400, {
          message: 'An organization can have at most 50 products.',
        })
      );
      const { modal, close } = await openModal();
      fireEvent.change(field('Name', modal), {
        target: { value: 'Postiz Studio' },
      });
      fireEvent.change(field('Value proposition', modal), {
        target: { value: '- Editing by hand.' },
      });

      await act(async () => {
        fireEvent.click(button('Add product', modal));
      });

      await waitFor(() =>
        expect(state.toast).toHaveBeenCalledWith(
          'An organization can have at most 50 products.',
          'warning'
        )
      );
      expect(close).not.toHaveBeenCalled();
    });
  });
});
