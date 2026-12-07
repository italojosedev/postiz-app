// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';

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

import {
  TelemetryNote,
  TelemetryTab,
} from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import {
  VariantsByCopy,
  VariantsMatrix,
} from '@gitroom/frontend/components/ads/detail/variants.matrix';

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
});

const metrics = (over: any = {}): any => ({
  currency: 'USD',
  range: {
    from: '2026-12-01T03:00:00.000Z',
    to: '2026-12-07T15:00:00.000Z',
  },
  pulledAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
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
  ...over,
});

afterEach(cleanup);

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

  it('mobile cells show spend and CPC', () => {
    render(<VariantsByCopy campaign={campaign()} metrics={metrics()} />);
    expect(within(cell('v-01')).getByText('$38.20 · CPC $0.61')).toBeTruthy();
    expect(within(cell('v-02')).getByText('No results yet')).toBeTruthy();
  });
});
