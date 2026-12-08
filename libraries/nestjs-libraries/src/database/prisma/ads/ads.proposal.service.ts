import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { TemporalService } from 'nestjs-temporal-core';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import {
  AdAccountStatus,
  AdAlertKind,
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdPlatform,
  AdProposalStatus,
  Prisma,
} from '@prisma/client';
import {
  AD_SPENDING_STATUSES,
  AdsRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import {
  AdProposalCut,
  AdProposalFailReason,
  AdProposalFailure,
  AdProposalFinding,
  AdProposalResults,
  AdProposalRow,
  AdProposalStep,
  AdProposalStepKey,
  AdsProposalRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.repository';
import {
  AdCampaignView,
  AdsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import {
  ProposalFailedData,
  ProposalOffData,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.alerts.service';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';

// C5-4: what a step answers. stopped: the proposal is no longer WORKING (or
// on hold) in this run, and nothing was written
export type AdProposalStepResult = 'done' | 'stopped';

// C5-10: the open proposal as its screens show it. Mirrored in ads.hooks.ts
export interface AdProposalView {
  id: string;
  campaignId: string;
  version: number;
  fromVersion: number;
  status: AdProposalStatus;
  startedAt: string;
  startedBy: { id: string; name: string } | null;
  updatedAt: string;
  steps: AdProposalStep[];
  failure: AdProposalFailure | null;
  results: AdProposalResults | null;
  findings: AdProposalFinding[];
  copies: {
    id: string;
    name: string;
    text: string;
    author: AdAuthor;
    authorName: string | null;
    originalAiText: string | null;
    change: 'KEPT' | 'REWRITTEN' | 'REPLACED' | 'NEW';
    from: { id: string; name: string; text: string } | null;
  }[];
  assets: {
    id: string;
    label: string;
    mediaId: string;
    name: string;
    path: string;
    thumbnail: string | null;
    kind: AdAssetKind;
    change: 'KEPT' | 'REPLACED' | 'NEW';
    from: {
      id: string;
      label: string;
      name: string;
      path: string;
      thumbnail: string | null;
    } | null;
    cutSeconds: number | null;
  }[];
  removed: { kind: 'COPY' | 'ASSET'; id: string; name: string }[];
  dailyBudgetCents: number;
  agentDailyBudgetCents: number | null;
  fromDailyBudgetCents: number;
  budgetChange: 'KEPT' | 'LOWERED' | 'RAISED';
  cut: {
    fromLabel: string;
    label: string;
    seconds: number;
    state: AdProposalCut['state'];
  } | null;
  editedBy: { id: string; name: string }[];
  variants: {
    code: string;
    copyId: string;
    assetId: string;
    carried: boolean;
  }[];
  turnedOffBy: { id: string; name: string } | null;
  turnedOffAt: string | null;
}

const workflowIdOf = (proposalId: string) => `ad_proposal_${proposalId}`;

// A write lost to another one (the other platform, a person) is read and
// tried again this many times
const WRITE_TRIES = 3;

const stepsOf = (row: AdProposalRow) =>
  row.steps as unknown as AdProposalStep[];

const withStep = (
  steps: AdProposalStep[],
  index: number,
  step: AdProposalStep
) => steps.map((item, at) => (at === index ? step : item));

const newStep = (
  key: AdProposalStepKey,
  platform: AdPlatform | null
): AdProposalStep => ({
  key,
  platform,
  state: 'NEXT',
  at: null,
  tries: 0,
  params: {},
});

// The failure of the first OFF that still refuses, as its step stored it
const offFailure = (steps: AdProposalStep[]): AdProposalFailure | null => {
  const index = steps.findIndex(
    ({ key, state }) => key === 'OFF' && state === 'FAILED'
  );
  if (index === -1) {
    return null;
  }
  const step = steps[index];

  return {
    step: index + 1,
    key: 'OFF',
    platform: step.platform,
    reason: step.params.reason as AdProposalFailReason,
    at: step.at!,
  };
};

// C5-1 to C5-4: a V2 proposal starts from the loss alert, turns V1 off on
// every platform through adProposalWorkflow, and is cancelled, discarded or
// tried again by an admin
@Injectable()
export class AdsProposalService {
  private readonly _logger = new Logger(AdsProposalService.name);

  constructor(
    private _adsService: AdsService,
    private _adsRepository: AdsRepository,
    private _adsProposalRepository: AdsProposalRepository,
    private _adsSyncService: AdsSyncService,
    private _temporalService: TemporalService
  ) {}

  // C5-3: the proposal is created, V1 is turned off like Pause, and the
  // workflow starts. The sync is not asked for: the workflow syncs each
  // platform itself
  async start(userId: string, campaignId: string) {
    // not found unless the user administers its organization
    const view = await this._adsService.get(userId, campaignId);
    const proposal = await this._adsProposalRepository.create({
      organizationId: view.organization.id,
      adCampaignId: campaignId,
      version: view.version + 1,
      runId: randomUUID(),
      steps: this._steps(view),
      dailyBudgetCents: view.dailyBudgetCents,
      agentDailyBudgetCents: view.dailyBudgetCents,
      startedById: userId,
    });
    if (!proposal) {
      throw new ConflictException(
        `A V${view.version + 1} proposal is already open.`
      );
    }

    const off = await this._adsRepository.turnOff(
      campaignId,
      [...AD_SPENDING_STATUSES, AdCampaignStatus.OFF_LIMIT],
      { status: AdCampaignStatus.PAUSED }
    );
    if (!off) {
      await this._adsProposalRepository.transition(
        proposal.id,
        [AdProposalStatus.WORKING],
        { status: AdProposalStatus.DISCARDED }
      );
      throw new ConflictException('The campaign changed, open it again.');
    }

    await this._run(proposal, 1);
  }

  // What the workflow runs, read first. null when the proposal is not
  // WORKING. from is the first step (1-based) not done yet; every OFF that
  // is not DONE runs, wherever the run starts
  async run(proposalId: string) {
    const proposal = await this._adsProposalRepository.byId(proposalId);
    if (proposal?.status !== AdProposalStatus.WORKING) {
      return null;
    }
    const steps = stepsOf(proposal);
    const next = steps.findIndex(
      ({ state }) => state !== 'DONE' && state !== 'SKIPPED'
    );

    return {
      runId: proposal.runId,
      from: next === -1 ? steps.length + 1 : next + 1,
      steps: steps.map(({ key, platform, state }) => ({
        key,
        platform,
        state,
      })),
    };
  }

  // C5-4 OFF: the campaign is PAUSED, so the sync pushes PAUSED. A rate limit
  // or an unknown error is thrown, so Temporal tries again; a refusal is
  // failed and the workflow holds the proposal. Also while on hold: a step
  // that failed stays FAILED until it is off. attempt is Temporal's attempt
  // of this call (1-based): every attempt is a try, counted once
  async turnOff(
    proposalId: string,
    runId: string,
    platform: AdPlatform,
    attempt: number
  ): Promise<'done' | 'failed' | 'stopped'> {
    const from = [AdProposalStatus.WORKING, AdProposalStatus.ON_HOLD];
    const proposal = await this._change(proposalId, runId, from, (row) => {
      const steps = stepsOf(row);
      const index = this._offIndex(steps, platform);
      if (index === -1) {
        return null;
      }
      const step = steps[index];
      // the tries of the rounds before: an attempt after the first one
      // already counted the earlier attempts of its round
      const recorded =
        typeof step.params.attempt === 'number' ? step.params.attempt : 0;
      const before = attempt > 1 ? step.tries - recorded : step.tries;
      const failed = step.state === 'FAILED';

      return {
        steps: withStep(steps, index, {
          ...step,
          state: failed ? 'FAILED' : 'RUNNING',
          at: failed ? step.at : new Date().toISOString(),
          tries: before + attempt,
          params: { ...step.params, attempt },
        }) as unknown as Prisma.InputJsonValue,
      };
    });
    if (!proposal) {
      return 'stopped';
    }

    const result = await this._adsSyncService.syncPlatform(
      proposal.adCampaignId,
      platform
    );
    const deployment = await this._deployment(proposal, platform);
    // an expired account is skipped by the sync, but V1 may still run there
    const expired =
      !!deployment &&
      !deployment.adAccount.deletedAt &&
      deployment.adAccount.status !== AdAccountStatus.CONNECTED;
    if (
      result === 'failed' ||
      result === 'expired' ||
      (result === 'skipped' && expired)
    ) {
      return 'failed';
    }

    const done = await this._change(proposalId, runId, from, (row) => {
      const steps = stepsOf(row);
      const index = this._offIndex(steps, platform);
      if (index === -1) {
        return null;
      }

      const next = withStep(steps, index, {
        ...steps[index],
        state: 'DONE',
        at: new Date().toISOString(),
        params: { nativeType: deployment?.nativeType ?? '' },
      });
      // the failure on screen moves to a platform that still refuses
      const failure = row.failure as unknown as AdProposalFailure | null;
      const moved = failure?.step === index + 1 ? offFailure(next) : null;

      return {
        steps: next as unknown as Prisma.InputJsonValue,
        ...(moved
          ? { failure: moved as unknown as Prisma.InputJsonValue }
          : {}),
      };
    });

    return done ? 'done' : 'stopped';
  }

  // C5-4 ON_HOLD: the OFF of this platform failed. Its tries are the
  // attempts turnOff counted; tries is added only when it counted none. The
  // reason is the one the sync stored on the deployment (reason when it
  // stored none). The first failure of a step is alerted; a try that fails
  // again only counts
  async hold(
    proposalId: string,
    runId: string,
    platform: AdPlatform,
    reason: AdProposalFailReason,
    tries: number
  ): Promise<AdProposalStepResult> {
    const proposal = await this._adsProposalRepository.byId(proposalId);
    if (!proposal) {
      return 'stopped';
    }
    const why = (await this._refusal(proposal, platform)) ?? reason;
    const at = new Date().toISOString();

    const held = await this._change(
      proposalId,
      runId,
      [AdProposalStatus.WORKING, AdProposalStatus.ON_HOLD],
      (row) => {
        const steps = stepsOf(row);
        const index = this._offIndex(steps, platform);
        if (index === -1) {
          return null;
        }
        const stored = row.failure as unknown as AdProposalFailure | null;
        const counted = typeof steps[index].params.attempt === 'number';
        const total = steps[index].tries + (counted ? 0 : tries);
        const failure: AdProposalFailure = {
          step: index + 1,
          key: 'OFF',
          platform,
          reason: why,
          at,
        };

        return {
          status: AdProposalStatus.ON_HOLD,
          steps: withStep(steps, index, {
            ...steps[index],
            state: 'FAILED',
            at,
            tries: total,
            params: { reason: why, tries: total },
          }) as unknown as Prisma.InputJsonValue,
          // the screen shows the first failure while its platform still
          // refuses
          ...(stored && steps[stored.step - 1]?.state === 'FAILED'
            ? {}
            : { failure: failure as unknown as Prisma.InputJsonValue }),
        };
      }
    );
    const index = held ? this._offIndex(stepsOf(held), platform) : -1;
    if (!held || index === -1) {
      return 'stopped';
    }

    // as it was before this write
    if (stepsOf(held)[index].state !== 'FAILED') {
      await this._failedAlert(held, {
        state: 'ON_HOLD',
        step: index + 1,
        key: 'OFF',
        platform,
        reason: why,
        label: null,
        at,
      });
    }

    return 'done';
  }

  // C5-4: every OFF is DONE. A proposal on hold works again, and the admins
  // are told V1 is off (once per proposal)
  async offDone(
    proposalId: string,
    runId: string
  ): Promise<AdProposalStepResult> {
    const offDone = (row: AdProposalRow) =>
      stepsOf(row)
        .filter(({ key }) => key === 'OFF')
        .every(({ state }) => state === 'DONE');
    const proposal = await this._change(
      proposalId,
      runId,
      [AdProposalStatus.WORKING, AdProposalStatus.ON_HOLD],
      (row) =>
        row.status === AdProposalStatus.ON_HOLD && offDone(row)
          ? { status: AdProposalStatus.WORKING, failure: Prisma.DbNull }
          : null
    );
    if (!proposal || !offDone(proposal)) {
      return 'stopped';
    }

    const data: ProposalOffData = {
      proposalId,
      version: proposal.version,
      platforms: stepsOf(proposal).flatMap(({ key, platform }) =>
        key === 'OFF' && platform ? [platform] : []
      ),
    };
    await this._adsRepository.saveAlert({
      organizationId: proposal.organizationId,
      adCampaignId: proposal.adCampaignId,
      kind: AdAlertKind.PROPOSAL_V1_OFF,
      key: `proposal-off:${proposalId}`,
      data: data as unknown as Prisma.InputJsonValue,
    });

    return 'done';
  }

  // C5-4 STOPPED: the step (1-based) failed. Work already done is kept.
  // After 7 days on hold it stops for the reason it was held for
  async stop(
    proposalId: string,
    runId: string,
    step: number,
    reason: AdProposalFailReason
  ): Promise<AdProposalStepResult> {
    const at = new Date().toISOString();
    const failureOf = (row: AdProposalRow): AdProposalFailure | null => {
      const held = row.failure as unknown as AdProposalFailure | null;
      if (row.status === AdProposalStatus.ON_HOLD && held) {
        return { ...held, at };
      }
      const failed = stepsOf(row)[step - 1];

      return failed
        ? { step, key: failed.key, platform: failed.platform, reason, at }
        : null;
    };

    const proposal = await this._change(
      proposalId,
      runId,
      [AdProposalStatus.WORKING, AdProposalStatus.ON_HOLD],
      (row) => {
        const failure = failureOf(row);
        if (!failure) {
          return null;
        }
        const steps = stepsOf(row);
        const index = failure.step - 1;

        return {
          status: AdProposalStatus.STOPPED,
          failure: failure as unknown as Prisma.InputJsonValue,
          steps: withStep(steps, index, {
            ...steps[index],
            state: 'FAILED',
            at,
          }) as unknown as Prisma.InputJsonValue,
        };
      }
    );
    const failure = proposal ? failureOf(proposal) : null;
    if (!proposal || !failure) {
      return 'stopped';
    }

    await this._failedAlert(proposal, {
      state: 'STOPPED',
      step: failure.step,
      key: failure.key,
      platform: failure.platform,
      reason: failure.reason,
      label: null,
      at,
    });

    return 'done';
  }

  // C5-10: the agent stops and what it wrote is discarded; V1 stays PAUSED
  cancel(userId: string, campaignId: string) {
    return this._discard(
      userId,
      campaignId,
      [
        AdProposalStatus.WORKING,
        AdProposalStatus.ON_HOLD,
        AdProposalStatus.STOPPED,
      ],
      'cancelled'
    );
  }

  discard(userId: string, campaignId: string) {
    return this._discard(
      userId,
      campaignId,
      [AdProposalStatus.READY],
      'discarded'
    );
  }

  // C5-10 "Try again": on hold the workflow tries the platforms now; a
  // stopped proposal, or one on hold whose workflow is gone, runs again from
  // the step that failed, as a new run
  async retry(userId: string, campaignId: string) {
    await this._adsService.get(userId, campaignId);
    const proposal = await this._adsProposalRepository.open(campaignId);
    if (
      proposal?.status !== AdProposalStatus.ON_HOLD &&
      proposal?.status !== AdProposalStatus.STOPPED
    ) {
      throw new ConflictException(
        proposal
          ? `The proposal is ${proposal.status}, it cannot be tried again.`
          : 'No proposal is open.'
      );
    }

    if (
      proposal.status === AdProposalStatus.STOPPED ||
      !(await this._signal(proposal.id))
    ) {
      const failure = proposal.failure as unknown as AdProposalFailure;
      const runId = randomUUID();
      // every platform that refused is tried again, wherever it failed
      const steps = stepsOf(proposal).map((step, index) =>
        step.state === 'FAILED' &&
        (step.key === 'OFF' || index >= failure.step - 1)
          ? { ...step, state: 'NEXT' as const }
          : step
      );
      const again = await this._adsProposalRepository.change(
        proposal.id,
        proposal.runId,
        [proposal.status],
        proposal.updatedAt,
        {
          status: AdProposalStatus.WORKING,
          runId,
          failure: Prisma.DbNull,
          steps: steps as unknown as Prisma.InputJsonValue,
        }
      );
      if (!again) {
        throw new ConflictException('The proposal changed, open it again.');
      }
      await this._run({ ...proposal, runId }, failure.step);
    }

    return this.view(userId, campaignId);
  }

  // C5-10: the open proposal, null when there is none. The parts written
  // after the OFF steps are filled in by the later steps
  async view(
    userId: string,
    campaignId: string
  ): Promise<AdProposalView | null> {
    // not found unless the user administers its organization
    const campaign = await this._adsService.get(userId, campaignId);
    const proposal = await this._adsProposalRepository.open(campaignId);
    if (!proposal) {
      return null;
    }

    const userIds = [
      ...new Set([
        ...(proposal.startedById ? [proposal.startedById] : []),
        ...proposal.editedByIds,
      ]),
    ];
    const names = new Map(
      (userIds.length ? await this._adsRepository.userNames(userIds) : []).map(
        ({ id, name }) => [id, name ?? '']
      )
    );
    const person = (id: string | null) =>
      id && names.has(id) ? { id, name: names.get(id)! } : null;
    const startedBy = person(proposal.startedById);

    return {
      id: proposal.id,
      campaignId,
      version: proposal.version,
      fromVersion: proposal.version - 1,
      status: proposal.status,
      startedAt: proposal.createdAt.toISOString(),
      startedBy,
      updatedAt: proposal.updatedAt.toISOString(),
      steps: stepsOf(proposal),
      failure: proposal.failure as unknown as AdProposalFailure | null,
      results: proposal.results as unknown as AdProposalResults | null,
      findings: proposal.findings as unknown as AdProposalFinding[],
      copies: [],
      assets: [],
      removed: [],
      dailyBudgetCents: proposal.dailyBudgetCents,
      agentDailyBudgetCents: proposal.agentDailyBudgetCents,
      fromDailyBudgetCents: campaign.dailyBudgetCents,
      budgetChange:
        proposal.dailyBudgetCents < campaign.dailyBudgetCents
          ? 'LOWERED'
          : proposal.dailyBudgetCents > campaign.dailyBudgetCents
          ? 'RAISED'
          : 'KEPT',
      cut: null,
      editedBy: proposal.editedByIds.flatMap((id) => {
        const editor = person(id);
        return editor ? [editor] : [];
      }),
      variants: [],
      // whoever started it turned V1 off, then
      turnedOffBy: startedBy,
      turnedOffAt: proposal.createdAt.toISOString(),
    };
  }

  // C5-4: one OFF per deployment platform in AdPlatform order, then the
  // agent's steps. PF-3: the limits are Google's, like the google_length
  // check
  private _steps(view: AdCampaignView): AdProposalStep[] {
    const deployed = view.deployments.map(({ platform }) => platform);

    return [
      ...Object.values(AdPlatform)
        .filter((platform) => deployed.includes(platform))
        .map((platform) => newStep('OFF', platform)),
      newStep('READ', null),
      newStep('COPIES', null),
      newStep('CUT', null),
      ...(view.platforms.includes(AdPlatform.GOOGLE_ADS)
        ? [newStep('LIMITS', null)]
        : []),
    ];
  }

  private _offIndex(steps: AdProposalStep[], platform: AdPlatform) {
    return steps.findIndex(
      (step) => step.key === 'OFF' && step.platform === platform
    );
  }

  // The deployment of V1 on a platform, as the sync left it
  private async _deployment(proposal: AdProposalRow, platform: AdPlatform) {
    const campaign = await this._adsRepository.findOne(
      [proposal.organizationId],
      proposal.adCampaignId
    );

    return campaign?.deployments.find((row) => row.platform === platform);
  }

  // Why a platform refused, as the sync stored it; an account that expired
  // is never synced, so it says nothing more
  private async _refusal(
    proposal: AdProposalRow,
    platform: AdPlatform
  ): Promise<AdProposalFailReason | null> {
    const deployment = await this._deployment(proposal, platform);
    if (!deployment) {
      return null;
    }
    if (
      !deployment.adAccount.deletedAt &&
      deployment.adAccount.status !== AdAccountStatus.CONNECTED
    ) {
      return 'ACCOUNT_EXPIRED';
    }

    return deployment.syncError as AdProposalFailReason | null;
  }

  // C5-4 (Review Focus 1): a write of this run, decided on a fresh read. A
  // proposal that left these statuses or this run changes nothing (null). A
  // write that lost to another one is read and tried again. change answers
  // null when there is nothing to write; the row as read is returned then
  // too
  private async _change(
    id: string,
    runId: string,
    from: AdProposalStatus[],
    change: (
      row: AdProposalRow
    ) => Prisma.AdProposalUncheckedUpdateManyInput | null
  ): Promise<AdProposalRow | null> {
    for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
      const row = await this._adsProposalRepository.byId(id);
      if (!row || row.runId !== runId || !from.includes(row.status)) {
        return null;
      }
      const data = change(row);
      if (
        !data ||
        (await this._adsProposalRepository.change(
          id,
          runId,
          from,
          row.updatedAt,
          data
        ))
      ) {
        return row;
      }
    }

    // like a database error: the activity is tried again
    throw new Error(`Ad proposal ${id} kept changing while it was written.`);
  }

  // C5-11 (PF-1): the key carries the step and when it failed, so each
  // failure is told once
  private async _failedAlert(
    proposal: AdProposalRow,
    failure: Omit<ProposalFailedData, 'proposalId' | 'version' | 'notOff'> & {
      at: string;
    }
  ) {
    const { at, ...rest } = failure;
    const data: ProposalFailedData = {
      proposalId: proposal.id,
      version: proposal.version,
      ...rest,
      // C5-11: where V1 may still run, so the message never says it is off
      notOff: stepsOf(proposal).flatMap(({ key, platform, state }) =>
        key === 'OFF' && platform && state !== 'DONE' ? [platform] : []
      ),
    };
    await this._adsRepository.saveAlert({
      organizationId: proposal.organizationId,
      adCampaignId: proposal.adCampaignId,
      kind: AdAlertKind.PROPOSAL_FAILED,
      key: `proposal-failed:${proposal.id}:${failure.step}:${at}`,
      data: data as unknown as Prisma.InputJsonValue,
    });
  }

  private async _discard(
    userId: string,
    campaignId: string,
    from: AdProposalStatus[],
    what: string
  ) {
    await this._adsService.get(userId, campaignId);
    const proposal = await this._adsProposalRepository.open(campaignId);
    if (!proposal || !from.includes(proposal.status)) {
      throw new ConflictException(
        proposal
          ? `The proposal is ${proposal.status}, it cannot be ${what}.`
          : 'No proposal is open.'
      );
    }
    if (!(await this._adsRepository.discardOpenProposal(campaignId, from))) {
      throw new ConflictException('The proposal changed, open it again.');
    }
    await this._end(proposal.id);

    return this._adsService.get(userId, campaignId);
  }

  // A workflow that cannot start stops the proposal (UNAVAILABLE) and asks
  // the sync to turn V1 off instead, so it is off whatever happens to the
  // proposal. from is the 1-based step to start at
  private async _run(
    proposal: Pick<
      AdProposalRow,
      'id' | 'organizationId' | 'adCampaignId' | 'runId'
    >,
    from: number
  ) {
    try {
      const client = this._temporalService.client.getRawClient();
      if (!client) {
        throw new Error('Temporal is not available.');
      }

      await client.workflow.start('adProposalWorkflow', {
        workflowId: workflowIdOf(proposal.id),
        taskQueue: 'main',
        workflowIdConflictPolicy: 'TERMINATE_EXISTING',
        args: [{ proposalId: proposal.id, from }],
        typedSearchAttributes: new TypedSearchAttributes([
          { key: organizationId, value: proposal.organizationId },
        ]),
      });
    } catch (err) {
      this._logger.error(`Ad proposal ${proposal.id} could not start: ${err}`);
      try {
        await this.stop(proposal.id, proposal.runId, from, 'UNAVAILABLE');
      } catch (stopErr) {
        this._logger.error(
          `Ad proposal ${proposal.id} could not store its failure: ${stopErr}`
        );
      }
      await this._adsSyncService.request(proposal.adCampaignId);
    }
  }

  // A workflow on hold is told to try again now. false when none is running
  // (it ended, or was lost): the caller starts a new run
  private async _signal(proposalId: string) {
    try {
      const workflow = await this._temporalService.client.getWorkflowHandle(
        workflowIdOf(proposalId)
      );
      if ((await workflow.describe()).status.name !== 'RUNNING') {
        return false;
      }
      await workflow.signal('adProposalAgain');

      return true;
    } catch (err) {
      if (err instanceof WorkflowNotFoundError) {
        return false;
      }
      this._logger.warn(
        `Ad proposal ${proposalId} could not be tried again: ${err}`
      );
      throw new ConflictException(
        'Postiz could not reach the agent, try again in a minute.'
      );
    }
  }

  // A run that already ended (or never started) is not an error
  private async _end(proposalId: string) {
    try {
      const workflow = await this._temporalService.client.getWorkflowHandle(
        workflowIdOf(proposalId)
      );
      await workflow.terminate();
    } catch (err) {
      if (!(err instanceof WorkflowNotFoundError)) {
        this._logger.warn(
          `Ad proposal ${proposalId} could not be ended: ${err}`
        );
      }
    }
  }
}
