// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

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

import {
  assetLabel,
  formatAdMoney,
  formatAdRoas,
  parseAdMoney,
  variantCount,
} from '@gitroom/frontend/components/ads/ads.format';
import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import { AdStatus } from '@gitroom/frontend/components/ads/ads.status';
import type {
  AdLimitView,
  AdPlatform,
} from '@gitroom/frontend/components/ads/ads.hooks';
import type { AdObjective } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  checkFieldMessage,
  draftChecks,
  FormAside,
} from '@gitroom/frontend/components/ads/form/form.aside';

const limit = (over: Partial<AdLimitView> = {}): AdLimitView => ({
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  limitCents: 60000,
  warnPercent: 80,
  spentCents: 0,
  committedDailyCents: 4000,
  activeDailyCents: 4000,
  runningCount: 1,
  daysLeft: 10,
  resetsOn: '2026-12-01',
  currencyLocked: false,
  reached: null,
  ...over,
});

describe('ads money', () => {
  afterEach(cleanup);

  it('formats cents in the currency of the organization', () => {
    expect(formatAdMoney(2500, 'USD')).toBe('$25.00');
    expect(formatAdMoney(4000, 'USD', { whole: true })).toBe('$40');
    expect(formatAdMoney(2500, 'BRL').replace(/\s/g, ' ')).toBe('R$ 25,00');
  });

  it('parses what people type into cents', () => {
    expect(parseAdMoney('25', 'USD')).toBe(2500);
    expect(parseAdMoney('25.00', 'USD')).toBe(2500);
    expect(parseAdMoney('25,00', 'BRL')).toBe(2500);
    expect(parseAdMoney('R$ 1.234,56', 'BRL')).toBe(123456);
    expect(parseAdMoney('$1,234.56', 'USD')).toBe(123456);
    expect(parseAdMoney('1.500', 'USD')).toBe(150);
    expect(parseAdMoney('1.500', 'BRL')).toBe(150000);
    expect(parseAdMoney('1,500', 'USD')).toBe(150000);
    expect(parseAdMoney('1,5', 'BRL')).toBe(150);
    expect(parseAdMoney('12.345', 'USD')).toBeNull();
    expect(parseAdMoney('1,234.56', 'USD')).toBe(123456);
    expect(parseAdMoney('25,00', 'USD')).toBeNull();
    expect(parseAdMoney('-5', 'USD')).toBeNull();
    expect(parseAdMoney('abc', 'USD')).toBeNull();
    expect(parseAdMoney('', 'USD')).toBeNull();
  });

  it('ROAS is floored to one decimal and flagged below 1.0', () => {
    // 0.996 never reads 1.0 while it is flagged below break-even
    expect(formatAdRoas(0.996)).toEqual({ text: '0.9', below: true });
    expect(formatAdRoas(1.04)).toEqual({ text: '1.0', below: false });
    expect(formatAdRoas(0)).toEqual({ text: '0.0', below: true });
    expect(formatAdRoas(2.36)).toEqual({ text: '2.3', below: false });
  });

  it('counts variants and labels assets', () => {
    expect(variantCount(3, 4)).toBe(12);
    expect(assetLabel('IMAGE', 0)).toBe('IMG1');
    expect(assetLabel('VIDEO', 1)).toBe('VID2');
  });
});

describe('SpendLimit', () => {
  afterEach(cleanup);

  it('shows No monthly limit for a null limit', () => {
    render(
      <SpendLimit limit={limit({ limitCents: null })} addDailyCents={2500} />
    );
    expect(screen.getByText('No monthly limit')).toBeTruthy();
  });

  it('shows what is left and that the budget fits', () => {
    const { container } = render(
      <SpendLimit limit={limit()} addDailyCents={1500} />
    );
    expect(screen.getByText('$600.00')).toBeTruthy();
    expect(screen.getByText(/It fits\./)).toBeTruthy();
    expect(container.querySelector('[data-state="over"]')).toBeNull();
  });

  it('turns red when the add does not fit and states the most that fits', () => {
    // 600 - 40 x 10 committed = 200 over 10 days: at most 20.00 a day
    const { container } = render(
      <SpendLimit limit={limit()} addDailyCents={3000} />
    );
    expect(container.querySelector('[data-state="over"]')).not.toBeNull();
    expect(screen.getByText(/most that fits is \$20\.00 a day/)).toBeTruthy();
  });

  it('does not count the campaign being edited twice', () => {
    const { container } = render(
      <SpendLimit
        limit={limit({ committedDailyCents: 6000 })}
        addDailyCents={6000}
        excludeDailyCents={6000}
      />
    );
    expect(container.querySelector('[data-state="over"]')).toBeNull();
  });
});

describe('MadeBy and AdStatus', () => {
  afterEach(cleanup);

  it('MadeBy renders the AI sparkle for by=ai', () => {
    const { container } = render(<MadeBy by="ai" name="AI agent" />);
    expect(container.querySelector('[data-by="ai"] svg')).not.toBeNull();
    expect(screen.getByText('AI agent')).toBeTruthy();
  });

  it('MadeBy renders the person for by=human', () => {
    const { container } = render(<MadeBy by="human" name="Lena Park" />);
    expect(container.querySelector('[data-by="human"]')).not.toBeNull();
    expect(screen.getByText('Lena Park')).toBeTruthy();
  });

  it('AdStatus labels the approved campaign as not live', () => {
    render(<AdStatus status="APPROVED" hasPendingChanges={false} />);
    expect(screen.getByText('Approved · not live')).toBeTruthy();
  });

  it('AdStatus reads Losing money in red for an active campaign losing money', () => {
    const { unmount } = render(
      <AdStatus status="ACTIVE" hasPendingChanges={false} losingMoney />
    );
    expect(screen.getByText('Losing money').className).toContain(
      'text-[#f97066]'
    );
    expect(screen.queryByText('Active')).toBeNull();
    unmount();
    render(<AdStatus status="PAUSED" hasPendingChanges={false} losingMoney />);
    expect(screen.getByText('Paused')).toBeTruthy();
  });

  it('AdStatus flags changes waiting for approval', () => {
    render(<AdStatus status="PAUSED" hasPendingChanges />);
    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getByText('Changes waiting for approval')).toBeTruthy();
  });
});

describe('AdAssetThumb', () => {
  it('a video without a thumbnail is a video element, not an image', () => {
    const { container } = render(
      <AdAssetThumb
        asset={{ path: '/a.mp4', thumbnail: null, kind: 'VIDEO' }}
      />
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('video')?.getAttribute('preload')).toBe(
      'metadata'
    );
  });

  it('a video with a thumbnail shows the thumbnail', () => {
    const { container } = render(
      <AdAssetThumb
        asset={{ path: '/a.mp4', thumbnail: '/t.png', kind: 'VIDEO' }}
      />
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/t.png');
  });
});

describe('draftChecks', () => {
  const draft = (
    connectedPlatforms: AdPlatform[],
    objective: AdObjective = 'SALES',
    sources = { org: 'ALYA', sales: true, lead: true }
  ) =>
    draftChecks({
      name: 'Holiday Drop',
      objective,
      platforms: ['META', 'GOOGLE_ADS'],
      currency: 'USD',
      dailyBudgetCents: 4000,
      landing: { ok: true, status: 200 },
      copies: [{ text: 'Run faster' }],
      assets: [{}],
      connectedPlatforms,
      sources,
    });

  it('platform_connected is ok for the platforms the organization connected', () => {
    expect(
      draft(['META'])
        .filter(({ key }) => key === 'platform_connected')
        .map(({ ok, params }) => [params?.platform, ok])
    ).toEqual([
      ['META', true],
      ['GOOGLE_ADS', false],
    ]);
  });

  const sourceChecks = (
    objective: AdObjective,
    sources: { org: string; sales: boolean; lead: boolean }
  ) =>
    draft(['META'], objective, sources)
      .filter(({ key }) => key === 'sales_source' || key === 'lead_source')
      .map(({ key, ok, blocking, params }) => [key, ok, blocking, params]);

  it('a Sales campaign needs an active sales source of its organization', () => {
    expect(
      sourceChecks('SALES', { org: 'ALYA', sales: false, lead: true })
    ).toEqual([['sales_source', false, true, { org: 'ALYA' }]]);
    expect(
      sourceChecks('SALES', { org: 'ALYA', sales: true, lead: false })
    ).toEqual([['sales_source', true, true, { org: 'ALYA' }]]);
  });

  it('a Lead generation campaign needs an active lead source', () => {
    expect(
      sourceChecks('LEAD_GENERATION', {
        org: 'ALYA',
        sales: false,
        lead: false,
      })
    ).toEqual([['lead_source', false, true, { org: 'ALYA' }]]);
    expect(
      sourceChecks('LEAD_GENERATION', { org: 'ALYA', sales: false, lead: true })
    ).toEqual([['lead_source', true, true, { org: 'ALYA' }]]);
  });

  it('an Awareness campaign needs neither', () => {
    expect(
      sourceChecks('AWARENESS', { org: 'ALYA', sales: false, lead: false })
    ).toEqual([]);
  });
});

describe('Before it goes out: sources', () => {
  afterEach(cleanup);

  const aside = (checks: any[]) =>
    render(
      <FormAside
        currency="USD"
        dailyBudgetCents={4000}
        variants={1}
        platforms={['META']}
        madeBy="Lena Park"
        copies={[]}
        checks={checks}
        failed={false}
        tracking=""
      />
    );

  it('a missing sales source reads its line with a Connect link', () => {
    const check = {
      key: 'sales_source' as const,
      ok: false,
      blocking: true,
      params: { org: 'ALYA' },
    };
    aside([check]);
    expect(
      screen.getByText(
        'ALYA has no sales source. Connect the gateway your store uses.'
      )
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Connect' }).getAttribute('href')
    ).toBe('/ads/connections');
    expect(checkFieldMessage(t, check, true)).toBe(
      'ALYA has no sales source. Connect the gateway your store uses.'
    );
  });

  it('a missing lead source reads its line with a Connect link', () => {
    const check = {
      key: 'lead_source' as const,
      ok: false,
      blocking: true,
      params: { org: 'ALYA' },
    };
    aside([check]);
    expect(
      screen.getByText('ALYA has no lead source. Connect your form or CRM.')
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Connect' }).getAttribute('href')
    ).toBe('/ads/connections');
    expect(checkFieldMessage(t, check, true)).toBe(
      'ALYA has no lead source. Connect your form or CRM.'
    );
  });

  it('a connected source reads its line without the link', () => {
    aside([
      {
        key: 'sales_source',
        ok: true,
        blocking: true,
        params: { org: 'ALYA' },
      },
    ]);
    expect(screen.getByText('ALYA has a sales source.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Connect' })).toBeNull();
  });
});
