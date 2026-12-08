// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
const metricsHook = vi.hoisted(() =>
  vi.fn((_id: string | null, _range: string) => ({ data: undefined as any }))
);
const actions = vi.hoisted(() => ({
  approve: vi.fn(),
  start: vi.fn(),
  backToDraft: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  end: vi.fn(),
  approveChanges: vi.fn(),
  discardChanges: vi.fn(),
  losingMoney: vi.fn(),
}));
const state = vi.hoisted(() => ({
  mobile: false,
  limits: undefined as any,
  id: 'c1',
  search: '',
  campaign: {
    data: undefined as any,
    error: undefined as any,
    isLoading: false,
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: state.id }),
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: confirm,
}));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => <div>loading</div>,
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdActions: () => actions,
  useAdCampaign: () => state.campaign,
  useAdLimits: () => ({ data: state.limits }),
  useAdMetrics: metricsHook,
}));

import {
  AdsDetail,
  AdsDetailRoute,
} from '@gitroom/frontend/components/ads/detail/ads.detail';

const copy = (id: string, enabled = true) => ({
  id,
  name: `Copy ${id}`,
  text: `Text ${id}`,
  author: 'HUMAN',
  authorName: 'Lena Park',
  originalAiText: null as any,
  enabled,
  pending: false,
  locked: false,
});

const asset = (id: string) => ({
  id,
  label: id.toUpperCase(),
  mediaId: `m-${id}`,
  name: `${id}.png`,
  path: `/${id}.png`,
  thumbnail: null as any,
  kind: 'IMAGE',
  enabled: true,
  pending: false,
});

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  currency: 'USD',
  name: 'Holiday Drop',
  objective: 'SALES',
  status: 'AWAITING_APPROVAL',
  trackingKey: 'holiday-drop',
  landingUrl: 'https://alya.dev/shop',
  platforms: ['META'],
  audience: { ageMin: 18, ageMax: 35, interests: [{ label: 'gaming' }] },
  dailyBudgetCents: 4000,
  version: 1,
  createdByAi: false,
  createdBy: { id: 'u1', name: 'Lena Park' },
  editedBy: [],
  copies: [copy('a'), copy('b'), copy('c')],
  assets: [asset('i1'), asset('i2')],
  variants: [] as any[],
  hasPendingChanges: false,
  deployments: [] as any[],
  connectedPlatforms: ['META'],
  ...over,
});

const approved = () => {
  const base = campaign({ status: 'APPROVED' });
  const variants: any[] = [];
  base.copies.forEach((c: any) =>
    base.assets.forEach((a: any) =>
      variants.push({
        id: `v${variants.length}`,
        code: `v-0${variants.length + 1}`,
        copyId: c.id,
        assetId: a.id,
      })
    )
  );
  return { ...base, variants };
};

beforeEach(() => {
  state.mobile = false;
  state.limits = undefined;
  state.search = '';
  state.campaign = { data: undefined, error: undefined, isLoading: false };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  metricsHook.mockReturnValue({ data: undefined });
});

describe('AdsDetail', () => {
  it('awaiting campaign shows Approve and Back to draft', () => {
    render(<AdsDetail campaign={campaign()} />);
    expect(screen.getByText('Approve')).toBeTruthy();
    expect(screen.getByText('Back to draft')).toBeTruthy();
    expect(screen.queryByText('Pause')).toBeNull();
  });

  it('approve OVER_LIMIT shows the max-fits toast', async () => {
    actions.approve.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'OVER_LIMIT', maxDailyCents: 2500 },
    });
    render(<AdsDetail campaign={campaign()} />);
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'This budget does not fit the spending limit. The most that fits is $25.00 a day.',
        'warning'
      )
    );
  });

  it('approve 409 revalidates', async () => {
    actions.approve.mockResolvedValue({ ok: false, status: 409 });
    render(<AdsDetail campaign={campaign()} />);
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The campaign changed, open it again.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('a network failure shows a toast', async () => {
    actions.approve.mockResolvedValue({ ok: false, status: 0 });
    render(<AdsDetail campaign={campaign()} />);
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not update the campaign.',
        'warning'
      )
    );
  });

  it('approve with failed checks lists them and revalidates', async () => {
    actions.approve.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        campaign: campaign(),
        checks: [
          {
            key: 'landing',
            ok: false,
            blocking: true,
            params: { status: 404 },
          },
        ],
      },
    });
    render(<AdsDetail campaign={campaign()} />);
    fireEvent.click(screen.getByText('Approve'));
    expect(
      await screen.findByText(
        'This page was not found (404). Check the address.'
      )
    ).toBeTruthy();
    expect(mutate).toHaveBeenCalled();
  });

  it('approve with a landing page that answers 500 does not say it was not found', async () => {
    actions.approve.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        campaign: campaign(),
        checks: [
          {
            key: 'landing',
            ok: false,
            blocking: true,
            params: { status: 500 },
          },
        ],
      },
    });
    render(<AdsDetail campaign={campaign()} />);
    fireEvent.click(screen.getByText('Approve'));
    expect(
      await screen.findByText(
        'This page did not answer correctly (500). Check the address.'
      )
    ).toBeTruthy();
  });

  it('approve success toasts and revalidates', async () => {
    actions.approve.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign: campaign({ status: 'APPROVED' }) },
    });
    render(<AdsDetail campaign={campaign()} />);
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Campaign approved', 'success')
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('End asks for confirmation', async () => {
    confirm.mockResolvedValue(false);
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('End'));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0]).toBe(
      'End this campaign? It cannot be started again.'
    );
    expect(actions.end).not.toHaveBeenCalled();
  });

  it('End runs once confirmed', async () => {
    confirm.mockResolvedValue(true);
    actions.end.mockResolvedValue({ ok: true, data: approved() });
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('End'));
    await waitFor(() => expect(actions.end).toHaveBeenCalledWith('c1'));
  });

  it('Edit opens the edit route', () => {
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('Edit'));
    expect(push).toHaveBeenCalledWith('/ads/c1/edit');
  });

  it('a DRAFTING campaign offers Open draft, to the form', () => {
    render(<AdsDetail campaign={campaign({ status: 'DRAFTING' })} />);
    fireEvent.click(screen.getByText('Open draft'));
    expect(push).toHaveBeenCalledWith('/ads/c1/edit');
  });

  it('an ended campaign has no actions', () => {
    render(<AdsDetail campaign={campaign({ status: 'ENDED' })} />);
    // only the tabs
    expect(
      screen.queryAllByRole('button').map((button) => button.textContent)
    ).toEqual(['Variants', 'Platforms']);
  });

  it('Start shows on APPROVED and calls start', async () => {
    actions.start.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign: approved() },
    });
    render(<AdsDetail campaign={approved()} />);
    expect(
      screen.getByText(
        'Nothing runs until an ad account is connected and someone presses Start.'
      )
    ).toBeTruthy();
    fireEvent.click(screen.getByText('Start'));
    await waitFor(() => expect(actions.start).toHaveBeenCalledWith('c1'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Starting the campaign on its platforms',
        'success'
      )
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('Start is not offered before approval', () => {
    render(<AdsDetail campaign={campaign()} />);
    expect(screen.queryByText('Start')).toBeNull();
  });

  it('a NO_ACCOUNT answer links to Connections', async () => {
    actions.start.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'NO_ACCOUNT' },
    });
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('Start'));
    expect(await screen.findByText('Connect an ad account first')).toBeTruthy();
    expect(
      screen.getByText('Open Connections').closest('a')?.getAttribute('href')
    ).toBe('/ads/connections');
    expect(toast).not.toHaveBeenCalled();
  });

  it('Start with failed checks lists them like approve', async () => {
    actions.start.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        campaign: approved(),
        checks: [{ key: 'name', ok: false, blocking: true }],
      },
    });
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('Start'));
    expect(await screen.findByText('Give the campaign a name.')).toBeTruthy();
  });

  it('while a platform starts the header says so and Start is hidden', () => {
    const deployment = (platform: string, syncStatus: string) => ({
      platform,
      account: { id: `a-${platform}`, name: 'Ads', status: 'CONNECTED' },
      dailyBudgetCents: 2000,
      nativeType: '',
      texts: [] as any[],
      interests: [] as any[],
      syncStatus,
      syncError: null as any,
      syncedAt: null as any,
    });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          platforms: ['META', 'GOOGLE_ADS'],
          deployments: [
            deployment('META', 'PENDING'),
            deployment('GOOGLE_ADS', 'PENDING'),
          ],
        }}
      />
    );
    expect(screen.getByText('Starting on Meta, Google Ads…')).toBeTruthy();
    expect(screen.queryByText('Start')).toBeNull();
    expect(screen.getByText('Pause')).toBeTruthy();
  });

  it('a SYNC_UNAVAILABLE answer asks to try again and shows Start again', async () => {
    actions.start.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'SYNC_UNAVAILABLE' },
    });
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('Start'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not start now, try again in a minute.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
    expect(screen.queryByText('Connect an ad account first')).toBeNull();
  });

  it('a paused campaign says what is still turning off and what could not', () => {
    const deployment = (platform: string, over: any = {}) => ({
      platform,
      account: { id: `a-${platform}`, name: 'Ads', status: 'CONNECTED' },
      dailyBudgetCents: 2000,
      nativeType: 'NATIVE',
      texts: [] as any[],
      interests: [] as any[],
      syncStatus: 'PENDING',
      syncError: null as any,
      syncedAt: null as any,
      ...over,
    });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'PAUSED',
          platforms: ['META', 'GOOGLE_ADS'],
          deployments: [
            deployment('META'),
            deployment('GOOGLE_ADS', {
              syncStatus: 'FAILED',
              syncError: 'REJECTED',
            }),
          ],
        }}
      />
    );
    expect(screen.getByText('Turning off on Meta…')).toBeTruthy();
    const failed = screen.getByText(
      'Could not turn off on Google Ads: The platform refused the ads'
    );
    expect(failed.className).toContain('text-[#f97066]');
    expect(screen.queryByText('Start')).toBeNull();
    expect(screen.getByText('Resume')).toBeTruthy();
  });

  it('an OFF_LIMIT campaign offers Pause, Edit and End, not Resume', async () => {
    state.limits = [
      {
        organization: { id: 'o1', name: 'ALYA' },
        currency: 'USD',
        limitCents: 60000,
        spentCents: 60000,
        resetsOn: '2027-01-01',
        reached: {
          at: '2026-12-07T14:10:00.000Z',
          limitCents: 60000,
          offCount: 1,
        },
      },
    ];
    actions.pause.mockResolvedValue({
      ok: true,
      data: { ...approved(), status: 'PAUSED' },
    });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'OFF_LIMIT',
          deployments: [
            {
              platform: 'META',
              account: { id: 'a1', name: 'Ads', status: 'CONNECTED' },
              dailyBudgetCents: 4000,
              nativeType: 'NATIVE',
              texts: [],
              interests: [],
              syncStatus: 'PENDING',
              syncError: null,
              syncedAt: null,
            },
          ],
        }}
      />
    );
    expect(screen.queryByText('Resume')).toBeNull();
    // C2-7: a running edit is allowed, as on a PAUSED campaign
    expect(
      screen
        .getAllByRole('button')
        .map(({ textContent }) => textContent)
        .filter((label) => ['Edit', 'Pause', 'End'].includes(label || ''))
    ).toEqual(['Pause', 'Edit', 'End']);
    // the 1st brings it back only if its budget fits the limit
    expect(
      screen.getByText(
        'Turned off by the spending limit. It comes back on Jan 1 if its daily budget fits the monthly limit, or sooner if you raise the limit.'
      )
    ).toBeTruthy();
    // the sync turns the platforms off as after a Pause
    expect(screen.getByText('Turning off on Meta…')).toBeTruthy();
    fireEvent.click(screen.getByText('Pause'));
    await waitFor(() => expect(actions.pause).toHaveBeenCalledWith('c1'));
    fireEvent.click(screen.getByText('Edit'));
    expect(push).toHaveBeenCalledWith('/ads/c1/edit');
  });

  it('an OFF_LIMIT campaign offers Edit in the mobile footer too', () => {
    state.mobile = true;
    render(<AdsDetail campaign={{ ...approved(), status: 'OFF_LIMIT' }} />);
    expect(screen.getByTestId('ads-detail-footer').textContent).toBe(
      'PauseEditEnd'
    );
  });

  it('an ACTIVE campaign offers Pause, Edit and End', () => {
    render(<AdsDetail campaign={{ ...approved(), status: 'ACTIVE' }} />);
    expect(screen.getByText('Pause')).toBeTruthy();
    expect(screen.getByText('Edit')).toBeTruthy();
    expect(screen.getByText('End')).toBeTruthy();
    expect(screen.queryByText('Start')).toBeNull();
    expect(
      screen.queryByText(
        'Nothing runs until an ad account is connected and someone presses Start.'
      )
    ).toBeNull();
  });

  it('active with pending changes offers Approve changes', () => {
    render(
      <AdsDetail
        campaign={{ ...approved(), status: 'ACTIVE', hasPendingChanges: true }}
      />
    );
    expect(screen.getByText('Approve changes')).toBeTruthy();
  });

  it('the loss banner offers keep running and turn off only', async () => {
    const losing = {
      ...approved(),
      status: 'ACTIVE',
      platforms: ['META', 'GOOGLE_ADS'],
      losingMoney: {
        at: '2026-12-07T15:00:00.000Z',
        roas: 0.7,
        spentCents: 21240,
        revenueCents: 14870,
      },
    };
    actions.losingMoney.mockResolvedValue({ ok: true, data: { ok: true } });
    render(<AdsDetail campaign={losing} />);
    const banner = screen.getByTestId('losing-money-banner');
    expect(banner.textContent).toContain('This campaign is losing money');
    expect(banner.textContent).toContain(
      'ROAS has been below 1.0 for the last 48 hours: $212.40 spent, $148.70 back. Turn it off on Meta and Google Ads?'
    );
    // C5: the primary choice proposes the version 2
    expect(
      Array.from(banner.querySelectorAll('button')).map(
        ({ textContent }) => textContent
      )
    ).toEqual(['Keep running', 'Turn off only', 'Turn off and propose V2']);
    // the header status says it too
    expect(screen.getByText('Losing money')).toBeTruthy();

    fireEvent.click(screen.getByText('Keep running'));
    await waitFor(() =>
      expect(actions.losingMoney).toHaveBeenCalledWith('c1', 'KEEP')
    );
    await waitFor(() => expect(mutate).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        (screen.getByText('Turn off only') as HTMLButtonElement).disabled
      ).toBe(false)
    );

    fireEvent.click(screen.getByText('Turn off only'));
    await waitFor(() =>
      expect(actions.losingMoney).toHaveBeenLastCalledWith('c1', 'TURN_OFF')
    );
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith('Campaign paused', 'success')
    );
  });

  it('the loss banner proposes V2 and opens the proposal', async () => {
    actions.losingMoney.mockResolvedValue({ ok: true, data: { ok: true } });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'ACTIVE',
          losingMoney: {
            at: '2026-12-07T15:00:00.000Z',
            roas: 0.7,
            spentCents: 21240,
            revenueCents: 14870,
          },
        }}
      />
    );
    fireEvent.click(screen.getByText('Turn off and propose V2'));
    await waitFor(() =>
      expect(actions.losingMoney).toHaveBeenCalledWith('c1', 'V2')
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1/proposal'));
    expect(toast).toHaveBeenCalledWith(
      'Turning V1 off and writing V2',
      'success'
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('the campaign page links to the open proposal', () => {
    const { rerender } = render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'PAUSED',
          proposal: { id: 'p1', status: 'WORKING', version: 2 },
        }}
      />
    );
    expect(screen.getByText('V2 proposal: the agent is working')).toBeTruthy();
    expect(
      screen.getByText('Open proposal').closest('a')?.getAttribute('href')
    ).toBe('/ads/c1/proposal');

    for (const [status, label] of [
      ['ON_HOLD', 'V2 proposal: on hold'],
      ['STOPPED', 'V2 proposal: stopped'],
      ['READY', 'V2 proposal: ready to review'],
    ]) {
      rerender(
        <AdsDetail
          campaign={{
            ...approved(),
            status: 'PAUSED',
            proposal: { id: 'p1', status, version: 2 },
          }}
        />
      );
      expect(screen.getByText(label)).toBeTruthy();
    }

    rerender(<AdsDetail campaign={{ ...approved(), status: 'PAUSED' }} />);
    expect(screen.queryByText('Open proposal')).toBeNull();
  });

  it('resume warns that the proposal is discarded', async () => {
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    actions.resume.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign: approved() },
    });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'PAUSED',
          proposal: { id: 'p1', status: 'STOPPED', version: 2 },
        }}
      />
    );
    fireEvent.click(screen.getByText('Resume'));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        'It was losing money, and the V2 proposal is discarded.',
        'Yes, turn it on',
        'Turn V1 back on?',
        'No, keep it off'
      )
    );
    expect(actions.resume).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Resume'));
    await waitFor(() => expect(actions.resume).toHaveBeenCalledWith('c1'));
  });

  it('resume without a proposal does not ask', async () => {
    actions.resume.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign: approved() },
    });
    render(<AdsDetail campaign={{ ...approved(), status: 'PAUSED' }} />);
    fireEvent.click(screen.getByText('Resume'));
    await waitFor(() => expect(actions.resume).toHaveBeenCalledWith('c1'));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a loss choice that fails shows a toast', async () => {
    actions.losingMoney.mockResolvedValue({ ok: false, status: 0 });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'ACTIVE',
          losingMoney: {
            at: '2026-12-07T15:00:00.000Z',
            roas: 0.7,
            spentCents: 21240,
            revenueCents: 14870,
          },
        }}
      />
    );
    fireEvent.click(screen.getByText('Turn off only'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not update the campaign.',
        'warning'
      )
    );
    expect(mutate).not.toHaveBeenCalled();
  });

  it('a loss already answered asks to open the campaign again', async () => {
    actions.losingMoney.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'NO_ALERT' },
    });
    state.mobile = true;
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'ACTIVE',
          losingMoney: {
            at: '2026-12-07T15:00:00.000Z',
            roas: 0.7,
            spentCents: 21240,
            revenueCents: 14870,
          },
        }}
      />
    );
    fireEvent.click(screen.getByText('Keep running'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The campaign changed, open it again.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('no loss banner without a loss alert', () => {
    render(<AdsDetail campaign={{ ...approved(), status: 'ACTIVE' }} />);
    expect(screen.queryByTestId('losing-money-banner')).toBeNull();
    expect(screen.queryByText('Losing money')).toBeNull();
  });

  it('the Platforms tab replaces the variants', () => {
    render(<AdsDetail campaign={approved()} />);
    expect(screen.getAllByTestId('variant-cell').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Platforms'));
    expect(screen.queryAllByTestId('variant-cell')).toHaveLength(0);
    expect(screen.getByTestId('platforms-tab')).toBeTruthy();
  });

  it('the Telemetry tab shows once the campaign has deployments', () => {
    const { unmount } = render(<AdsDetail campaign={approved()} />);
    expect(screen.queryByText('Telemetry')).toBeNull();
    // a campaign that never ran is not asked for results
    expect(metricsHook).toHaveBeenLastCalledWith(null, '7d');
    unmount();

    const metrics = {
      currency: 'USD',
      range: { from: '', to: '' },
      pulledAt: null as any,
      objective: 'SALES',
      gateway: null as any,
      platforms: ['META'],
      totals: {
        spendCents: 0,
        impressions: 0,
        clicks: 0,
        cpcCents: null as any,
        purchases: null as any,
        revenueCents: null as any,
        roas: null as any,
        leads: null as any,
        cplCents: null as any,
      },
      byPlatform: [] as any[],
      byVariant: [] as any[],
      claims: [] as any[],
      roasHours: [] as any[],
    };
    metricsHook.mockReturnValue({ data: metrics });
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'ACTIVE',
          deployments: [
            {
              platform: 'META',
              account: { id: 'a1', name: 'Gamelo', status: 'CONNECTED' },
              dailyBudgetCents: 4000,
              nativeType: 'OUTCOME_SALES',
              texts: [],
              interests: [],
              syncStatus: 'SYNCED',
              syncError: null,
              syncedAt: null,
            },
          ],
        }}
      />
    );
    expect(metricsHook).toHaveBeenLastCalledWith('c1', '7d');
    fireEvent.click(screen.getByText('Telemetry'));
    expect(screen.getByTestId('telemetry-tab')).toBeTruthy();
    expect(
      screen.getByText('Pulled from Meta every hour. Not pulled yet.')
    ).toBeTruthy();

    // changing the range refetches
    fireEvent.change(screen.getByLabelText('Range'), {
      target: { value: '30d' },
    });
    expect(metricsHook).toHaveBeenLastCalledWith('c1', '30d');

    // the matrix always reads the last 7 days
    fireEvent.click(screen.getByText('Variants'));
    expect(metricsHook).toHaveBeenLastCalledWith('c1', '7d');
    expect(screen.getAllByTestId('variant-cell')).toHaveLength(6);
  });

  it('?tab=telemetry opens the Telemetry tab', () => {
    state.search = 'tab=telemetry';
    render(
      <AdsDetail
        campaign={{
          ...approved(),
          status: 'PAUSED',
          deployments: [
            {
              platform: 'META',
              account: { id: 'a1', name: 'Gamelo', status: 'CONNECTED' },
              dailyBudgetCents: 4000,
              nativeType: 'OUTCOME_SALES',
              texts: [],
              interests: [],
              syncStatus: 'SYNCED',
              syncError: null,
              syncedAt: null,
            },
          ],
        }}
      />
    );
    expect(screen.getByText('Telemetry').getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.queryAllByTestId('variant-cell')).toHaveLength(0);
  });

  it('the Platforms tab is on mobile too', () => {
    state.mobile = true;
    render(<AdsDetail campaign={approved()} />);
    fireEvent.click(screen.getByText('Platforms'));
    expect(screen.getByTestId('platforms-tab')).toBeTruthy();
  });

  it('pending changes add Approve changes and Discard changes', () => {
    render(<AdsDetail campaign={{ ...approved(), hasPendingChanges: true }} />);
    expect(screen.getByText('Approve changes')).toBeTruthy();
    expect(screen.getByText('Discard changes')).toBeTruthy();
  });

  it('pending changes are only offered on an approved or paused campaign', () => {
    render(
      <AdsDetail
        campaign={campaign({
          status: 'AWAITING_APPROVAL',
          hasPendingChanges: true,
        })}
      />
    );
    expect(screen.queryByText('Approve changes')).toBeNull();
    expect(screen.queryByText('Discard changes')).toBeNull();
  });

  it('paused with pending changes offers Approve changes', () => {
    render(
      <AdsDetail
        campaign={{ ...approved(), status: 'PAUSED', hasPendingChanges: true }}
      />
    );
    expect(screen.getByText('Approve changes')).toBeTruthy();
  });

  it('a result with checks but nothing blocking still shows a toast', async () => {
    actions.approveChanges.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        campaign: approved(),
        checks: [
          { key: 'platform_connected', ok: false, blocking: false },
          { key: 'name', ok: true, blocking: true },
        ],
      },
    });
    render(<AdsDetail campaign={{ ...approved(), hasPendingChanges: true }} />);
    fireEvent.click(screen.getByText('Approve changes'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not update the campaign.',
        'warning'
      )
    );
  });

  it('pending copies and assets are marked in the matrix and on mobile', () => {
    const base = approved();
    const pending = {
      ...base,
      copies: [{ ...copy('a'), pending: true }, copy('b')],
      assets: [asset('i1'), { ...asset('i2'), pending: true }],
    };
    const { unmount } = render(<AdsDetail campaign={pending} />);
    expect(screen.getAllByText('Waiting for approval')).toHaveLength(2);
    unmount();
    state.mobile = true;
    render(<AdsDetail campaign={pending} />);
    expect(screen.getAllByText('Waiting for approval').length).toBeGreaterThan(
      0
    );
  });

  it('matrix renders 6 cells with v-01..v-06 for an approved 3 × 2', () => {
    render(<AdsDetail campaign={approved()} />);
    const cells = screen.getAllByTestId('variant-cell');
    expect(cells).toHaveLength(6);
    expect(cells.map((c) => c.querySelector('code')?.textContent)).toEqual([
      'v-01',
      'v-02',
      'v-03',
      'v-04',
      'v-05',
      'v-06',
    ]);
    expect(screen.getAllByText('No results yet')).toHaveLength(6);
  });

  it('cells show a dash before approval', () => {
    render(<AdsDetail campaign={campaign()} />);
    const cells = screen.getAllByTestId('variant-cell');
    expect(cells[0].querySelector('code')?.textContent).toBe('—');
  });

  it('a disabled copy dims its row', () => {
    const base = approved();
    render(
      <AdsDetail
        campaign={{ ...base, copies: [copy('a'), copy('b', false), copy('c')] }}
      />
    );
    expect(screen.getByTestId('copy-row-b').getAttribute('data-off')).toBe(
      'true'
    );
    expect(screen.getByTestId('copy-row-a').getAttribute('data-off')).toBe(
      'false'
    );
    expect(screen.getAllByText('Paused')).toHaveLength(2);
  });

  it('mobile groups the variants by copy with the footer actions', () => {
    state.mobile = true;
    render(<AdsDetail campaign={campaign()} />);
    expect(screen.getByTestId('variants-by-copy')).toBeTruthy();
    expect(screen.getByTestId('ads-detail-footer').textContent).toContain(
      'Approve'
    );
  });
});

describe('AdsDetailRoute', () => {
  it('shows not found with a link back when the campaign fails to load', () => {
    state.campaign = {
      data: undefined,
      error: new Error('404'),
      isLoading: false,
    };
    render(<AdsDetailRoute />);
    expect(screen.getByText('This campaign was not found.')).toBeTruthy();
    expect(screen.getByText('‹ Campaigns').getAttribute('href')).toBe('/ads');
  });

  it('shows the loading state while it loads', () => {
    state.campaign = { data: undefined, error: undefined, isLoading: true };
    render(<AdsDetailRoute />);
    expect(screen.getByText('loading')).toBeTruthy();
  });
});
