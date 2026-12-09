// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => <div>loading</div>,
}));
// What each chart was drawn with
const charts = vi.hoisted(() => [] as any[]);
vi.mock('chart.js/auto', () => ({
  default: class {
    constructor(_canvas: unknown, config: unknown) {
      charts.push(config);
    }
    destroy(): void {
      return undefined;
    }
  },
}));

import {
  TelemetryNote,
  TelemetryTab,
} from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import {
  VariantsByCopy,
  VariantsMatrix,
} from '@gitroom/frontend/components/ads/detail/variants.matrix';
import dayjs from 'dayjs';

const copies = ['a', 'b', 'c'].map((id) => ({
  id,
  name: `Copy ${id}`,
  text: `Text ${id}`,
  author: 'HUMAN',
  authorName: null as any,
  originalAiText: null as any,
  enabled: true,
  pending: false,
  locked: true,
}));
const assets = ['i1', 'i2'].map((id) => ({
  id,
  label: id.toUpperCase(),
  mediaId: `m-${id}`,
  name: `${id}.png`,
  path: `/${id}.png`,
  thumbnail: null as any,
  kind: 'IMAGE',
  enabled: true,
  pending: false,
}));
const variants = copies.flatMap((c, i) =>
  assets.map((a, j) => ({
    id: `v${i}${j}`,
    code: `v-0${i * 2 + j + 1}`,
    copyId: c.id,
    assetId: a.id,
  }))
);

const deployment = (platform: string, over: any = {}) => ({
  platform,
  account: { id: `a-${platform}`, name: 'Gamelo', status: 'CONNECTED' },
  dailyBudgetCents: 2000,
  nativeType: '',
  texts: [] as any[],
  interests: [] as any[],
  syncStatus: 'SYNCED',
  syncError: null as any,
  syncedAt: null as any,
  ...over,
});

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  name: 'Engine 2.0 launch',
  objective: 'SALES',
  status: 'ACTIVE',
  trackingKey: 'uc_8f3a21',
  landingUrl: 'https://gamelo.dev/engine',
  platforms: ['META', 'GOOGLE_ADS'],
  audience: { ageMin: 18, ageMax: 35, interests: [] },
  dailyBudgetCents: 4000,
  version: 1,
  createdByAi: true,
  createdBy: null,
  editedBy: [],
  copies,
  assets,
  variants,
  hasPendingChanges: false,
  deployments: [
    deployment('META', { nativeType: 'OUTCOME_SALES' }),
    deployment('GOOGLE_ADS', {
      nativeType: 'SEARCH',
      texts: [
        {
          kind: 'HEADLINE',
          text: 'Engine 2.0',
          max: 30,
          sent: true,
          reason: null,
        },
      ],
    }),
  ],
  connectedPlatforms: ['META', 'GOOGLE_ADS'],
  ...over,
});

const numbers = (spendCents: number, impressions: number, clicks: number) => ({
  spendCents,
  impressions,
  clicks,
  cpcCents: clicks ? Math.round(spendCents / clicks) : null,
  purchases: null as number | null,
  revenueCents: null as number | null,
  roas: null as number | null,
  leads: null as number | null,
  cplCents: null as number | null,
});

const sold = (
  base: ReturnType<typeof numbers>,
  purchases: number,
  revenueCents: number,
  roas: number
) => ({ ...base, purchases, revenueCents, roas });

const metrics = (over: any = {}): any => ({
  currency: 'USD',
  range: {
    from: '2026-12-01T03:00:00.000Z',
    to: '2026-12-07T15:00:00.000Z',
  },
  pulledAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
  objective: 'SALES',
  gateway: null,
  platforms: ['META', 'GOOGLE_ADS'],
  totals: numbers(21240, 48210, 253),
  byPlatform: [
    {
      platform: 'META',
      nativeType: 'OUTCOME_SALES',
      ...numbers(12740, 30140, 161),
    },
    {
      platform: 'GOOGLE_ADS',
      nativeType: 'SEARCH',
      ...numbers(8500, 18070, 92),
    },
  ],
  byVariant: [
    {
      platform: 'GOOGLE_ADS',
      code: '',
      copyName: null,
      assetLabel: null,
      ...numbers(8500, 18070, 92),
    },
    {
      platform: 'META',
      code: 'v-01',
      copyName: 'Copy a',
      assetLabel: 'I1',
      ...numbers(3820, 9410, 63),
    },
  ],
  claims: [],
  roasHours: [],
  ...over,
});

// A Sales campaign whose purchases Stripe confirms
const selling = (over: any = {}) =>
  metrics({
    gateway: 'Stripe',
    totals: sold(numbers(21240, 48210, 253), 6, 14870, 0.7),
    byPlatform: [
      {
        platform: 'META',
        nativeType: 'OUTCOME_SALES',
        ...sold(numbers(12740, 30140, 161), 4, 10190, 0.8),
      },
      {
        platform: 'GOOGLE_ADS',
        nativeType: 'SEARCH',
        ...sold(numbers(8500, 18070, 92), 2, 4680, 0.55),
      },
    ],
    byVariant: [
      {
        platform: 'GOOGLE_ADS',
        code: '',
        copyName: null,
        assetLabel: null,
        ...sold(numbers(8500, 18070, 92), 2, 4680, 0.55),
      },
      {
        platform: 'META',
        code: 'v-01',
        copyName: 'Copy a',
        assetLabel: 'I1',
        ...sold(numbers(3820, 9410, 63), 3, 5348, 1.4),
      },
      {
        platform: 'META',
        code: 'v-02',
        copyName: 'Copy a',
        assetLabel: 'I2',
        ...sold(numbers(3690, 8730, 51), 2, 3675, 0.996),
      },
      {
        platform: 'META',
        code: 'v-06',
        copyName: 'Copy c',
        assetLabel: 'I2',
        ...sold(numbers(3320, 7030, 28), 0, 0, 0),
      },
      // orders a variant-tracking platform could not tie to a variant
      {
        platform: 'META',
        code: '',
        copyName: null,
        assetLabel: null,
        ...numbers(1910, 4970, 19),
      },
    ],
    claims: [
      { platform: 'META', claimedPurchases: 7 },
      { platform: 'GOOGLE_ADS', claimedPurchases: 3 },
    ],
    roasHours: [
      { hour: '2026-12-07T13:00:00.000Z', roas: 1.25 },
      { hour: '2026-12-07T14:00:00.000Z', roas: null },
    ],
    ...over,
  });

afterEach(() => {
  cleanup();
  charts.length = 0;
});

describe('TelemetryTab', () => {
  it('telemetry shows spend, impressions and CPC', () => {
    render(
      <TelemetryTab campaign={campaign()} metrics={metrics()} range="7d" />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('Spend')).toBeTruthy();
    expect(tiles.getByText('$212.40')).toBeTruthy();
    expect(tiles.getByText('48,210')).toBeTruthy();
    expect(tiles.getByText('$0.84')).toBeTruthy();

    const meta = within(screen.getByTestId('platform-row-META'));
    expect(meta.getByText('Meta')).toBeTruthy();
    expect(meta.getByText('Sales (OUTCOME_SALES)')).toBeTruthy();
    expect(meta.getByText('$127.40')).toBeTruthy();
    expect(meta.getByText('30,140')).toBeTruthy();
    expect(meta.getByText('$0.79')).toBeTruthy();

    const variant = within(screen.getByTestId('variant-row-META-v-01'));
    expect(variant.getByText('v-01')).toBeTruthy();
    expect(variant.getByText('Copy a · I1')).toBeTruthy();
    expect(variant.getByText('$38.20')).toBeTruthy();
    expect(variant.getByText('$0.61')).toBeTruthy();
  });

  it('a CPC without clicks is a dash', () => {
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={metrics({ totals: numbers(500, 300, 0) })}
        range="7d"
      />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('$5.00')).toBeTruthy();
    expect(tiles.getAllByText('—')).toHaveLength(3);
  });

  it('purchases and ROAS wait for a sales source', () => {
    render(
      <TelemetryTab campaign={campaign()} metrics={metrics()} range="7d" />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('Purchases')).toBeTruthy();
    expect(tiles.getByText('ROAS')).toBeTruthy();
    // Purchases and ROAS only
    expect(tiles.getAllByText('—')).toHaveLength(2);
    expect(
      screen.getByText('Purchases appear once a sales source is connected')
    ).toBeTruthy();
    // the platforms' own purchase claims are never shown
    const meta = within(screen.getByTestId('platform-row-META'));
    expect(meta.getAllByText('—')).toHaveLength(2);
  });

  it('nothing is shown as measured before the first pull', () => {
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={metrics({
          pulledAt: null,
          totals: numbers(0, 0, 0),
          byVariant: [],
        })}
        range="7d"
      />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.queryByText('$0.00')).toBeNull();
    expect(tiles.getAllByText('—')).toHaveLength(5);
    expect(screen.getAllByText('No results yet').length).toBeGreaterThan(0);
  });

  it('the header says when it was last pulled', () => {
    const { unmount } = render(<TelemetryNote metrics={metrics()} />);
    expect(
      screen.getByText(
        'Pulled from Meta and Google Ads every hour. Last pull 12 minutes ago.'
      )
    ).toBeTruthy();
    unmount();
    render(<TelemetryNote metrics={metrics({ pulledAt: null })} />);
    expect(
      screen.getByText(
        'Pulled from Meta and Google Ads every hour. Not pulled yet.'
      )
    ).toBeTruthy();
  });

  it('the Google total row is labelled', () => {
    render(
      <TelemetryTab campaign={campaign()} metrics={metrics()} range="7d" />
    );
    const total = within(screen.getByTestId('variant-row-GOOGLE_ADS-'));
    expect(
      total.getByText('Google Search · written from every copy')
    ).toBeTruthy();
    expect(total.getByText('$85.00')).toBeTruthy();
    expect(total.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('a total of ads the campaign does not know keeps its spend', () => {
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={metrics({
          byVariant: [
            {
              platform: 'META',
              code: '',
              copyName: null,
              assetLabel: null,
              ...numbers(700, 100, 2),
            },
          ],
        })}
        range="7d"
      />
    );
    const total = within(screen.getByTestId('variant-row-META-'));
    expect(total.getByText('Meta · not tied to a variant')).toBeTruthy();
    expect(total.getByText('$7.00')).toBeTruthy();
  });

  it('telemetry shows confirmed purchases and ROAS', () => {
    render(
      <TelemetryTab campaign={campaign()} metrics={selling()} range="7d" />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('Purchases, confirmed by Stripe')).toBeTruthy();
    expect(tiles.getByText('6')).toBeTruthy();
    expect(tiles.getByText('0.7')).toBeTruthy();
    expect(
      screen.queryByText('Purchases appear once a sales source is connected')
    ).toBeNull();

    const meta = within(screen.getByTestId('platform-row-META'));
    expect(meta.getByText('4')).toBeTruthy();
    expect(meta.getByText('0.8')).toBeTruthy();
    expect(meta.getByText('Below 1.0')).toBeTruthy();

    const best = within(screen.getByTestId('variant-row-META-v-01'));
    expect(best.getByText('3')).toBeTruthy();
    expect(best.getByText('1.4')).toBeTruthy();
    expect(best.getByText('Above 1.0')).toBeTruthy();
    // 0.996 is below break-even, so it never reads 1.0
    const close = within(screen.getByTestId('variant-row-META-v-02'));
    expect(close.getByText('0.9')).toBeTruthy();
    expect(close.getByText('Below 1.0')).toBeTruthy();
    // spend without orders is ROAS 0.0, not a dash
    const none = within(screen.getByTestId('variant-row-META-v-06'));
    expect(none.getByText('0')).toBeTruthy();
    expect(none.getByText('0.0')).toBeTruthy();
    // what no variant is credited with stays a dash, never 0
    const unknown = within(screen.getByTestId('variant-row-META-'));
    // the code, Purchases and ROAS
    expect(unknown.getAllByText('—')).toHaveLength(3);
    expect(unknown.queryByText('Below 1.0')).toBeNull();
  });

  it('lead generation shows leads and cost per lead', () => {
    render(
      <TelemetryTab
        campaign={campaign({ objective: 'LEAD_GENERATION' })}
        metrics={metrics({
          objective: 'LEAD_GENERATION',
          totals: { ...numbers(21240, 48210, 253), leads: 12, cplCents: 1770 },
          byPlatform: [
            {
              platform: 'META',
              nativeType: 'OUTCOME_LEADS',
              ...numbers(12740, 30140, 161),
              leads: 8,
              cplCents: 1593,
            },
          ],
        })}
        range="7d"
      />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('Leads')).toBeTruthy();
    expect(tiles.getByText('12')).toBeTruthy();
    expect(tiles.getByText('Cost per lead')).toBeTruthy();
    expect(tiles.getByText('$17.70')).toBeTruthy();
    expect(tiles.queryByText('Purchases')).toBeNull();

    const meta = within(screen.getByTestId('platform-row-META'));
    expect(meta.getByText('8')).toBeTruthy();
    expect(meta.getByText('$15.93')).toBeTruthy();
    expect(screen.queryByText('ROAS')).toBeNull();
    expect(screen.getAllByText('CPL').length).toBeGreaterThan(0);
  });

  it('leads wait for a lead source', () => {
    render(
      <TelemetryTab
        campaign={campaign({ objective: 'LEAD_GENERATION' })}
        metrics={metrics({ objective: 'LEAD_GENERATION' })}
        range="7d"
      />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getAllByText('—')).toHaveLength(2);
    expect(
      screen.getByText('Leads appear once a lead source is connected')
    ).toBeTruthy();
  });

  it('awareness shows spend, impressions and CPC only', () => {
    render(
      <TelemetryTab
        campaign={campaign({ objective: 'AWARENESS' })}
        metrics={metrics({ objective: 'AWARENESS' })}
        range="7d"
      />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('CPC')).toBeTruthy();
    expect(tiles.queryByText('Purchases')).toBeNull();
    expect(screen.queryByText('ROAS')).toBeNull();
    expect(
      screen.queryByText('Purchases appear once a sales source is connected')
    ).toBeNull();
  });

  it('the claims panel names the gateway', () => {
    const { unmount } = render(
      <TelemetryTab campaign={campaign()} metrics={selling()} range="7d" />
    );
    const panel = within(screen.getByTestId('claims-panel'));
    expect(
      panel.getByText('Purchases come from Stripe, not from the ad platforms')
    ).toBeTruthy();
    expect(
      panel.getByText(
        'Each paid order is matched to a variant by its tracking link. Meta and Google Ads claimed 10 purchases between them; 4 were not found in Stripe. ROAS, the 48 hour alert and what the agent learns from use only the 6 confirmed.'
      )
    ).toBeTruthy();
    expect(panel.getByText('Stripe confirmed')).toBeTruthy();
    expect(panel.getByText('Meta claims')).toBeTruthy();
    expect(panel.getByText('7')).toBeTruthy();
    expect(panel.getByText('Google Ads claims')).toBeTruthy();
    expect(panel.getByText('3')).toBeTruthy();
    unmount();

    // #18 drops the panel
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={selling()}
        range="7d"
        mobile
      />
    );
    expect(screen.queryByTestId('claims-panel')).toBeNull();
  });

  it('the claims copy counts one purchase in the singular', () => {
    const sentence = (over: any) => {
      const { unmount } = render(
        <TelemetryTab
          campaign={campaign()}
          metrics={selling(over)}
          range="7d"
        />
      );
      const text = screen.getByTestId('claims-panel').textContent;
      unmount();
      return text;
    };
    const confirmed = (purchases: number) => ({
      totals: sold(numbers(21240, 48210, 253), purchases, 4900, 0.2),
    });

    // one platform claims one purchase, none confirmed
    expect(
      sentence({
        ...confirmed(0),
        claims: [{ platform: 'META', claimedPurchases: 1 }],
      })
    ).toContain('Meta claimed 1 purchase; 1 was not found in Stripe.');
    // two platforms, one purchase between them
    expect(
      sentence({
        ...confirmed(0),
        claims: [
          { platform: 'META', claimedPurchases: 1 },
          { platform: 'GOOGLE_ADS', claimedPurchases: 0 },
        ],
      })
    ).toContain(
      'Meta and Google Ads claimed 1 purchase between them; 1 was not found in Stripe.'
    );
    // many claimed, one not found
    expect(
      sentence({
        ...confirmed(6),
        claims: [{ platform: 'META', claimedPurchases: 7 }],
      })
    ).toContain('Meta claimed 7 purchases; 1 was not found in Stripe.');
  });

  it('the chart can be read as a table', () => {
    render(
      <TelemetryTab campaign={campaign()} metrics={selling()} range="7d" />
    );
    expect(screen.getByText('ROAS, all variants')).toBeTruthy();
    expect(charts).toHaveLength(1);
    expect(charts[0].data.datasets[0].data).toEqual([1.25, null]);
    // the break-even line
    expect(charts[0].data.datasets[1].data).toEqual([1, 1]);
    // the tooltip reads ROAS floored to one decimal, as the tables do
    const label = charts[0].options.plugins.tooltip.callbacks.label;
    const item = (datasetIndex: number, y: number) => ({
      datasetIndex,
      dataset: charts[0].data.datasets[datasetIndex],
      parsed: { y },
    });
    expect(label(item(0, 0.73))).toBe('ROAS: 0.7');
    expect(label(item(0, 0.996))).toBe('ROAS: 0.9');
    expect(label(item(1, 1))).toBe('Break-even 1.0');

    fireEvent.click(screen.getByText('View as table'));
    const table = within(screen.getByTestId('roas-table'));
    const at = (hour: string) => dayjs(hour).format('MMM D, h:mm A');
    expect(table.getByText(at('2026-12-07T13:00:00.000Z'))).toBeTruthy();
    expect(table.getByText('1.2')).toBeTruthy();
    expect(table.getByText(at('2026-12-07T14:00:00.000Z'))).toBeTruthy();
    expect(table.getByText('—')).toBeTruthy();

    fireEvent.click(screen.getByText('View as chart'));
    expect(screen.queryByTestId('roas-table')).toBeNull();
  });

  it('no chart without hours to plot', () => {
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={selling({ roasHours: [] })}
        range="7d"
      />
    );
    expect(screen.queryByText('ROAS, all variants')).toBeNull();
    expect(charts).toHaveLength(0);
  });

  it('mobile colours ROAS against break-even', () => {
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={selling()}
        range="7d"
        mobile
      />
    );
    const best = within(screen.getByTestId('variant-row-META-v-01'));
    expect(best.getByText('1.4').getAttribute('data-below')).toBe('false');
    const close = within(screen.getByTestId('variant-row-META-v-02'));
    expect(close.getByText('0.9').getAttribute('data-below')).toBe('true');
    expect(
      screen.getByText('Green is above the 1.0 break-even, red is below it.')
    ).toBeTruthy();
  });

  it('mobile shows four tiles and the tables with Spend and ROAS', () => {
    render(
      <TelemetryTab
        campaign={campaign()}
        metrics={metrics()}
        range="7d"
        mobile
      />
    );
    const tiles = within(screen.getByTestId('telemetry-tiles'));
    expect(tiles.getByText('Spend, 7 days')).toBeTruthy();
    expect(tiles.queryByText('Impressions')).toBeNull();
    expect(tiles.getByText('CPC')).toBeTruthy();
    const meta = within(screen.getByTestId('platform-row-META'));
    expect(meta.getByText('$127.40')).toBeTruthy();
    expect(meta.queryByText('30,140')).toBeNull();
    expect(screen.getByText('One copy and asset pair per row.')).toBeTruthy();
  });
});

describe('variant matrix results', () => {
  const cell = (code: string) =>
    screen
      .getAllByTestId('variant-cell')
      .find((item) => item.querySelector('code')?.textContent === code)!;

  it('the matrix shows spend per variant', () => {
    render(
      <VariantsMatrix
        campaign={campaign()}
        metrics={metrics({
          byVariant: [
            ...metrics().byVariant,
            {
              platform: 'META',
              code: 'v-01',
              copyName: 'Copy a',
              assetLabel: 'I1',
              ...numbers(180, 90, 3),
            },
          ],
        })}
      />
    );
    // a variant's cell sums its rows
    const first = within(cell('v-01'));
    expect(first.getByText('$40.00')).toBeTruthy();
    expect(first.getByText('$0.61')).toBeTruthy();
    expect(first.getAllByText('—')).toHaveLength(2);
    // a variant with nothing measured has no numbers
    expect(within(cell('v-02')).getByText('No results yet')).toBeTruthy();
  });

  it('before any deployment the cells say No results yet', () => {
    render(<VariantsMatrix campaign={campaign({ deployments: [] })} />);
    expect(screen.getAllByText('No results yet')).toHaveLength(6);
  });

  it('the matrix marks the best and the worst variant', () => {
    const { unmount } = render(
      <VariantsMatrix campaign={campaign()} metrics={selling()} />
    );
    const best = within(cell('v-01'));
    expect(best.getByText('Best, above 1.0')).toBeTruthy();
    expect(best.getByText('1.4')).toBeTruthy();
    expect(best.getByText('3')).toBeTruthy();
    const below = within(cell('v-02'));
    expect(below.getByText('Below 1.0')).toBeTruthy();
    expect(below.getByText('0.9')).toBeTruthy();
    const worst = within(cell('v-06'));
    expect(worst.getByText('Worst')).toBeTruthy();
    expect(worst.getByText('0.0')).toBeTruthy();
    expect(within(cell('v-03')).getByText('No results yet')).toBeTruthy();
    unmount();

    // #28: spend and purchases, ROAS on the right, best and worst marked
    render(<VariantsByCopy campaign={campaign()} metrics={selling()} />);
    expect(within(cell('v-01')).getByText('$38.20 · 3 purchases')).toBeTruthy();
    expect(within(cell('v-01')).getByText('Best, above 1.0')).toBeTruthy();
    expect(within(cell('v-01')).getByText('1.4')).toBeTruthy();
    expect(within(cell('v-06')).getByText('Worst')).toBeTruthy();
    expect(within(cell('v-02')).queryByText('Below 1.0')).toBeNull();
    expect(
      screen.getByText('The number on the right is ROAS, last 7 days.')
    ).toBeTruthy();
  });

  it('ROAS is n/a in the cells outside Sales', () => {
    render(
      <VariantsMatrix
        campaign={campaign({ objective: 'AWARENESS' })}
        metrics={metrics({ objective: 'AWARENESS' })}
      />
    );
    expect(within(cell('v-01')).getByText('n/a')).toBeTruthy();
  });

  it('mobile cells show spend and CPC', () => {
    render(<VariantsByCopy campaign={campaign()} metrics={metrics()} />);
    expect(within(cell('v-01')).getByText('$38.20 · CPC $0.61')).toBeTruthy();
    expect(within(cell('v-02')).getByText('No results yet')).toBeTruthy();
  });
});
