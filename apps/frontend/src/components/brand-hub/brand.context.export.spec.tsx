// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({
  exportData: undefined as any,
  exportError: undefined as any,
  toast: undefined as any,
  copy: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandExport: () => ({
    data: state.exportData,
    error: state.exportError,
  }),
}));

vi.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ backendUrl: 'https://api.example.test' }),
}));

const t = (_key: string, value: string, vars: Record<string, any> = {}) =>
  value.replace(/{{(\w+)}}/g, (_, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: state.toast }),
}));

vi.mock('copy-to-clipboard', () => ({
  default: (...args: any[]) => state.copy(...args),
}));

import { BrandContextExport } from '@gitroom/frontend/components/brand-hub/brand.context.export';

const URL_TEXT = 'https://api.example.test/public/v1/context/export';

const MARKDOWN =
  '# Acme: brand context\n\nGenerated 2026-12-02T10:00:00Z\n\n## Brand Voice\n\nShort sentences.\n\n## Positioning\n\nFirst choice for bakeries.\n';

const filled = () => ({
  markdown: MARKDOWN,
  chars: 1234,
  cap: 60000,
  tokensApprox: 309,
  included: {
    brandVoice: { words: 2, chars: 16 },
    positioning: { words: 4, chars: 26 },
    visualIdentity: null as { lines: number } | null,
    products: null as { count: number } | null,
  },
});

const empty = () => ({
  markdown: '# Acme: brand context\n\nGenerated 2026-12-02T10:00:00Z\n',
  chars: 0,
  cap: 60000,
  tokensApprox: 0,
  included: {
    brandVoice: null as { words: number; chars: number } | null,
    positioning: null as { words: number; chars: number } | null,
    visualIdentity: null as { lines: number } | null,
    products: null as { count: number } | null,
  },
});

const button = (label: string) =>
  screen.getByText(label).closest('button') as HTMLButtonElement;

const renderExport = (onOpenTab = vi.fn()) => {
  render(<BrandContextExport onOpenTab={onOpenTab} />);
  return onOpenTab;
};

beforeEach(() => {
  state.exportData = filled();
  state.exportError = undefined;
  state.toast = vi.fn();
  state.copy = vi.fn(() => true);
});

const createObjectURL = URL.createObjectURL;
const revokeObjectURL = URL.revokeObjectURL;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

describe('BrandContextExport', () => {
  it('renders nothing while loading', () => {
    state.exportData = undefined;
    const { container } = render(<BrandContextExport onOpenTab={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the three cards with the server sizes when filled', () => {
    renderExport();

    expect(screen.getByText('Context Export')).toBeTruthy();
    expect(screen.getByText('Endpoint')).toBeTruthy();
    expect(screen.getByText('Returns text/markdown')).toBeTruthy();
    expect(screen.getByTestId('brand-export-url').textContent).toBe(URL_TEXT);
    expect(
      screen.getByText(
        'Send your API key as a Bearer token. You can find it under Settings > Agents / Dev.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Any URL listed in this file can be opened by anyone who has it.'
      )
    ).toBeTruthy();

    expect(screen.getByText('Included')).toBeTruthy();
    expect(
      screen.getByText('Edit a section to change what the file says.')
    ).toBeTruthy();
    expect(screen.getByText('2 words')).toBeTruthy();
    expect(screen.getByText('4 words')).toBeTruthy();
    expect(screen.queryByText('Write it')).toBeNull();
    expect(screen.getByText('Set it up')).toBeTruthy();
    expect(screen.queryByText('Not available yet')).toBeNull();
    expect(screen.getByText('Manage products')).toBeTruthy();

    expect(screen.getByTestId('brand-export-meta').textContent).toBe(
      'brand-context.md · 1,234 characters · about 309 tokens (approximate)'
    );
    expect(screen.getByTestId('brand-export-preview').textContent).toBe(
      MARKDOWN
    );
    expect(button('Copy Markdown').disabled).toBe(false);
    expect(button('Download .md').disabled).toBe(false);
  });

  it('tints the heading lines of the preview, not hashtag lines', () => {
    state.exportData = {
      ...filled(),
      markdown: MARKDOWN + '\n#bakery #glutenfree\n',
    };
    renderExport();

    const tinted = Array.from(
      screen.getByTestId('brand-export-preview').querySelectorAll('span')
    ).map((span) => span.textContent);
    expect(tinted).toEqual([
      '# Acme: brand context',
      '## Brand Voice',
      '## Positioning',
    ]);
  });

  it('mutes Positioning with a Write it link when only the Voice is saved', () => {
    state.exportData = {
      ...filled(),
      included: { brandVoice: { words: 2, chars: 16 }, positioning: null },
    };
    const onOpenTab = renderExport();

    expect(screen.getByText('2 words')).toBeTruthy();
    expect(screen.getAllByText('Write it')).toHaveLength(1);
    fireEvent.click(screen.getByText('Write it'));
    expect(onOpenTab).toHaveBeenCalledWith('positioning');
    expect(button('Copy Markdown').disabled).toBe(false);
  });

  it('shows the empty state and disables Copy and Download', () => {
    state.exportData = empty();
    const onOpenTab = renderExport();

    expect(screen.getByText('Nothing to export yet')).toBeTruthy();
    expect(
      screen.getByText(
        'The file is built from the sections of the Brand Hub. Once you fill in at least one of them, its content shows up here.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        'The endpoint already works. It returns an empty file until a section is filled in.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText('Nothing yet. Fill in a section to add it to the file.')
    ).toBeTruthy();
    expect(screen.getByTestId('brand-export-meta').textContent).toBe(
      'brand-context.md · empty'
    );
    expect(screen.queryByTestId('brand-export-preview')).toBeNull();
    expect(button('Copy Markdown').disabled).toBe(true);
    expect(button('Download .md').disabled).toBe(true);

    const writeIt = screen.getAllByText('Write it');
    expect(writeIt).toHaveLength(2);
    fireEvent.click(writeIt[0]);
    expect(onOpenTab).toHaveBeenLastCalledWith('brand-voice');
    fireEvent.click(writeIt[1]);
    expect(onOpenTab).toHaveBeenLastCalledWith('positioning');
    fireEvent.click(screen.getByText('Set it up'));
    expect(onOpenTab).toHaveBeenLastCalledWith('visual-identity');
    fireEvent.click(screen.getByText('Manage products'));
    expect(onOpenTab).toHaveBeenLastCalledWith('products');
  });

  it('is not empty when only Products are active', () => {
    const markdown =
      '# Acme: brand context\n\nGenerated 2026-12-02T10:00:00Z\n\n## Products\n\n### Postiz Cloud\n\n- Posting by hand.\n';
    state.exportData = {
      ...empty(),
      markdown,
      chars: 50,
      tokensApprox: 13,
      included: { ...empty().included, products: { count: 1 } },
    };
    renderExport();

    expect(screen.queryByText('Nothing to export yet')).toBeNull();
    expect(screen.getByText('1 product')).toBeTruthy();
    expect(screen.queryByText('Manage products')).toBeNull();
    expect(button('Copy Markdown').disabled).toBe(false);
  });

  it('shows the count of Active Products', () => {
    state.exportData = {
      ...filled(),
      included: { ...filled().included, products: { count: 3 } },
    };
    renderExport();

    expect(screen.getByText('3 products')).toBeTruthy();
    expect(screen.queryByText('Manage products')).toBeNull();
  });

  it('is not empty when only the Visual Identity is filled', () => {
    const markdown =
      '# Acme: brand context\n\nGenerated 2026-12-02T10:00:00Z\n\n## Visual Identity\n\n- colors.primary: #612BD3\n';
    state.exportData = {
      ...empty(),
      markdown,
      chars: 44,
      tokensApprox: 11,
      included: { ...empty().included, visualIdentity: { lines: 1 } },
    };
    renderExport();

    expect(screen.queryByText('Nothing to export yet')).toBeNull();
    expect(screen.getByTestId('brand-export-preview').textContent).toBe(
      markdown
    );
    expect(screen.getByText('1 value')).toBeTruthy();
    expect(screen.queryByText('Set it up')).toBeNull();
    expect(button('Copy Markdown').disabled).toBe(false);
    expect(button('Download .md').disabled).toBe(false);
  });

  it('shows the value count of a filled Visual Identity', () => {
    state.exportData = {
      ...filled(),
      included: { ...filled().included, visualIdentity: { lines: 12 } },
    };
    renderExport();

    expect(screen.getByText('12 values')).toBeTruthy();
    expect(screen.queryByText('Set it up')).toBeNull();
  });

  it('shows a warning when the clipboard refuses the copy', () => {
    state.copy = vi.fn(() => false);
    renderExport();

    fireEvent.click(button('Copy URL'));
    expect(state.toast).toHaveBeenCalledTimes(1);
    expect(state.toast).toHaveBeenCalledWith(
      'Could not copy to the clipboard.',
      'warning'
    );
  });

  it('shows an inline error when the request fails', () => {
    state.exportData = undefined;
    state.exportError = new Error('Failed to fetch');
    renderExport();

    expect(screen.getByText('The export could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('Copy URL')).toBeNull();
  });

  it('copies the URL', () => {
    renderExport();

    fireEvent.click(button('Copy URL'));
    expect(state.copy).toHaveBeenCalledWith(URL_TEXT);
    expect(state.toast).toHaveBeenCalledWith(
      'URL copied to clipboard',
      'success'
    );
  });

  it('copies a curl with the key placeholder, never a key or a workspace', () => {
    renderExport();

    fireEvent.click(button('Copy curl'));
    expect(state.copy).toHaveBeenCalledWith(
      `curl -H "Authorization: Bearer <YOUR_API_KEY>" "${URL_TEXT}"`
    );
    expect(String(state.copy.mock.calls[0][0])).not.toContain('workspace');
    expect(state.toast).toHaveBeenCalledWith(
      'curl command copied to clipboard',
      'success'
    );
  });

  it('copies the markdown byte for byte', () => {
    renderExport();

    fireEvent.click(button('Copy Markdown'));
    expect(state.copy).toHaveBeenCalledWith(MARKDOWN);
    expect(state.toast).toHaveBeenCalledWith(
      'Markdown copied to clipboard',
      'success'
    );
  });

  it('downloads the markdown as brand-context.md', async () => {
    const blobs: Blob[] = [];
    (URL as any).createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:brand-context';
    });
    (URL as any).revokeObjectURL = vi.fn();
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push(this);
    });
    renderExport();

    fireEvent.click(button('Download .md'));

    expect(blobs).toHaveLength(1);
    expect(blobs[0].type).toBe('text/markdown;charset=utf-8');
    // the jsdom Blob has no text(), FileReader reads it
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blobs[0]);
    });
    expect(text).toBe(MARKDOWN);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('brand-context.md');
    expect(clicked[0].href).toBe('blob:brand-context');
  });

  it('shows an inline error for an error body cached as data', () => {
    state.exportData = { statusCode: 500, message: 'Internal server error' };
    renderExport();

    expect(screen.getByText('The export could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('Copy URL')).toBeNull();
    expect(screen.queryByText('Copy Markdown')).toBeNull();
    expect(screen.queryByText('Download .md')).toBeNull();
  });

  it('shows HTML typed in a section as text', () => {
    const markdown =
      '# Acme: brand context\n\n## Brand Voice\n\n<script>alert(1)</script>\n';
    state.exportData = { ...filled(), markdown };
    renderExport();

    const preview = screen.getByTestId('brand-export-preview');
    expect(preview.querySelector('script')).toBeNull();
    expect(preview.textContent).toBe(markdown);
  });
});
