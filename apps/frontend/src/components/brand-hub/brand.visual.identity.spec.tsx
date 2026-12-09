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
  dna: undefined as any,
  permissions: undefined as any,
  mutateDna: undefined as any,
  mutateExport: undefined as any,
  fetch: undefined as any,
  toast: undefined as any,
}));

vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandDna: () => ({ data: state.dna, mutate: state.mutateDna }),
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

import { BrandVisualIdentity } from '@gitroom/frontend/components/brand-hub/brand.visual.identity';

const file = (id: string, name: string, size = 2048) => ({
  id,
  name,
  url: `https://api.example.test/public/brand-files/${id}.svg`,
  size,
});

const filledKit = () => ({
  colors: {
    primary: '#612BD3',
    secondary: '#1A1919',
    accent: '#FC69FF',
    background: '#0E0E0E',
    surface: '#201F1F',
    text: '#FFFFFF',
  },
  fonts: {
    headings: { family: 'Plus Jakarta Sans', weight: 700 },
    body: { family: 'Inter', weight: 400 },
  },
  logos: {
    primary: file('l1', 'postiz-logo.svg'),
    icon: file('l2', 'postiz-icon.svg'),
    lightBackground: file('l3', 'postiz-light.svg'),
    monochrome: null as any,
  },
  elements: [
    file('e1', 'Spark'),
    file('e2', 'Wave'),
    file('e3', 'Dots'),
    file('e4', 'Frame'),
    file('e5', 'Arrow'),
  ],
  updatedAt: '2026-11-28T16:40:00.000Z',
  updatedBy: 'Daniel Silva',
});

const emptyKit = () => ({
  colors: {
    primary: null as string | null,
    secondary: null as string | null,
    accent: null as string | null,
    background: null as string | null,
    surface: null as string | null,
    text: null as string | null,
  },
  fonts: { headings: null as any, body: null as any },
  logos: {
    primary: null as any,
    icon: null as any,
    lightBackground: null as any,
    monochrome: null as any,
  },
  elements: [] as any[],
  updatedAt: null as string | null,
  updatedBy: null as string | null,
});

const noDocument = () => ({
  markdown: null as string | null,
  updatedAt: null as string | null,
  updatedBy: null as string | null,
});

const dna = (visualIdentity: any) => ({
  brandVoice: noDocument(),
  positioning: noDocument(),
  visualIdentity,
});

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const svgFile = (name: string) =>
  new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], name, {
    type: 'image/svg+xml',
  });

const saveButton = () =>
  screen.queryByText('Save changes')?.closest('button') as
    | HTMLButtonElement
    | undefined;

const card = (title: string) =>
  screen.getByText(title).parentElement!.parentElement as HTMLElement;

const choose = (container: HTMLElement, chosen: File) => {
  const input = container.querySelector(
    'input[type="file"]'
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [chosen] } });
};

const colorInput = (label: string) =>
  within(screen.getByTestId(`brand-color-${label}`)).getByRole(
    'textbox'
  ) as HTMLInputElement;

const renderScreen = (onDirtyChange = vi.fn()) => {
  const result = render(<BrandVisualIdentity onDirtyChange={onDirtyChange} />);
  return { ...result, onDirtyChange };
};

const createObjectURL = URL.createObjectURL;
const revokeObjectURL = URL.revokeObjectURL;
let blobs = 0;

beforeEach(() => {
  state.dna = dna(filledKit());
  state.permissions = { canEdit: true, canManageEditors: true };
  state.mutateDna = vi.fn(async () => undefined);
  state.mutateExport = vi.fn(async () => undefined);
  state.fetch = vi.fn();
  state.toast = vi.fn();
  blobs = 0;
  URL.createObjectURL = vi.fn(() => `blob:local/${++blobs}`);
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  document.head
    .querySelectorAll('link[href^="https://fonts.googleapis.com"]')
    .forEach((link) => link.remove());
});

describe('BrandVisualIdentity', () => {
  it('renders the four cards of a filled kit, every SVG as an img', () => {
    const { container } = renderScreen();

    expect(screen.getByText('Visual Identity')).toBeTruthy();
    expect(screen.getByText('Logos')).toBeTruthy();
    expect(screen.getByText('Typography')).toBeTruthy();
    expect(screen.getByText('Colors')).toBeTruthy();
    expect(screen.getByText('Graphic Elements')).toBeTruthy();
    expect(screen.getByText('3 of 4 filled')).toBeTruthy();
    expect(screen.getByText('2 of 2 set')).toBeTruthy();
    expect(screen.getByText('6 of 6 set')).toBeTruthy();
    expect(screen.getByText('5 elements')).toBeTruthy();
    expect(screen.getAllByText('SVG only')).toHaveLength(2);
    expect(screen.getByText('HEX')).toBeTruthy();

    const images = Array.from(container.querySelectorAll('img'));
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      'https://api.example.test/public/brand-files/l1.svg',
      'https://api.example.test/public/brand-files/l2.svg',
      'https://api.example.test/public/brand-files/l3.svg',
      'https://api.example.test/public/brand-files/e1.svg',
      'https://api.example.test/public/brand-files/e2.svg',
      'https://api.example.test/public/brand-files/e3.svg',
      'https://api.example.test/public/brand-files/e4.svg',
      'https://api.example.test/public/brand-files/e5.svg',
    ]);
    // the kit is never inlined: only the small icons of the screen are svg
    expect(container.querySelector('object')).toBeNull();
    container.querySelectorAll('svg').forEach((svg) => {
      expect(svg.querySelector('script, image, foreignObject')).toBeNull();
    });

    const download = screen.getAllByText('Download')[0] as HTMLAnchorElement;
    expect(download.getAttribute('href')).toBe(
      'https://api.example.test/public/brand-files/l1.svg'
    );
    expect(download.getAttribute('target')).toBe('_blank');
    expect(download.getAttribute('download')).toBe('postiz-logo.svg');

    expect(screen.getAllByText('2.0 KB', { exact: false }).length).toBe(8);
    expect(screen.queryByText('Discard')).toBeNull();
    expect(saveButton()!.disabled).toBe(true);
    expect(screen.getByText('Add element')).toBeTruthy();
    expect(
      screen.getAllByText(
        'Upload plain SVG files. In Inkscape use Save As > Plain SVG; in Illustrator use File > Export > Export As > SVG.'
      )
    ).toHaveLength(2);
    expect(screen.getByText(/^Last saved .+ by Daniel Silva$/)).toBeTruthy();
  });

  it('loads the chosen fonts from Google Fonts once', () => {
    renderScreen();
    const links = Array.from(
      document.head.querySelectorAll(
        'link[href^="https://fonts.googleapis.com"]'
      )
    ).map((link) => link.getAttribute('href'));
    expect(links).toEqual([
      'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@700&display=swap',
      'https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap',
    ]);
    cleanup();
    renderScreen();
    expect(
      document.head.querySelectorAll(
        'link[href^="https://fonts.googleapis.com"]'
      )
    ).toHaveLength(2);
  });

  it('saves the whole kit with one multipart PUT, then updates the caches', async () => {
    const saved = dna({
      ...filledKit(),
      colors: { ...filledKit().colors, accent: '#D82D7E' },
    });
    state.fetch.mockResolvedValue(jsonResponse(200, saved));
    const { onDirtyChange } = renderScreen();

    fireEvent.change(colorInput('accent'), { target: { value: '#d82d7e' } });
    const monochrome = svgFile('mono.svg');
    choose(screen.getByTestId('brand-logo-monochrome'), monochrome);

    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    // the chosen file previews from a blob URL
    expect(
      screen
        .getByTestId('brand-logo-monochrome')
        .querySelector('img')!
        .getAttribute('src')
    ).toBe('blob:local/1');
    expect(saveButton()!.disabled).toBe(false);

    await act(async () => {
      fireEvent.click(saveButton()!);
    });

    expect(state.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = state.fetch.mock.calls[0];
    expect(url).toBe('/brand-hub/visual-identity');
    expect(options.method).toBe('PUT');
    expect(options.body).toBeInstanceOf(FormData);
    const body = options.body as FormData;
    expect(JSON.parse(body.get('kit') as string)).toEqual({
      colors: { ...filledKit().colors, accent: '#d82d7e' },
      fonts: filledKit().fonts,
      clear: [],
      elements: ['e1', 'e2', 'e3', 'e4', 'e5'].map((id, index) => ({
        id,
        name: filledKit().elements[index].name,
      })),
    });
    expect((body.get('logos.monochrome') as File).name).toBe('mono.svg');
    expect(Array.from((body as any).keys())).toEqual([
      'kit',
      'logos.monochrome',
    ]);

    expect(state.mutateDna).toHaveBeenCalledWith(saved, { revalidate: false });
    expect(state.mutateExport).toHaveBeenCalled();
    expect(state.toast).not.toHaveBeenCalled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local/1');
  });

  it('sends a removed logo as clear and new or replaced elements as parts', async () => {
    state.fetch.mockResolvedValue(jsonResponse(200, state.dna));
    renderScreen();

    fireEvent.click(
      within(screen.getByTestId('brand-logo-icon')).getByText('Remove')
    );
    expect(screen.getByText('2 of 4 filled')).toBeTruthy();
    fireEvent.click(
      within(screen.getByTestId('brand-element-e1')).getByText('Remove')
    );
    choose(screen.getByTestId('brand-element-e3'), svgFile('dots-v2.svg'));
    choose(
      screen.getByText('Add element').closest('label') as HTMLElement,
      svgFile('Sticker.svg')
    );
    expect(screen.getByText('5 elements')).toBeTruthy();
    expect(
      (screen.getAllByLabelText('Element name') as HTMLInputElement[]).map(
        (input) => input.value
      )
    ).toEqual(['Wave', 'Dots', 'Frame', 'Arrow', 'Sticker']);

    await act(async () => {
      fireEvent.click(saveButton()!);
    });

    const body = state.fetch.mock.calls[0][1].body as FormData;
    const kit = JSON.parse(body.get('kit') as string);
    expect(kit.clear).toEqual(['icon']);
    expect(kit.elements).toEqual([
      { id: 'e2', name: 'Wave' },
      { id: 'e3', name: 'Dots' },
      { id: 'e4', name: 'Frame' },
      { id: 'e5', name: 'Arrow' },
      { name: 'Sticker' },
    ]);
    expect((body.get('elements.1') as File).name).toBe('dots-v2.svg');
    expect((body.get('elements.4') as File).name).toBe('Sticker.svg');
    expect(Array.from((body as any).keys())).toEqual([
      'kit',
      'elements.1',
      'elements.4',
    ]);
  });

  it('restores the saved kit on Discard without a request', () => {
    const { onDirtyChange } = renderScreen();

    fireEvent.change(colorInput('accent'), { target: { value: '#000000' } });
    fireEvent.change(screen.getAllByLabelText('Element name')[0], {
      target: { value: 'Renamed' },
    });
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    fireEvent.click(screen.getByText('Discard'));

    expect(colorInput('accent').value).toBe('#FC69FF');
    expect(
      (screen.getAllByLabelText('Element name')[0] as HTMLInputElement).value
    ).toBe('Spark');
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('is not dirty when an edit is typed back to the saved value', () => {
    renderScreen();
    fireEvent.change(colorInput('accent'), { target: { value: '#000000' } });
    fireEvent.change(colorInput('accent'), { target: { value: '#FC69FF' } });
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('checks a HEX value on the client', () => {
    renderScreen();

    fireEvent.change(colorInput('accent'), { target: { value: '#D82D7' } });

    expect(
      within(screen.getByTestId('brand-swatch-accent')).getByText('No preview')
    ).toBeTruthy();
    expect(
      screen.getByText('Use 6 characters, 0–9 and A–F. Example: #D82D7E')
    ).toBeTruthy();
    expect(colorInput('accent').className).toContain('border-red-500');
    expect(
      screen.getByText(
        '1 thing needs fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.'
      )
    ).toBeTruthy();
    expect(within(card('Colors')).getByText('1 error')).toBeTruthy();
    expect(screen.getByText('5 of 6 set')).toBeTruthy();
    expect(saveButton()!.disabled).toBe(true);
  });

  it('asks for a weight and keeps it only when the new family has it', () => {
    renderScreen();
    const body = screen.getByTestId('brand-font-body');
    const [family, weight] = within(body).getAllByRole(
      'combobox'
    ) as HTMLSelectElement[];

    // Inter 400 -> Lato has 400
    fireEvent.change(family, { target: { value: 'Lato' } });
    expect(weight.value).toBe('400');
    expect(within(body).getByText('400 Regular')).toBeTruthy();

    // Lato 100 -> Lora has no 100
    fireEvent.change(weight, { target: { value: '100' } });
    fireEvent.change(family, { target: { value: 'Lora' } });
    expect(weight.value).toBe('');
    expect(
      within(body).getByText('Choose a weight to see the Body font here.')
    ).toBeTruthy();
    expect(
      within(body).getByText('Choose a weight for the Body font.')
    ).toBeTruthy();
    expect(within(card('Typography')).getByText('1 error')).toBeTruthy();
    expect(screen.getByText('1 of 2 set')).toBeTruthy();
    expect(saveButton()!.disabled).toBe(true);

    fireEvent.change(family, { target: { value: '' } });
    expect(
      within(body).getByText('Choose a font to see it here.')
    ).toBeTruthy();
    expect(screen.queryByText('Choose a weight for the Body font.')).toBeNull();
  });

  it('refuses a bitmap and checks element names on the client', () => {
    renderScreen();

    choose(
      screen.getByTestId('brand-logo-monochrome'),
      new File(['x'], 'logo.png', { type: 'image/png' })
    );
    expect(
      screen.getByText('logo.png is a PNG. This slot only accepts SVG files.')
    ).toBeTruthy();

    const names = screen.getAllByLabelText('Element name');
    fireEvent.change(names[0], { target: { value: '  ' } });
    fireEvent.change(names[2], { target: { value: 'wave' } });
    expect(screen.getByText('Give this element a name.')).toBeTruthy();
    expect(
      screen.getByText('An element with this name already exists.')
    ).toBeTruthy();
    expect(screen.getByTestId('brand-element-e3').className).toContain(
      'border-red-500'
    );
    expect(within(card('Logos')).getByText('1 error')).toBeTruthy();
    expect(within(card('Graphic Elements')).getByText('2 errors')).toBeTruthy();
    expect(
      screen.getByText(
        '3 things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.'
      )
    ).toBeTruthy();
    expect(saveButton()!.disabled).toBe(true);
  });

  it('hides Add element at the element limit', () => {
    state.dna = dna({
      ...filledKit(),
      elements: Array.from({ length: 20 }, (_, i) => file(`x${i}`, `E${i}`)),
    });
    renderScreen();
    expect(screen.getByText('20 elements')).toBeTruthy();
    expect(screen.queryByText('Add element')).toBeNull();
  });

  it('maps a 400 to the failing slot, role, input and element', async () => {
    state.fetch.mockResolvedValue(
      jsonResponse(400, {
        message: '5 things need fixing before you can save',
        errors: [
          {
            path: 'logos.monochrome',
            message: 'This SVG contains a script or event handler.',
          },
          { path: 'fonts.body', message: 'Inter does not come in weight 950.' },
          { path: 'colors.accent', message: 'Server says no.' },
          {
            path: 'elements.3',
            message: 'This SVG references an external file.',
          },
          { path: 'kit', message: 'Send the kit as a JSON object.' },
        ],
      })
    );
    renderScreen();
    fireEvent.change(colorInput('accent'), { target: { value: '#D82D7E' } });
    choose(screen.getByTestId('brand-logo-monochrome'), svgFile('mono.svg'));

    await act(async () => {
      fireEvent.click(saveButton()!);
    });

    expect(
      screen.getByText(
        '5 things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.'
      )
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('brand-logo-monochrome')).getByText(
        'This SVG contains a script or event handler.'
      )
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('brand-font-body')).getByText(
        'Inter does not come in weight 950.'
      )
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('brand-color-accent')).getByText(
        'Server says no.'
      )
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('brand-element-e4')).getByText(
        'This SVG references an external file.'
      )
    ).toBeTruthy();
    // no card for the kit field: listed under the banner
    expect(
      within(screen.getByRole('alert')).getByText(
        'Send the kit as a JSON object.'
      )
    ).toBeTruthy();
    expect(within(card('Logos')).getByText('1 error')).toBeTruthy();
    expect(within(card('Typography')).getByText('1 error')).toBeTruthy();
    expect(within(card('Colors')).getByText('1 error')).toBeTruthy();
    expect(within(card('Graphic Elements')).getByText('1 error')).toBeTruthy();
    expect(saveButton()!.disabled).toBe(true);
    expect(state.toast).not.toHaveBeenCalled();
    expect(state.mutateDna).not.toHaveBeenCalled();

    // removing an earlier element keeps the message on the same element
    fireEvent.click(
      within(screen.getByTestId('brand-element-e1')).getByText('Remove')
    );
    expect(
      within(screen.getByTestId('brand-element-e4')).getByText(
        'This SVG references an external file.'
      )
    ).toBeTruthy();
    expect(screen.queryByText('Send the kit as a JSON object.')).toBeNull();

    // editing a field drops its server error
    fireEvent.change(colorInput('accent'), { target: { value: '#D82D7F' } });
    expect(screen.queryByText('Server says no.')).toBeNull();
    expect(
      screen.getByText(
        '3 things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.'
      )
    ).toBeTruthy();

    fireEvent.click(screen.getByText('Discard'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the empty state', () => {
    state.dna = dna(emptyKit());
    renderScreen();

    expect(screen.getByText('0 of 4 filled')).toBeTruthy();
    expect(screen.getByText('0 of 2 set')).toBeTruthy();
    expect(screen.getByText('0 of 6 set')).toBeTruthy();
    expect(screen.getByText('0 elements')).toBeTruthy();
    expect(screen.getByText('No graphic elements yet')).toBeTruthy();
    expect(screen.getAllByText('Select a font')).toHaveLength(2);
    expect(screen.getAllByText('Choose a font to see it here.')).toHaveLength(
      2
    );
    expect(
      screen.getByText('The symbol on its own, for avatars and small sizes.')
    ).toBeTruthy();
    expect(screen.getByTestId('brand-swatch-primary').className).toContain(
      'border-dashed'
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Not saved yet')).toBeTruthy();
  });

  it('adds the first element from the empty area', () => {
    state.dna = dna(emptyKit());
    renderScreen();

    choose(
      screen
        .getByText('No graphic elements yet')
        .closest('label') as HTMLElement,
      svgFile('Badge.svg')
    );

    expect(screen.getByText('1 element')).toBeTruthy();
    expect(
      (screen.getByLabelText('Element name') as HTMLInputElement).value
    ).toBe('Badge');
  });

  it('is read-only without edit rights', () => {
    state.permissions = { canEdit: false, canManageEditors: false };
    const { container } = renderScreen();

    expect(screen.queryByText('Save changes')).toBeNull();
    expect(screen.queryByText('Discard')).toBeNull();
    expect(screen.queryByText('Replace')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.queryByText('Add element')).toBeNull();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getAllByText('Download')).toHaveLength(3);
    (screen.getAllByRole('combobox') as HTMLSelectElement[]).forEach((select) =>
      expect(select.disabled).toBe(true)
    );
    (screen.getAllByRole('textbox') as HTMLInputElement[]).forEach((input) =>
      expect(input.readOnly).toBe(true)
    );
  });

  it('keeps the edits and shows a toast when the save fails', async () => {
    state.fetch.mockResolvedValueOnce(jsonResponse(500, { message: 'boom' }));
    state.fetch.mockRejectedValueOnce(new Error('Failed to fetch'));
    renderScreen();
    fireEvent.change(colorInput('accent'), { target: { value: '#000000' } });

    await act(async () => {
      fireEvent.click(saveButton()!);
    });
    await act(async () => {
      fireEvent.click(saveButton()!);
    });

    expect(state.toast).toHaveBeenCalledTimes(2);
    expect(state.toast).toHaveBeenCalledWith(
      'The changes could not be saved.',
      'warning'
    );
    expect(colorInput('accent').value).toBe('#000000');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(state.mutateDna).not.toHaveBeenCalled();
  });

  it('sets a file dropped on an empty slot or on an element tile', () => {
    renderScreen();

    fireEvent.drop(
      screen.getByTestId('brand-logo-monochrome').querySelector('label')!,
      { dataTransfer: { files: [svgFile('mono.svg')] } }
    );
    expect(
      screen
        .getByTestId('brand-logo-monochrome')
        .querySelector('img')!
        .getAttribute('src')
    ).toBe('blob:local/1');
    expect(screen.getByText('4 of 4 filled')).toBeTruthy();

    fireEvent.drop(screen.getByTestId('brand-element-e2'), {
      dataTransfer: { files: [svgFile('wave-v2.svg')] },
    });
    expect(
      screen
        .getByTestId('brand-element-e2')
        .querySelector('img')!
        .getAttribute('src')
    ).toBe('blob:local/2');
    expect(
      within(screen.getByTestId('brand-element-e2')).getByText('wave-v2.svg', {
        exact: false,
      })
    ).toBeTruthy();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('ignores a drop in read-only', () => {
    state.permissions = { canEdit: false, canManageEditors: false };
    const { onDirtyChange } = renderScreen();

    const slot = screen.getByTestId('brand-logo-monochrome');
    fireEvent.drop(slot.firstElementChild!, {
      dataTransfer: { files: [svgFile('mono.svg')] },
    });
    fireEvent.drop(screen.getByTestId('brand-element-e2'), {
      dataTransfer: { files: [svgFile('wave-v2.svg')] },
    });

    expect(slot.querySelector('img')).toBeNull();
    expect(screen.getByText('3 of 4 filled')).toBeTruthy();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it('hides the file controls while a save is in flight', async () => {
    let resolve: (response: Response) => void = () => undefined;
    state.fetch.mockReturnValue(
      new Promise<Response>((r) => {
        resolve = r;
      })
    );
    const { container } = renderScreen();
    fireEvent.change(colorInput('accent'), { target: { value: '#000000' } });

    await act(async () => {
      fireEvent.click(saveButton()!);
    });

    expect(screen.queryByText('Replace')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.queryByText('Add element')).toBeNull();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    fireEvent.drop(screen.getByTestId('brand-element-e2'), {
      dataTransfer: { files: [svgFile('wave-v2.svg')] },
    });
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    await act(async () => {
      resolve(jsonResponse(200, state.dna));
    });
    expect(screen.getAllByText('Replace').length).toBeGreaterThan(0);
  });

  it('toasts the server message of a refused save and keeps the edits', async () => {
    state.fetch.mockResolvedValueOnce(
      jsonResponse(400, {
        message:
          'The export would be 61,000 characters, over the 60,000 limit.',
      })
    );
    state.fetch.mockResolvedValueOnce(
      jsonResponse(404, { message: 'Graphic Element not found' })
    );
    renderScreen();
    fireEvent.change(colorInput('accent'), { target: { value: '#000000' } });

    await act(async () => {
      fireEvent.click(saveButton()!);
    });
    expect(state.toast).toHaveBeenLastCalledWith(
      'The export would be 61,000 characters, over the 60,000 limit.',
      'warning'
    );
    expect(screen.queryByRole('alert')).toBeNull();

    await act(async () => {
      fireEvent.click(saveButton()!);
    });
    expect(state.toast).toHaveBeenLastCalledWith(
      'Graphic Element not found',
      'warning'
    );
    expect(colorInput('accent').value).toBe('#000000');
    expect(state.mutateDna).not.toHaveBeenCalled();
  });

  it('refuses a file over 200 KB on the client', () => {
    renderScreen();
    choose(
      screen.getByTestId('brand-logo-monochrome'),
      new File(['a'.repeat(200 * 1024 + 1)], 'big.svg', {
        type: 'image/svg+xml',
      })
    );
    expect(
      within(screen.getByTestId('brand-logo-monochrome')).getByText(
        'This SVG is over 200 KB. Upload a smaller file.'
      )
    ).toBeTruthy();
    expect(within(card('Logos')).getByText('1 error')).toBeTruthy();
    expect(saveButton()!.disabled).toBe(true);
  });

  it('completes a HEX typed without #', () => {
    renderScreen();
    fireEvent.change(colorInput('accent'), { target: { value: 'd82d7e' } });
    expect(colorInput('accent').value).toBe('#d82d7e');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saveButton()!.disabled).toBe(false);
  });

  it('cuts a long file name to a 100 character element name', () => {
    renderScreen();
    choose(
      screen.getByText('Add element').closest('label') as HTMLElement,
      svgFile(`${'n'.repeat(120)}.svg`)
    );
    const names = screen.getAllByLabelText(
      'Element name'
    ) as HTMLInputElement[];
    expect(names[names.length - 1].value).toBe('n'.repeat(100));
  });

  it('renders nothing for an error body in the cache', () => {
    state.dna = { message: 'Forbidden' };
    const { container } = renderScreen();
    expect(container.innerHTML).toBe('');
  });
});
