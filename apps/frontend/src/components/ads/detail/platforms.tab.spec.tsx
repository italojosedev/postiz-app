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

import { PlatformsTab } from '@gitroom/frontend/components/ads/detail/platforms.tab';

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
  syncStatus: 'PENDING',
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
  audience: {
    ageMin: 18,
    ageMax: 35,
    interests: [{ label: 'technology' }, { label: 'gaming' }],
  },
  dailyBudgetCents: 4000,
  version: 1,
  createdByAi: true,
  createdBy: null,
  editedBy: [],
  copies,
  assets,
  variants,
  hasPendingChanges: false,
  deployments: [],
  connectedPlatforms: ['META', 'GOOGLE_ADS'],
  ...over,
});

const card = (name: string) => screen.getByTestId(`platform-card-${name}`);

afterEach(cleanup);

describe('PlatformsTab', () => {
  it('the platforms tab shows budget share, objective and variants', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          deployments: [
            deployment('META', {
              dailyBudgetCents: 2400,
              nativeType: 'OUTCOME_SALES',
              syncStatus: 'SYNCED',
              interests: [
                { label: 'technology', ids: ['6003'] },
                { label: 'gaming', ids: ['6004'] },
              ],
            }),
          ],
        })}
      />
    );
    const meta = within(card('META'));
    expect(meta.getByText('Meta')).toBeTruthy();
    expect(meta.getByText('$24 of the $40 daily budget')).toBeTruthy();
    expect(meta.getByText('In sync')).toBeTruthy();
    expect(meta.getByText('Engine 2.0 launch')).toBeTruthy();
    expect(meta.getByText('Sales → Sales (OUTCOME_SALES)')).toBeTruthy();
    expect(meta.getByText('$24.00 per day')).toBeTruthy();
    expect(meta.getByText('18 to 35')).toBeTruthy();
    expect(
      meta.getByText('technology, gaming → 2 Meta interests')
    ).toBeTruthy();
    expect(meta.getByText('6 ads, one per variant')).toBeTruthy();
    expect(
      meta.getAllByTestId('variant-chip').map((chip) => chip.textContent)
    ).toEqual(['v-01', 'v-02', 'v-03', 'v-04', 'v-05', 'v-06']);
  });

  it('an interest the platform did not find is listed as left out', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          deployments: [
            deployment('META', {
              nativeType: 'OUTCOME_TRAFFIC',
              syncStatus: 'SYNCED',
              interests: [
                { label: 'technology', ids: ['6003'] },
                { label: 'gaming', ids: [] },
              ],
            }),
          ],
        })}
      />
    );
    const meta = within(card('META'));
    expect(meta.getByText('Sales → Traffic (OUTCOME_TRAFFIC)')).toBeTruthy();
    expect(meta.getByText('technology → 1 Meta interests')).toBeTruthy();
    expect(meta.getByText('Not found on Meta: gaming')).toBeTruthy();
  });

  it('a left-out text shows the red row and the count badge', () => {
    const long = 'Build games faster with Engine 2.0';
    render(
      <PlatformsTab
        campaign={campaign({
          deployments: [
            deployment('GOOGLE_ADS', {
              dailyBudgetCents: 1600,
              nativeType: 'SEARCH',
              syncStatus: 'SYNCED',
              texts: [
                {
                  kind: 'HEADLINE',
                  text: 'Engine 2.0 is here',
                  max: 30,
                  sent: true,
                  reason: null,
                },
                {
                  kind: 'HEADLINE',
                  text: long,
                  max: 30,
                  sent: false,
                  reason: 'TOO_LONG',
                },
                {
                  kind: 'DESCRIPTION',
                  text: 'Hot reload on every platform.',
                  max: 90,
                  sent: true,
                  reason: null,
                },
                {
                  kind: 'KEYWORD',
                  text: 'free engine',
                  max: 80,
                  sent: false,
                  reason: 'NOT_ALLOWED',
                },
              ],
            }),
          ],
        })}
      />
    );
    const google = within(card('GOOGLE_ADS'));
    expect(google.getByText('$16 of the $40 daily budget')).toBeTruthy();
    expect(google.getByText('2 left out')).toBeTruthy();
    expect(google.queryByText('In sync')).toBeNull();
    expect(google.getByText('Sales → Search')).toBeTruthy();
    expect(google.getByText('Headlines, 30 characters at most')).toBeTruthy();
    expect(
      google.getByText('Descriptions, 90 characters at most')
    ).toBeTruthy();
    expect(google.getByText('Keywords, 80 characters at most')).toBeTruthy();
    expect(google.getByText('18/30')).toBeTruthy();

    const row = google.getByText(long).closest('[data-left-out]');
    expect(row?.getAttribute('data-left-out')).toBe('true');
    expect(within(row as HTMLElement).getByText('34/30')).toBeTruthy();
    expect(
      within(row as HTMLElement).getByText(
        '4 characters too long. Not sent to Google Ads.'
      )
    ).toBeTruthy();
    expect(
      google.getByText('Not allowed by the platform. Not sent.')
    ).toBeTruthy();
    // a platform that writes its own texts runs no images
    expect(
      google.getByText(
        'Google Ads runs text only. Images and videos are not sent.'
      )
    ).toBeTruthy();
    expect(google.queryByText('6 ads, one per variant')).toBeNull();
  });

  it('a failed platform shows its reason and an expired one a Reconnect link', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          deployments: [
            deployment('META', {
              syncStatus: 'FAILED',
              syncError: 'NOT_ENOUGH_TEXT',
            }),
            deployment('GOOGLE_ADS', {
              syncStatus: 'SYNCED',
              nativeType: 'SEARCH',
              account: { id: 'a2', name: 'Gamelo', status: 'EXPIRED' },
            }),
          ],
        })}
      />
    );
    expect(
      within(card('META')).getByText(
        "Failed: Not enough texts fit the platform's limits"
      )
    ).toBeTruthy();
    const google = within(card('GOOGLE_ADS'));
    expect(google.getByText('Access expired')).toBeTruthy();
    expect(google.queryByText('In sync')).toBeNull();
    expect(
      google.getByText('Reconnect').closest('a')?.getAttribute('href')
    ).toBe('/ads/connections');
  });

  it('every failure reason reads as a sentence, an unknown one as an error', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          deployments: [
            deployment('META', { syncStatus: 'FAILED', syncError: 'REJECTED' }),
            deployment('GOOGLE_ADS', {
              syncStatus: 'FAILED',
              syncError: 'SOMETHING_NEW',
            }),
          ],
        })}
      />
    );
    expect(
      within(card('META')).getByText('Failed: The platform refused the ads')
    ).toBeTruthy();
    expect(
      within(card('GOOGLE_ADS')).getByText(
        'Failed: Something went wrong on the platform'
      )
    ).toBeTruthy();
  });

  it('a pending platform shows Starting…', () => {
    render(
      <PlatformsTab
        campaign={campaign({ deployments: [deployment('META')] })}
      />
    );
    const meta = within(card('META'));
    expect(meta.getByText('Starting…')).toBeTruthy();
    expect(meta.getByText('Shown once Meta answers.')).toBeTruthy();
  });

  it('a selected platform without an account shows the dashed card', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          deployments: [deployment('META')],
          connectedPlatforms: ['META'],
        })}
      />
    );
    const google = card('GOOGLE_ADS');
    expect(google.getAttribute('data-dashed')).toBe('true');
    expect(
      within(google).getByText('Google Ads is not connected for Gamelo')
    ).toBeTruthy();
    expect(
      within(google).getByText('Connect').closest('a')?.getAttribute('href')
    ).toBe('/ads/connections');
  });

  it('a connected platform the campaign has not started on says so', () => {
    render(<PlatformsTab campaign={campaign({ status: 'APPROVED' })} />);
    expect(
      within(card('META')).getByText('Runs here once someone presses Start.')
    ).toBeTruthy();
  });

  it('a connected platform a running campaign was not started on says why', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          status: 'ACTIVE',
          platforms: ['META', 'GOOGLE_ADS'],
          deployments: [deployment('GOOGLE_ADS', { syncStatus: 'SYNCED' })],
        })}
      />
    );
    expect(
      within(card('META')).getByText(
        'Not part of this campaign. It was started before this account was connected.'
      )
    ).toBeTruthy();
    expect(
      within(card('META')).queryByText('Runs here once someone presses Start.')
    ).toBeNull();
  });

  it('after a pause a platform says it is turning off, or that it could not', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          status: 'PAUSED',
          deployments: [
            deployment('META', { nativeType: 'OUTCOME_SALES' }),
            deployment('GOOGLE_ADS', {
              syncStatus: 'FAILED',
              syncError: 'RATE_LIMITED',
              nativeType: 'SEARCH',
            }),
          ],
        })}
      />
    );
    const meta = within(card('META'));
    expect(meta.getByText('Turning off…')).toBeTruthy();
    expect(meta.queryByText('Starting…')).toBeNull();
    expect(meta.queryByText('In sync')).toBeNull();
    const google = within(card('GOOGLE_ADS'));
    const failed = google.getByText(
      'Could not turn off: The platform asked to wait, it will try again'
    );
    expect(failed.className).toContain('text-[#f97066]');
  });

  it('an ended campaign turns off like a paused one', () => {
    render(
      <PlatformsTab
        campaign={campaign({
          status: 'ENDED',
          deployments: [deployment('META', { nativeType: 'OUTCOME_SALES' })],
        })}
      />
    );
    expect(within(card('META')).getByText('Turning off…')).toBeTruthy();
  });

  it('tracking links use the first variant code', () => {
    render(<PlatformsTab campaign={campaign()} />);
    expect(
      screen.getAllByTestId('tracking-link').map((link) => link.textContent)
    ).toEqual([
      'https://gamelo.dev/engine?utm_source=meta&utm_campaign=uc_8f3a21&utm_content=v-01',
      'https://gamelo.dev/engine?utm_source=google&utm_campaign=uc_8f3a21&utm_content=v-01',
    ]);
    expect(
      screen.getByText(
        'Shown for variant v-01. The last part changes for each of the 6 variants.'
      )
    ).toBeTruthy();
    expect(screen.getByText('Landing page')).toBeTruthy();
  });

  it('without variants there are no tracking links yet', () => {
    render(<PlatformsTab campaign={campaign({ variants: [] })} />);
    expect(screen.queryAllByTestId('tracking-link')).toHaveLength(0);
  });
});
