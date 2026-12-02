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
  exportData: undefined as any,
  mutateDna: undefined as any,
  mutateExport: undefined as any,
  fetch: undefined as any,
  toast: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandDna: () => ({ data: state.dna, mutate: state.mutateDna }),
  useBrandPermissions: () => ({ data: state.permissions }),
  useBrandExport: () => ({
    data: state.exportData,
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
  deleteDialog: vi.fn(async () => true),
}));

import { BrandDocumentEditor } from '@gitroom/frontend/components/brand-hub/brand.document.editor';

const doc = (
  markdown: string | null,
  updatedAt: string | null = null,
  updatedBy: string | null = null
) => ({ markdown, updatedAt, updatedBy });

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const textarea = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const saveButton = () =>
  screen.getByText('Save changes').closest('button') as HTMLButtonElement;

const renderEditor = (
  section: 'brand-voice' | 'positioning' = 'brand-voice',
  onDirtyChange = vi.fn()
) => {
  render(
    <BrandDocumentEditor section={section} onDirtyChange={onDirtyChange} />
  );
  return onDirtyChange;
};

beforeEach(() => {
  state.dna = {
    brandVoice: doc('# Voice', '2026-11-28T16:40:00.000Z', 'Daniel Silva'),
    positioning: doc(null),
  };
  state.permissions = { canEdit: true, canManageEditors: true };
  state.exportData = {
    markdown: '',
    chars: 1200,
    cap: 60000,
    tokensApprox: 300,
  };
  state.mutateDna = vi.fn(async () => undefined);
  state.mutateExport = vi.fn(async () => undefined);
  state.fetch = vi.fn();
  state.toast = vi.fn();
});

afterEach(() => {
  cleanup();
});

describe('BrandDocumentEditor', () => {
  it('saves the text, then updates the Brand DNA and revalidates the export', async () => {
    const saved = {
      brandVoice: doc('# Voice\n\nNew', '2026-12-01T10:00:00.000Z', 'Ana'),
      positioning: doc(null),
    };
    state.fetch.mockResolvedValue(jsonResponse(200, saved));
    const onDirtyChange = renderEditor();

    expect(saveButton().disabled).toBe(true);
    fireEvent.change(textarea(), { target: { value: '# Voice\n\nNew' } });
    expect(saveButton().disabled).toBe(false);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.fetch).toHaveBeenCalledWith('/brand-hub/brand-voice', {
      method: 'PUT',
      body: JSON.stringify({ markdown: '# Voice\n\nNew' }),
    });
    expect(state.mutateDna).toHaveBeenCalledWith(saved, { revalidate: false });
    expect(state.mutateExport).toHaveBeenCalled();
    expect(state.toast).not.toHaveBeenCalled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(saveButton().disabled).toBe(true);
    expect(screen.queryByText('Discard')).toBeNull();
  });

  it('keeps the textarea read-only while the save is pending', async () => {
    let resolve: (response: Response) => void = () => undefined;
    state.fetch.mockReturnValue(
      new Promise<Response>((r) => {
        resolve = r;
      })
    );
    renderEditor();

    fireEvent.change(textarea(), { target: { value: 'Pending' } });
    expect(textarea().readOnly).toBe(false);
    await act(async () => {
      fireEvent.click(saveButton());
    });
    expect(textarea().readOnly).toBe(true);

    await act(async () => {
      resolve(jsonResponse(200, state.dna));
    });
    expect(textarea().readOnly).toBe(false);
  });

  it('shows a warning and keeps the text when the request fails', async () => {
    state.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    renderEditor();

    fireEvent.change(textarea(), { target: { value: 'Offline' } });
    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.toast).toHaveBeenCalledWith(
      'The changes could not be saved.',
      'warning'
    );
    expect(textarea().value).toBe('Offline');
    expect(state.mutateDna).not.toHaveBeenCalled();
  });

  it('renders nothing when the Brand DNA request returned an error body', () => {
    state.dna = { statusCode: 500, message: 'Internal server error' };
    renderEditor();

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('Save changes')).toBeNull();
  });

  it('saves the Positioning to its own endpoint', async () => {
    state.fetch.mockResolvedValue(jsonResponse(200, state.dna));
    renderEditor('positioning');

    fireEvent.change(textarea(), { target: { value: '# Positioning' } });
    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.fetch.mock.calls[0][0]).toBe('/brand-hub/positioning');
  });

  it('shows a refusal with a string message and keeps the text', async () => {
    const message =
      'The context export would have 60,010 characters. The limit is 60,000.';
    state.fetch.mockResolvedValue(jsonResponse(400, { message }));
    renderEditor();

    fireEvent.change(textarea(), { target: { value: 'Too long' } });
    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.toast).toHaveBeenCalledWith(message, 'warning');
    expect(textarea().value).toBe('Too long');
    expect(state.mutateDna).not.toHaveBeenCalled();
    expect(state.mutateExport).not.toHaveBeenCalled();
  });

  it('shows a refusal with an array message and keeps the text', async () => {
    state.fetch.mockResolvedValue(
      jsonResponse(400, {
        message: ['The document can have at most 20,000 characters.'],
      })
    );
    renderEditor();

    const text = 'a'.repeat(20001);
    fireEvent.change(textarea(), { target: { value: text } });
    await act(async () => {
      fireEvent.click(saveButton());
    });

    expect(state.toast).toHaveBeenCalledWith(
      'The document can have at most 20,000 characters.',
      'warning'
    );
    expect(textarea().value).toBe(text);
  });

  it('discards the changes locally without a request', () => {
    const onDirtyChange = renderEditor();

    expect(screen.queryByText('Discard')).toBeNull();
    fireEvent.change(textarea(), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByText('Discard'));

    expect(textarea().value).toBe('# Voice');
    expect(screen.queryByText('Discard')).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('is read-only for a member who cannot edit', () => {
    state.permissions = { canEdit: false, canManageEditors: false };
    state.dna.brandVoice = doc(null);
    renderEditor();

    expect(textarea().readOnly).toBe(true);
    expect(screen.queryByText('Save changes')).toBeNull();
    expect(screen.queryByText('Discard')).toBeNull();
    expect(screen.queryByTitle('Bold')).toBeNull();
    expect(screen.queryByText('Insert outline')).toBeNull();
    expect(screen.getByText('No brand voice yet')).toBeTruthy();
  });

  it('shows the empty state and inserts the outline', () => {
    state.dna.brandVoice = doc(null);
    renderEditor();

    expect(textarea().placeholder).toBe(
      'Write your brand voice in Markdown...'
    );
    expect(screen.getByText('No brand voice yet')).toBeTruthy();
    expect(
      screen.getByText('Persona · Tone · Always · Never · Limits')
    ).toBeTruthy();
    expect(screen.getByText('Not saved yet')).toBeTruthy();
    expect(screen.getByText('0 words')).toBeTruthy();

    fireEvent.click(screen.getByText('Insert outline'));

    expect(textarea().value).toContain('## Persona');
    expect(screen.queryByText('No brand voice yet')).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });

  it('shows the Positioning empty state with the table tool', () => {
    renderEditor('positioning');

    expect(textarea().placeholder).toBe(
      'Write your positioning in Markdown...'
    );
    expect(screen.getByText('No positioning yet')).toBeTruthy();
    expect(screen.getByTitle('Table')).toBeTruthy();
    expect(screen.queryByTitle('List')).toBeNull();
  });

  it('prefixes the first line when the caret is at 0 before a line break', () => {
    state.dna.brandVoice = doc('\nfoo');
    renderEditor();

    textarea().setSelectionRange(0, 0);
    fireEvent.click(screen.getByTitle('Heading 1'));
    expect(textarea().value).toBe('# \nfoo');
  });

  it('applies the toolbar to the selection', () => {
    state.dna.brandVoice = doc('one two');
    renderEditor();

    textarea().setSelectionRange(4, 7);
    fireEvent.click(screen.getByTitle('Bold'));
    expect(textarea().value).toBe('one **two**');

    fireEvent.click(screen.getByTitle('Heading 2'));
    expect(textarea().value).toBe('## one **two**');

    fireEvent.click(screen.getByTitle('Heading 1'));
    expect(textarea().value).toBe('# one **two**');

    textarea().setSelectionRange(2, 5);
    fireEvent.click(screen.getByTitle('Italic'));
    expect(textarea().value).toBe('# _one_ **two**');
  });

  it('prefixes every selected line with the list tool', () => {
    state.dna.brandVoice = doc('one\ntwo\nthree');
    renderEditor();

    textarea().setSelectionRange(0, 7);
    fireEvent.click(screen.getByTitle('List'));
    expect(textarea().value).toBe('- one\n- two\nthree');
  });

  it('leaves the next line alone when whole lines are selected', () => {
    state.dna.brandVoice = doc('one\ntwo\nthree');
    renderEditor();

    // a triple-click selects the line and its line break
    textarea().setSelectionRange(0, 4);
    fireEvent.click(screen.getByTitle('List'));
    expect(textarea().value).toBe('- one\ntwo\nthree');
  });

  it('inserts a table at a line start and in the middle of a line', () => {
    state.dna.positioning = doc('Intro\n');
    renderEditor('positioning');

    textarea().setSelectionRange(6, 6);
    fireEvent.click(screen.getByTitle('Table'));
    expect(textarea().value).toBe(
      'Intro\n| Column | Column |\n| --- | --- |\n|  |  |\n'
    );
    cleanup();

    state.dna.positioning = doc('Before after');
    renderEditor('positioning');

    textarea().setSelectionRange(6, 6);
    fireEvent.click(screen.getByTitle('Table'));
    expect(textarea().value).toBe(
      'Before\n\n| Column | Column |\n| --- | --- |\n|  |  |\n\n after'
    );
  });

  it('shows the saver, and a former member when the saver is gone', () => {
    renderEditor();
    expect(screen.getByText(/^Last saved .* by Daniel Silva$/)).toBeTruthy();
    cleanup();

    state.dna.brandVoice = doc('# Voice', '2026-11-28T16:40:00.000Z', null);
    renderEditor();
    expect(screen.getByText(/^Last saved .* by a former member$/)).toBeTruthy();
  });

  it('shows the counts and the server export size', () => {
    state.dna.brandVoice = doc('Olá mundo 👋');
    renderEditor();

    expect(screen.getByText('3 words')).toBeTruthy();
    expect(screen.getByText('11 characters')).toBeTruthy();
    const size = screen.getByTestId('brand-export-size');
    expect(size.textContent).toBe('Export size 1,200 / 60,000');
    expect(size.className).not.toContain('text-orange-400');
  });

  it('warns when the export is above 80% of the cap', () => {
    state.exportData = { ...state.exportData, chars: 50000 };
    renderEditor();

    expect(screen.getByTestId('brand-export-size').className).toContain(
      'text-orange-400'
    );
  });

  it('hides the export size when the export request was refused', () => {
    state.exportData = { statusCode: 404, message: 'Not Found' };
    renderEditor();

    expect(screen.queryByTestId('brand-export-size')).toBeNull();
    expect(textarea()).toBeTruthy();
  });
});
