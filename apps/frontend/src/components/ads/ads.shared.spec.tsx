// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

import {
  assetLabel,
  formatAdMoney,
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
import { draftChecks } from '@gitroom/frontend/components/ads/form/form.aside';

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
  const draft = (connectedPlatforms: AdPlatform[]) =>
    draftChecks({
      name: 'Holiday Drop',
      objective: 'SALES',
      platforms: ['META', 'GOOGLE_ADS'],
      currency: 'USD',
      dailyBudgetCents: 4000,
      landing: { ok: true, status: 200 },
      copies: [{ text: 'Run faster' }],
      assets: [{}],
      connectedPlatforms,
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
});
