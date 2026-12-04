import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CampaignPassReason, CampaignStatus } from '@prisma/client';
import {
  CampaignChange,
  CampaignChannel,
  CampaignRow,
  CampaignsRepository,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.repository';
import {
  CampaignVersionDto,
  CreateCampaignDto,
  PassCampaignDto,
  ReworkCampaignDto,
} from '@gitroom/nestjs-libraries/dtos/campaigns/campaign.dto';

export interface CampaignFailure {
  at: string;
  channels: {
    integrationId: string;
    problem: 'DISCONNECTED' | 'INVALID_POST' | 'HELD_BACK';
  }[];
}

export interface CampaignView {
  id: string;
  organization: { id: string; name: string };
  name: string;
  status: CampaignStatus;
  publishDate: string;
  version: number;
  copy: string;
  imagePrompt: string | null;
  imageUrl: string | null;
  budgetCents: number;
  videoSeconds: number | null;
  renderMinutes: number | null;
  channels: (CampaignChannel & {
    name: string;
    picture: string | null;
    providerIdentifier: string;
  })[];
  changes: CampaignChange[];
  reworkNote: string | null;
  passReason: CampaignPassReason | null;
  decidedAt: string | null;
  failure: CampaignFailure | null;
  remainingCents: number | null;
  renderPosition: number | null;
}

const DECIDABLE = [CampaignStatus.AWAITING, CampaignStatus.FAILED];

@Injectable()
export class CampaignsService {
  constructor(private _campaignsRepository: CampaignsRepository) {}

  organizations(userId: string) {
    return this._campaignsRepository.deciderOrgIds(userId);
  }

  async list(userId: string, statuses: CampaignStatus[], orgIds?: string[]) {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    const rows = await this._campaignsRepository.findMany(allowed, statuses);

    // FAILED first, then the rest; the repository already sorted by publishDate
    const rank = (row: CampaignRow) =>
      row.status === CampaignStatus.FAILED ? 0 : 1;

    return this._toViews([...rows].sort((a, b) => rank(a) - rank(b)));
  }

  async counts(userId: string, orgIds?: string[]) {
    return this._campaignsRepository.countByStatus(
      await this._allowedOrgIds(userId, orgIds)
    );
  }

  async summary(userId: string, from: Date, to: Date, orgIds?: string[]) {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    const rows = await this._campaignsRepository.findDecided(allowed, from, to);

    return this._toViews(
      rows.filter(({ status }) => status !== CampaignStatus.AWAITING)
    );
  }

  async create(orgId: string, body: CreateCampaignDto) {
    const { id } = await this._campaignsRepository.createCampaign(orgId, {
      name: body.name,
      publishDate: new Date(body.publishDate),
      version: body.version,
    });

    return this._view([orgId], id);
  }

  async addVersion(orgId: string, id: string, body: CampaignVersionDto) {
    const campaign = await this._find([orgId], id);
    if (campaign.status !== CampaignStatus.REWORKING) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, only a REWORKING campaign takes a new version.`
      );
    }

    const done = await this._campaignsRepository.addVersion(
      id,
      campaign.currentVersion + 1,
      { ...body, reworkNote: campaign.reworkNote }
    );
    if (!done) {
      const { status } = await this._find([orgId], id);
      throw new ConflictException(`The campaign is already ${status}.`);
    }

    return this._view([orgId], id);
  }

  pass(userId: string, id: string, body: PassCampaignDto) {
    return this._decide(userId, id, {
      status: CampaignStatus.PASSED,
      passReason: body.reason,
    });
  }

  rework(userId: string, id: string, body: ReworkCampaignDto) {
    return this._decide(userId, id, {
      status: CampaignStatus.REWORKING,
      reworkNote: body.note,
    });
  }

  private async _decide(
    userId: string,
    id: string,
    data: {
      status: CampaignStatus;
      passReason?: CampaignPassReason;
      reworkNote?: string;
    }
  ) {
    const orgIds = await this._allowedOrgIds(userId);
    await this._find(orgIds, id);

    const done = await this._campaignsRepository.transition(id, DECIDABLE, {
      ...data,
      decidedAt: new Date(),
      decidedById: userId,
    });
    if (!done) {
      const { status } = await this._find(orgIds, id);
      throw new ConflictException(`The campaign is already ${status}.`);
    }

    return this._view(orgIds, id);
  }

  private async _allowedOrgIds(userId: string, orgIds?: string[]) {
    const decider = (await this._campaignsRepository.deciderOrgIds(userId)).map(
      ({ id }) => id
    );

    return orgIds ? decider.filter((id) => orgIds.includes(id)) : decider;
  }

  private async _find(orgIds: string[], id: string) {
    const campaign = await this._campaignsRepository.findOne(orgIds, id);
    if (!campaign) {
      throw new NotFoundException('Campaign not found.');
    }

    return campaign;
  }

  private async _view(orgIds: string[], id: string) {
    const [view] = await this._toViews([await this._find(orgIds, id)]);

    return view;
  }

  private async _toViews(rows: CampaignRow[]): Promise<CampaignView[]> {
    const orgIds = [
      ...new Set(rows.map(({ organizationId }) => organizationId)),
    ];
    if (!orgIds.length) {
      return [];
    }

    // the month starts on the first day of the current calendar month, UTC
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );
    const [limits, spent] = await Promise.all([
      this._campaignsRepository.monthlyLimits(orgIds),
      this._campaignsRepository.spentThisMonth(orgIds, monthStart),
    ]);

    const queues = Object.fromEntries(
      await Promise.all(
        orgIds
          .filter((orgId) =>
            rows.some(
              (row) =>
                row.organizationId === orgId &&
                row.renderQueuedAt &&
                !row.renderedAt
            )
          )
          .map(async (orgId) => {
            const queue = await this._campaignsRepository.renderQueue(orgId);

            return [orgId, queue.map(({ id }) => id)] as const;
          })
      )
    );

    const integrations = Object.fromEntries(
      await Promise.all(
        orgIds.map(async (orgId) => {
          const ids = rows
            .filter((row) => row.organizationId === orgId)
            .flatMap((row) =>
              (row.versions[0].channels as unknown as CampaignChannel[]).map(
                ({ integrationId }) => integrationId
              )
            );
          const found = await this._campaignsRepository.channelIntegrations(
            orgId,
            ids
          );

          return [
            orgId,
            new Map(found.map((item) => [item.id, item])),
          ] as const;
        })
      )
    );

    return rows.map((row) => {
      const version = row.versions[0];
      const limit = limits[row.organizationId] ?? null;
      const position = (queues[row.organizationId] ?? []).indexOf(row.id);

      return {
        id: row.id,
        organization: row.organization,
        name: row.name,
        status: row.status,
        publishDate: row.publishDate.toISOString(),
        version: version.version,
        copy: version.copy,
        imagePrompt: version.imagePrompt,
        imageUrl: version.imageUrl,
        budgetCents: version.budgetCents,
        videoSeconds: version.videoSeconds,
        renderMinutes: version.renderMinutes,
        channels: (version.channels as unknown as CampaignChannel[]).map(
          (channel) => {
            const integration = integrations[row.organizationId].get(
              channel.integrationId
            );
            const gone = !integration || !!integration.deletedAt;

            return {
              ...channel,
              name: gone ? 'Disconnected channel' : integration.name,
              picture: gone ? null : integration.picture,
              providerIdentifier: gone ? '' : integration.providerIdentifier,
            };
          }
        ),
        changes: (version.changes as unknown as CampaignChange[]) ?? [],
        reworkNote: row.reworkNote,
        passReason: row.passReason,
        decidedAt: row.decidedAt?.toISOString() ?? null,
        failure: row.failure as unknown as CampaignFailure | null,
        remainingCents:
          limit === null ? null : limit - spent[row.organizationId],
        renderPosition: position === -1 ? null : position + 1,
      };
    });
  }
}
