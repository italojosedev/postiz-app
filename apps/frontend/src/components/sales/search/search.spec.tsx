// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const state = vi.hoisted(() => ({
  mobile: false,
  connected: true,
  scraper: undefined as any,
  centre: undefined as any,
  cnpj: [] as any[],
  role: 'ADMIN',
  search: undefined as any,
  candidates: undefined as any,
  error: undefined as any,
}));
const toast = vi.hoisted(() => vi.fn());
const revalidate = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const estimate = vi.hoisted(() => vi.fn());
const startSearch = vi.hoisted(() => vi.fn());
const accept = vi.hoisted(() => vi.fn());
const discard = vi.hoisted(() => vi.fn());
const useSalesSearch = vi.hoisted(() => vi.fn());
const useSalesCandidates = vi.hoisted(() => vi.fn());
const modal = vi.hoisted(() => ({ open: vi.fn() }));

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('swr')>()),
  useSWRConfig: () => ({ mutate: revalidate }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: modal.open, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesSources: () => ({
    data: {
      google: {
        connected: state.connected,
        status: 'CONNECTED',
        maxRadiusKm: 50,
      },
      scraper: state.scraper,
      cnpjSearch: state.cnpj,
      usage: [
        {
          sku: 'PLACE_DETAILS_ENTERPRISE',
          label: 'Enterprise (phone, website, rating)',
          used: 612,
          freeCap: 1000,
          hardLimit: 1000,
          state: 'ok',
        },
        {
          sku: 'cnpja-search',
          label: 'Cnpja-search',
          used: 310,
          freeCap: 1000,
          hardLimit: 1000,
          state: 'ok',
        },
      ],
    },
  }),
  useIbgeCnaes: (q: string) => ({
    data: q
      ? [
          { code: '5611201', label: 'Restaurantes' },
          { code: '5611203', label: 'Lanchonetes' },
          { code: '5611204', label: 'Bares' },
          { code: '5611205', label: 'Bares com música' },
          { code: '5612100', label: 'Serviços ambulantes' },
          { code: '5620101', label: 'Fornecimento de refeições' },
        ]
      : undefined,
  }),
  useIbgeMunicipalities: (q: string) => ({
    data: q ? [{ code: '3550308', name: 'São Paulo', state: 'SP' }] : undefined,
  }),
  useIbgeCentre: (q: string) => ({ data: q ? state.centre : undefined }),
  useSalesPlans: () => ({
    data: [
      {
        id: 'p1',
        name: 'Clinics',
        icp: {
          categories: [
            'dental clinic',
            '56.11-2/01',
            '5611-2/03',
            'dermatology',
          ],
          exclude: [] as string[],
        },
      },
      {
        id: 'p2',
        name: 'Everything',
        icp: {
          categories: Array.from(
            { length: 30 },
            (_v, i) => `category number ${String(i).padStart(2, '0')}`
          ),
          exclude: [] as string[],
        },
      },
    ],
  }),
  useSalesSearches: () => ({ data: [] as any[] }),
  useSalesSearch,
  useSalesCandidates,
  useSalesActions: () => ({ estimate, startSearch, accept, discard }),
}));

import { SearchForm } from '@gitroom/frontend/components/sales/search/search.form';
import { ReviewList } from '@gitroom/frontend/components/sales/search/review.list';

const line = {
  sku: 'PLACE_DETAILS_ENTERPRISE',
  needed: 60,
  used: 612,
  freeCap: 1000,
  hardLimit: 1000,
};
const okEstimate = {
  lines: [line],
  passesFree: false,
  passesHard: false,
  noKey: false,
};

const candidate = (id: string, over: any = {}) => ({
  id,
  name: `Business ${id}`,
  address: 'R. Um, 1',
  city: 'São Paulo',
  categories: ['Dental clinic'],
  rating: 3.7,
  reviewsCount: 41,
  website: null as any,
  signals: {
    noWebsite: true,
    siteDown: false,
    notHttps: false,
    rating: 3.7,
    reviewsCount: 41,
    openedMonthsAgo: null,
    hasPhone: false,
    hasEmail: false,
  },
  fitScore: 88,
  fitParts: [{ key: 'no_website', points: 20 }],
  disqualified: null as any,
  review: 'PENDING',
  duplicateOfDealId: null as any,
  source: 'google',
  ...over,
});

const search = (over: any = {}) => ({
  id: 's1',
  status: 'DONE',
  found: 3,
  enriched: 3,
  failure: null as any,
  query: { text: 'dental clinic', city: 'São Paulo', limit: 60 },
  planId: 'p1',
  createdAt: new Date().toISOString(),
  ...over,
});

const fillAndSearch = () => {
  fireEvent.change(screen.getByLabelText('What to look for'), {
    target: { value: 'dental clinic' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
};

describe('Find businesses', () => {
  beforeEach(() => {
    state.mobile = false;
    state.connected = true;
    state.scraper = undefined;
    state.centre = undefined;
    state.role = 'ADMIN';
    estimate.mockResolvedValue({ ok: true, data: okEstimate });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('without a key the Search button is disabled with the settings link', () => {
    state.connected = false;
    render(<SearchForm />);
    expect(
      (screen.getByRole('button', { name: 'Search' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      screen.getByRole('link', { name: /Google key/ }).getAttribute('href')
    ).toBe('/sales/settings');
  });

  it('Use plan ICP keeps the search text within 120 characters, whole categories only', () => {
    render(<SearchForm />);
    fireEvent.change(screen.getByLabelText('Sales plan'), {
      target: { value: 'p2' },
    });
    fireEvent.click(screen.getByText('Use plan ICP'));

    const text = (screen.getByLabelText('What to look for') as HTMLInputElement)
      .value;
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text.startsWith('category number 00, category number 01')).toBe(
      true
    );
    expect(
      text.split(', ').every((part) => /^category number \d\d$/.test(part))
    ).toBe(true);
  });

  it('the estimate text shows 60 of 1,000', async () => {
    render(<SearchForm />);
    expect(
      await screen.findByText(
        /About 60 businesses · uses 60 of your 1,000 free Enterprise/
      )
    ).toBeTruthy();
    expect(estimate).toHaveBeenCalledWith(60);
    expect(screen.getAllByTestId('usage-meter')).toHaveLength(1);
  });

  it('PASSES_FREE opens the dialog and Continue resends with confirm continue_on_key', async () => {
    startSearch
      .mockResolvedValueOnce({
        ok: true,
        data: {
          ok: false,
          reason: 'PASSES_FREE',
          estimate: { ...okEstimate, passesFree: true },
        },
      })
      .mockResolvedValueOnce({ ok: true, data: { id: 's9' } });
    render(<SearchForm />);
    fillAndSearch();
    await waitFor(() => expect(modal.open).toHaveBeenCalled());
    expect(startSearch.mock.calls[0][0].confirm).toBeUndefined();

    render(<div>{modal.open.mock.calls[0][0].children(vi.fn())}</div>);
    expect(screen.queryByText(/free scraper/i)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Continue on my key (Google bills you)',
      })
    );
    await waitFor(() =>
      expect(startSearch).toHaveBeenLastCalledWith(
        expect.objectContaining({
          text: 'dental clinic',
          limit: 60,
          confirm: 'continue_on_key',
        })
      )
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/sales/search/s9'));
  });

  it('the quota dialog offers Use the free scraper only when it is on', async () => {
    const refused = {
      ok: true,
      data: {
        ok: false,
        reason: 'PASSES_FREE',
        estimate: { ...okEstimate, passesFree: true },
      },
    };
    state.scraper = {
      available: true,
      on: false,
      optInAt: null,
      optInBy: null,
    };
    startSearch.mockResolvedValueOnce(refused);
    render(<SearchForm />);
    fillAndSearch();
    await waitFor(() => expect(modal.open).toHaveBeenCalled());
    render(<div>{modal.open.mock.calls[0][0].children(vi.fn())}</div>);
    expect(
      screen.queryByRole('button', { name: 'Use the free scraper' })
    ).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'Turn on the free scraper in Sources' })
        .getAttribute('href')
    ).toBe('/sales/settings');
    cleanup();
    modal.open.mockClear();

    state.scraper = { available: true, on: true, optInAt: null, optInBy: null };
    startSearch
      .mockResolvedValueOnce(refused)
      .mockResolvedValueOnce({ ok: true, data: { id: 's7' } });
    render(<SearchForm />);
    fillAndSearch();
    await waitFor(() => expect(modal.open).toHaveBeenCalled());
    render(<div>{modal.open.mock.calls[0][0].children(vi.fn())}</div>);
    fireEvent.click(
      screen.getByRole('button', { name: 'Use the free scraper' })
    );
    await waitFor(() =>
      expect(startSearch).toHaveBeenLastCalledWith(
        expect.objectContaining({ confirm: 'use_scraper' })
      )
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/sales/search/s7'));
  });

  it('without a key the scraper search starts when it is on, and admins see the link when it is off', async () => {
    state.connected = false;
    state.scraper = {
      available: true,
      on: false,
      optInAt: null,
      optInBy: null,
    };
    render(<SearchForm />);
    expect(
      screen.queryByRole('button', { name: 'Use the free scraper' })
    ).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'Turn on the free scraper in Sources' })
        .getAttribute('href')
    ).toBe('/sales/settings');
    cleanup();

    state.scraper = { available: true, on: true, optInAt: null, optInBy: null };
    startSearch.mockResolvedValueOnce({ ok: true, data: { id: 's8' } });
    render(<SearchForm />);
    fireEvent.change(screen.getByLabelText('What to look for'), {
      target: { value: 'dental clinic' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Use the free scraper' })
    );
    await waitFor(() =>
      expect(startSearch).toHaveBeenCalledWith(
        expect.objectContaining({ confirm: 'use_scraper' })
      )
    );
  });

  it('the free scraper offers a 100 km radius and the form names the centre it uses', async () => {
    render(<SearchForm />);
    const options = () =>
      Array.from(
        (screen.getByLabelText('Radius') as HTMLSelectElement).options
      ).map((option) => option.value);
    expect(options()).not.toContain('100');
    cleanup();

    state.connected = false;
    state.scraper = {
      available: true,
      on: true,
      optInAt: null,
      optInBy: null,
      maxRadiusKm: 100,
    };
    state.centre = {
      status: 'found',
      municipality: {
        code: '3108206',
        name: 'Bom Jesus do Galho',
        state: 'MG',
      },
    };
    render(<SearchForm />);
    expect(options()).toContain('100');
    fireEvent.change(screen.getByLabelText('Where'), {
      target: { value: 'Bom Jesus do Galho' },
    });
    fireEvent.change(screen.getByLabelText('Radius'), {
      target: { value: '100' },
    });
    expect(
      await screen.findByText(
        'Centre: Bom Jesus do Galho (MG), radius of 100 km'
      )
    ).toBeTruthy();
    cleanup();

    state.centre = { status: 'ambiguous', options: [] };
    render(<SearchForm />);
    fireEvent.change(screen.getByLabelText('Where'), {
      target: { value: 'Bom Jesus' },
    });
    expect(
      await screen.findByText(
        'More than one city has this name: type "City, UF" to use the radius.'
      )
    ).toBeTruthy();
  });

  it('HARD_LIMIT disables Continue', async () => {
    startSearch.mockResolvedValueOnce({
      ok: true,
      data: {
        ok: false,
        reason: 'HARD_LIMIT',
        estimate: { ...okEstimate, passesFree: true, passesHard: true },
      },
    });
    render(<SearchForm />);
    fillAndSearch();
    await waitFor(() => expect(modal.open).toHaveBeenCalled());
    render(<div>{modal.open.mock.calls[0][0].children(vi.fn())}</div>);
    expect(
      (
        screen.getByRole('button', {
          name: 'Continue on my key (Google bills you)',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      screen.getByText(
        'Your monthly limit for this key is reached. An admin can raise it in Sources.'
      )
    ).toBeTruthy();
  });
});

describe('Review list', () => {
  beforeEach(() => {
    state.mobile = false;
    state.search = search();
    state.error = undefined;
    state.candidates = [candidate('a'), candidate('b')];
    useSalesSearch.mockImplementation(() => ({
      data: state.search,
      error: state.error,
    }));
    useSalesCandidates.mockImplementation(() => ({
      data: state.candidates,
      mutate: vi.fn(),
    }));
    revalidate.mockResolvedValue(undefined);
    accept.mockResolvedValue({
      ok: true,
      data: { accepted: ['a', 'b'], skipped: [] },
    });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('a RUNNING search polls and shows progress', () => {
    state.search = search({ status: 'RUNNING', found: 42, enriched: 19 });
    render(<ReviewList id="s1" />);
    expect(useSalesSearch).toHaveBeenCalledWith('s1');
    expect(
      screen.getByText('19 of 42 checked · you can leave this page')
    ).toBeTruthy();
  });

  it('bulk Accept sends the selected ids and the plan', async () => {
    render(<ReviewList id="s1" />);
    fireEvent.click(screen.getByLabelText('Business a'));
    fireEvent.click(screen.getByLabelText('Business b'));
    fireEvent.change(screen.getByLabelText('Accept to plan'), {
      target: { value: 'p1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Accept 2' }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith(['a', 'b'], 'p1'));
  });

  it('a duplicate row has no checkbox', () => {
    state.candidates = [
      candidate('a'),
      candidate('dup', { duplicateOfDealId: 'd1' }),
    ];
    render(<ReviewList id="s1" />);
    const row = screen.getByTestId('candidate-dup');
    expect(within(row).queryByRole('checkbox')).toBeNull();
    expect(within(row).getByText('Already in the pipeline')).toBeTruthy();
    expect(
      within(row).getByText('Open').closest('a')!.getAttribute('href')
    ).toBe('/sales?deal=d1');
    expect(
      within(screen.getByTestId('candidate-a')).getByRole('checkbox')
    ).toBeTruthy();
  });

  it('skipped ids show the someone-else note', async () => {
    accept.mockResolvedValue({
      ok: true,
      data: { accepted: ['a'], skipped: ['b'] },
    });
    render(<ReviewList id="s1" />);
    fireEvent.click(
      within(screen.getByTestId('candidate-a')).getByRole('button', {
        name: 'Accept',
      })
    );
    expect(
      await screen.findByText('1 were already reviewed by someone else.')
    ).toBeTruthy();
    await waitFor(() => expect(revalidate).toHaveBeenCalled());
  });

  it('the disqualified group is collapsed', () => {
    state.candidates = [
      candidate('a'),
      candidate('x', { disqualified: 'closed', fitScore: 0, fitParts: [] }),
    ];
    render(<ReviewList id="s1" />);
    expect(screen.queryByTestId('candidate-x')).toBeNull();
    fireEvent.click(screen.getByText('1 not a fit'));
    expect(screen.getByTestId('candidate-x')).toBeTruthy();
  });

  it('a DONE search that found nothing shows the empty state, not All reviewed', () => {
    state.search = search({ found: 0, enriched: 0 });
    state.candidates = [];
    render(<ReviewList id="s1" />);
    expect(
      screen.getByText('No businesses found for this search.')
    ).toBeTruthy();
    expect(screen.queryByText('All reviewed')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Search again' }).getAttribute('href')
    ).toBe('/sales/search');
  });

  it('a FAILED search with no candidates keeps the failure, not All reviewed', () => {
    state.search = search({
      status: 'FAILED',
      found: 0,
      failure: 'Google refused the key',
    });
    state.candidates = [];
    render(<ReviewList id="s1" />);
    expect(screen.getByText('Google refused the key')).toBeTruthy();
    expect(screen.queryByText('All reviewed')).toBeNull();
    expect(screen.getByRole('link', { name: 'Search again' })).toBeTruthy();
  });

  it('a DONE search with everything reviewed shows All reviewed', () => {
    state.candidates = [];
    render(<ReviewList id="s1" />);
    expect(screen.getByText('All reviewed')).toBeTruthy();
  });

  it('a 404 search renders the error and the link, not Loading', () => {
    state.search = undefined;
    state.error = new Error('Sales request failed with 404');
    render(<ReviewList id="gone" />);
    expect(screen.getByText('This search could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('Loading')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Search again' }).getAttribute('href')
    ).toBe('/sales/search');
  });
});

const cnpjSource = (over: any = {}) => ({
  provider: 'cnpja',
  title: 'CNPJá',
  plans: ['free', 'paid'],
  signupUrl: null as any,
  connected: true,
  status: 'CONNECTED',
  updatedAt: null as any,
  isDefault: true,
  ...over,
});

const pickCnae = async (query: string, name: RegExp) => {
  fireEvent.change(screen.getByLabelText('Activities (CNAE)'), {
    target: { value: query },
  });
  fireEvent.click(await screen.findByRole('option', { name }));
};

const pickCity = async () => {
  fireEvent.change(screen.getByLabelText('City'), {
    target: { value: 'são' },
  });
  fireEvent.click(await screen.findByRole('option', { name: /São Paulo/ }));
};

describe('CNPJ search', () => {
  beforeEach(() => {
    state.mobile = false;
    state.connected = false;
    state.role = 'ADMIN';
    state.cnpj = [cnpjSource()];
    startSearch.mockResolvedValue({ ok: true, data: { id: 's9' } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('the CNPJ mode needs a CNAE and a city', async () => {
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    const button = screen.getByRole('button', {
      name: 'Search',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    await pickCnae('rest', /Restaurantes/);
    expect(button.disabled).toBe(true);

    await pickCity();
    expect(button.disabled).toBe(false);

    fireEvent.click(button);
    await waitFor(() =>
      expect(startSearch).toHaveBeenCalledWith({
        mode: 'cnpj',
        provider: 'cnpja',
        cnaes: ['5611201'],
        municipalityCode: '3550308',
        limit: 200,
      })
    );
    expect(push).toHaveBeenCalledWith('/sales/search/s9');
  });

  it('the CNAE picker stops at 5', async () => {
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    await pickCnae('bar', /Restaurantes/);
    await pickCnae('bar', /Lanchonetes/);
    await pickCnae('bar', /5611-2\/04 Bares$/);
    await pickCnae('bar', /Bares com música/);
    await pickCnae('bar', /Serviços ambulantes/);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(5);
    fireEvent.change(screen.getByLabelText('Activities (CNAE)'), {
      target: { value: 'bar' },
    });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByText('Up to 5 activities')).toBeTruthy();
  });

  it('without a CNPJ source the form links to Sources', () => {
    state.cnpj = [cnpjSource({ connected: false, status: null })];
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    expect(
      screen
        .getByRole('link', { name: 'Connect a CNPJ source in Sources' })
        .getAttribute('href')
    ).toBe('/sales/settings');
    expect(
      (screen.getByRole('button', { name: 'Search' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('Use plan ICP fills only the CNAE codes of the plan', () => {
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    fireEvent.change(screen.getByLabelText('Sales plan'), {
      target: { value: 'p1' },
    });
    fireEvent.click(screen.getByText('Use plan ICP'));
    expect(screen.getByText('5611-2/01')).toBeTruthy();
    expect(screen.getByText('5611-2/03')).toBeTruthy();
    expect(screen.queryByText(/dental clinic/)).toBeNull();
  });

  it('shows the server message when the search is refused', async () => {
    startSearch.mockResolvedValue({
      ok: false,
      status: 503,
      body: { message: 'The IBGE list is not available right now' },
    });
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    await pickCnae('rest', /Restaurantes/);
    await pickCity();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The IBGE list is not available right now',
        'warning'
      )
    );
  });

  const cnpjEstimate = {
    lines: [
      {
        sku: 'cnpja-search',
        needed: 200,
        used: 900,
        freeCap: 1000,
        hardLimit: 1000,
      },
    ],
    passesFree: true,
    passesHard: false,
    noKey: false,
  };

  const fillCnpj = async () => {
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    await pickCnae('rest', /Restaurantes/);
    await pickCity();
  };

  it('a CNPJ search past the free quota asks to continue on the key', async () => {
    startSearch
      .mockResolvedValueOnce({
        ok: true,
        data: { ok: false, reason: 'PASSES_FREE', estimate: cnpjEstimate },
      })
      .mockResolvedValueOnce({ ok: true, data: { id: 's9' } });
    render(<SearchForm />);
    await fillCnpj();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(modal.open).toHaveBeenCalled());
    expect(estimate).toHaveBeenCalledWith(200, 'cnpja');

    const { children } = modal.open.mock.calls[0][0];
    const dialog = render(children(vi.fn()));
    expect(screen.queryByText('Use the free scraper')).toBeNull();
    fireEvent.click(
      dialog.getByRole('button', { name: 'Continue on my CNPJá key' })
    );
    await waitFor(() => expect(startSearch).toHaveBeenCalledTimes(2));
    expect(startSearch.mock.calls[1][0]).toMatchObject({
      mode: 'cnpj',
      provider: 'cnpja',
      confirm: 'continue_on_key',
    });
  });

  it('a CNPJ search past the admin limit shows the limit message', async () => {
    startSearch.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'HARD_LIMIT', estimate: cnpjEstimate },
    });
    render(<SearchForm />);
    await fillCnpj();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'This source reached its monthly limit. An admin can raise it in Sources.',
        'warning'
      )
    );
    expect(modal.open).not.toHaveBeenCalled();
  });

  it('a refused CNPJ estimate leaves no estimate line', async () => {
    estimate
      .mockResolvedValueOnce({ ok: true, data: cnpjEstimate })
      .mockResolvedValue({ ok: false, status: 400, body: {} });
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    expect(await screen.findByText(/uses 200 of your 1,000/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('At most'), {
      target: { value: '100' },
    });
    await waitFor(() =>
      expect(screen.queryByText(/uses 200 of your/)).toBeNull()
    );
  });

  it('shows the meter of the chosen source', () => {
    render(<SearchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'CNPJ (CNAE + city)' }));
    expect(screen.getByText('310 / 1,000')).toBeTruthy();
  });
});
