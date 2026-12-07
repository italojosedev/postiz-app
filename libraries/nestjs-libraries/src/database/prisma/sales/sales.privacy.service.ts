import { HttpException, Injectable } from '@nestjs/common';
import { SalesErasure, SalesSuppressionKind } from '@prisma/client';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import {
  ErasedRows,
  PersonKeys,
  SalesPrivacyRepository,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';

export const ERASED_NAME = 'Erased';
export const ERASE_BATCH = 200;
const ERASED_REASON = 'Erased on request';
const ERASURES_SHOWN = 50;
const ADMIN_ROLES = ['ADMIN', 'SUPERADMIN'];
const BACKGROUND_KINDS = ['DELETED_ROWS', 'EVERYTHING'];
const ERASED = { name: ERASED_NAME, reason: ERASED_REASON };
// A lookup by one of these domains would reach every person who uses it
const SHARED_MAIL_DOMAINS = [
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.com.br',
  'icloud.com',
  'me.com',
  'bol.com.br',
  'uol.com.br',
  'terra.com.br',
  'ig.com.br',
  'protonmail.com',
  'proton.me',
];

// The values one person is looked up by; at least one
export type PrivacyLookup = {
  email?: string;
  phone?: string;
  cnpj?: string;
  domain?: string;
};

export type ErasureCounts = {
  companies: number;
  contacts: number;
  deals: number;
  candidates: number;
  messages: number;
  replies: number;
};

export type ErasureView = {
  id: string;
  kind: SalesErasure['kind'];
  hint: string | null;
  counts: ErasureCounts;
  status: SalesErasure['status'];
  failure: string | null;
  by: { name: string | null } | null;
  createdAt: string;
  finishedAt: string | null;
};

const NO_COUNTS: ErasureCounts = {
  companies: 0,
  contacts: 0,
  deals: 0,
  candidates: 0,
  messages: 0,
  replies: 0,
};

// One step of a background erasure: what it erased, or null when nothing
// was left for it
type EraseStep = () => Promise<Partial<ErasureCounts> | null>;

const counted =
  (key: keyof ErasureCounts | null, run: () => Promise<number>): EraseStep =>
  async () => {
    const count = await run();
    return count ? (key ? { [key]: count } : {}) : null;
  };

const workflowIdOf = (erasureId: string) => `sales_erase_${erasureId}`;

const unique = (values: (string | null)[]) => [
  ...new Set(values.filter((value): value is string => !!value)),
];

// LGPD: an admin erases one person's data, the soft-deleted rows, or all the
// sales data. The opt-out list is never erased: it keeps only hashes and
// masked hints, so an erased person is never contacted again
@Injectable()
export class SalesPrivacyService {
  constructor(
    private _privacyRepository: SalesPrivacyRepository,
    private _salesRepository: SalesRepository,
    private _salesService: SalesService,
    private _prospectService: ProspectService,
    private _organizationRepository: OrganizationRepository,
    private _temporalService: TemporalService
  ) {}

  // ---- One person ----

  // Counts and masked hints only, never a name or a full value
  async find(orgId: string, userId: string, lookup: PrivacyLookup) {
    await this._assertAdmin(orgId, userId);
    const { counts, companies, contacts } = await this._match(
      orgId,
      this._keys(lookup)
    );

    return {
      counts,
      hints: unique([
        ...contacts.map((c) => this._hint('EMAIL', c.emailKey)),
        ...contacts.map((c) => this._hint('PHONE', c.phoneKey)),
        ...companies.map((c) => this._hint('PHONE', c.phoneKey)),
        ...companies.map((c) => this._hint('DOMAIN', c.domainKey)),
      ]),
    };
  }

  // Synchronous: opts the e-mails, phones and domains out so the person is
  // never contacted again, then scrubs every match
  async erasePerson(orgId: string, userId: string, lookup: PrivacyLookup) {
    await this._assertAdmin(orgId, userId);
    const keys = this._keys(lookup);
    const { counts, companies, contacts, rows, emails } = await this._match(
      orgId,
      keys
    );

    // the keys are read before the rows are scrubbed
    const phones = unique([
      keys.phoneKey,
      ...contacts.map((contact) => contact.phoneKey),
      ...companies.map((company) => company.phoneKey),
    ]);

    // opted out first: once the rows are scrubbed their keys are gone, so a
    // failure after this point must not lose them
    for (const contact of contacts) {
      await this._salesService.optOutKeys(orgId, userId, {
        EMAIL: contact.emailKey,
        PHONE: contact.phoneKey,
      });
    }
    for (const company of companies) {
      await this._salesService.optOutKeys(orgId, userId, {
        PHONE: company.phoneKey,
        DOMAIN: company.domainKey,
      });
    }
    await this._salesService.optOutKeys(orgId, userId, {
      EMAIL: keys.emailKey,
      PHONE: keys.phoneKey,
      DOMAIN: keys.domainKey,
    });

    // the companies' candidates are deleted with them; one linked to no
    // company loses the phone, e-mail and contact name it holds
    await this._privacyRepository.eraseRows(orgId, rows, emails, ERASED);
    for (const company of companies) {
      await this._prospectService.scrubCandidates(orgId, {
        placeId: company.placeId,
        PHONE: phones,
        EMAIL: emails,
      });
    }
    if (!companies.length) {
      await this._prospectService.scrubCandidates(orgId, {
        PHONE: phones,
        EMAIL: emails,
      });
    }

    const { id } = await this._privacyRepository.createErasure(orgId, {
      kind: 'PERSON',
      hint:
        unique([
          this._hint('EMAIL', keys.emailKey),
          this._hint('PHONE', keys.phoneKey),
          this._hint('DOMAIN', keys.domainKey),
        ]).join(', ') || null,
      counts,
      status: 'DONE',
      byId: userId,
      finishedAt: new Date(),
    });

    return { id, counts };
  }

  // ---- In the background ----

  async startErase(
    orgId: string,
    userId: string,
    body: { kind: 'DELETED_ROWS' | 'EVERYTHING'; confirm?: string }
  ) {
    await this._assertAdmin(orgId, userId);
    if (!BACKGROUND_KINDS.includes(body.kind)) {
      throw new HttpException('Pick what to erase', 400);
    }
    if (body.kind === 'EVERYTHING') {
      const organization = await this._organizationRepository.getOrgById(orgId);
      if (
        !organization ||
        (body.confirm || '').trim() !== organization.name.trim()
      ) {
        throw new HttpException('Type the organization name to confirm', 400);
      }
    }
    const running = await this._privacyRepository.runningErasure(orgId);
    if (running && (await this._workflowRuns(running.id))) {
      throw new HttpException('An erasure is already running', 409);
    }
    // its workflow is gone or closed: nothing will ever finish it
    if (running) {
      await this._privacyRepository.updateRunning(running.id, {
        status: 'FAILED',
        failure: 'The erasure stopped',
        finishedAt: new Date(),
      });
    }

    const client = this._temporalService.client.getRawClient();
    if (!client) {
      throw new HttpException('Erasure is not available', 503);
    }

    const { id } = await this._privacyRepository.createErasure(orgId, {
      kind: body.kind,
      byId: userId,
    });

    try {
      await client.workflow.start('salesPrivacyEraseWorkflow', {
        workflowId: workflowIdOf(id),
        taskQueue: 'main',
        args: [{ erasureId: id }],
        typedSearchAttributes: new TypedSearchAttributes([
          {
            key: organizationId,
            value: orgId,
          },
        ]),
      });
    } catch (err) {
      // no workflow means nothing will ever finish the erasure
      console.error(`Sales erasure ${id} could not start:`, err);
      await this.failErase({ erasureId: id, reason: 'Could not start' });
      throw new HttpException('Erasure is not available', 503);
    }

    return { id };
  }

  async erasures(orgId: string, userId: string): Promise<ErasureView[]> {
    await this._assertAdmin(orgId, userId);
    const [rows, members] = await Promise.all([
      this._privacyRepository.listErasures(orgId, ERASURES_SHOWN),
      this._salesRepository.members(orgId),
    ]);

    return rows.map((row) => {
      const by = members.find((member) => member.id === row.byId);
      return {
        id: row.id,
        kind: row.kind,
        hint: row.hint,
        counts: { ...NO_COUNTS, ...(row.counts as Partial<ErasureCounts>) },
        status: row.status,
        failure: row.failure,
        by: by ? { name: by.name } : null,
        createdAt: row.createdAt.toISOString(),
        finishedAt: row.finishedAt?.toISOString() ?? null,
      };
    });
  }

  // Workflow step: up to ERASE_BATCH rows of the first model with something
  // left. Each call re-reads what is left, so a retried batch is harmless
  async eraseBatch({ erasureId }: { erasureId: string }) {
    const erasure = await this._privacyRepository.getErasure(erasureId);
    if (erasure?.status !== 'RUNNING') {
      return { done: true };
    }

    const orgId = erasure.organizationId;
    for (const step of erasure.kind === 'EVERYTHING'
      ? this._everything(orgId)
      : this._deletedRows(orgId)) {
      const erased = await step();
      if (erased) {
        const counts = erasure.counts as Partial<ErasureCounts>;
        await this._privacyRepository.updateRunning(erasureId, {
          counts: Object.fromEntries(
            Object.keys(NO_COUNTS).map((key) => [
              key,
              (counts[key as keyof ErasureCounts] ?? 0) +
                (erased[key as keyof ErasureCounts] ?? 0),
            ])
          ),
        });
        return { done: false };
      }
    }

    return { done: true };
  }

  async finishErase({ erasureId }: { erasureId: string }) {
    await this._privacyRepository.updateRunning(erasureId, {
      status: 'DONE',
      finishedAt: new Date(),
    });
  }

  // The reason is logged, never shown: it can be a database error
  async failErase({
    erasureId,
    reason,
  }: {
    erasureId: string;
    reason: string;
  }) {
    console.error(`Sales erasure ${erasureId} failed:`, reason);
    await this._privacyRepository.updateRunning(erasureId, {
      status: 'FAILED',
      failure: 'The erasure failed',
      finishedAt: new Date(),
    });
  }

  // Everything, in an order no foreign key refuses. The opt-out list,
  // settings, plans, sequences, mailboxes, source keys and usage stay, and
  // nothing is added to the opt-out list: it is not those people's opt-out
  private _everything(orgId: string): EraseStep[] {
    const repository = this._privacyRepository;
    return [
      counted('replies', () => repository.deleteReplies(orgId, ERASE_BATCH)),
      counted('messages', () => repository.clearOutbox(orgId, ERASE_BATCH)),
      counted(null, () =>
        repository.clearEnrollments(orgId, ERASE_BATCH, ERASED_REASON)
      ),
      counted(null, () => repository.deleteActivities(orgId, ERASE_BATCH)),
      counted('candidates', () =>
        repository.deleteCandidates(orgId, ERASE_BATCH)
      ),
      counted(null, () => repository.deleteSearches(orgId, ERASE_BATCH)),
      counted(null, () => repository.clearWinBackLinks(orgId, ERASE_BATCH)),
      counted('deals', () => repository.clearDeals(orgId, ERASE_BATCH, ERASED)),
      counted('contacts', () =>
        repository.clearContacts(orgId, ERASE_BATCH, ERASED)
      ),
      counted('companies', () =>
        repository.clearCompanies(orgId, ERASE_BATCH, ERASED)
      ),
    ];
  }

  // The soft-deleted contacts, deals and companies not erased yet
  private _deletedRows(orgId: string): EraseStep[] {
    const repository = this._privacyRepository;
    const scrub =
      (
        count: 'contacts' | 'deals' | 'companies',
        key: keyof ErasedRows,
        left: () => Promise<string[]>
      ): EraseStep =>
      async () => {
        const ids = await left();
        if (!ids.length) {
          return null;
        }

        const rows: ErasedRows = {
          companyIds: [],
          contactIds: [],
          dealIds: [],
          [key]: ids,
        };
        return {
          [count]: ids.length,
          ...(await repository.eraseRows(orgId, rows, [], ERASED)),
        };
      };

    return [
      scrub('contacts', 'contactIds', () =>
        repository.contactsLeft(orgId, ERASE_BATCH)
      ),
      scrub('deals', 'dealIds', () => repository.dealsLeft(orgId, ERASE_BATCH)),
      scrub('companies', 'companyIds', () =>
        repository.companiesLeft(orgId, ERASE_BATCH)
      ),
    ];
  }

  // What one person's keys reach, soft-deleted rows included
  private async _match(orgId: string, keys: PersonKeys) {
    const { companies, contacts, dealIds } =
      await this._privacyRepository.match(orgId, keys);
    const rows: ErasedRows = {
      companyIds: companies.map((company) => company.id),
      contactIds: contacts.map((contact) => contact.id),
      dealIds,
    };
    const emails = unique([
      keys.emailKey,
      ...contacts.map((contact) => contact.emailKey),
    ]);
    const counts: ErasureCounts = {
      companies: companies.length,
      contacts: contacts.length,
      deals: dealIds.length,
      ...(await this._privacyRepository.relatedCounts(orgId, rows, emails)),
    };

    return { counts, companies, contacts, rows, emails };
  }

  // The same keys A stores: normalized e-mail, phone and domain, and the CNPJ
  private _keys(lookup: PrivacyLookup): PersonKeys {
    const given = (value?: string) => !!value?.trim();
    if (
      !given(lookup.email) &&
      !given(lookup.phone) &&
      !given(lookup.cnpj) &&
      !given(lookup.domain)
    ) {
      throw new HttpException(
        'Fill in an e-mail, a phone, a CNPJ or a domain',
        400
      );
    }

    const prospect = this._prospectService;
    const keys: PersonKeys = {
      emailKey: prospect.normalizeKey('EMAIL', lookup.email),
      phoneKey: prospect.normalizeKey('PHONE', lookup.phone),
      domainKey: prospect.normalizeKey('DOMAIN', lookup.domain),
      cnpj: given(lookup.cnpj)
        ? CnpjLookupProvider.normalize(lookup.cnpj!)
        : null,
    };
    if (
      (given(lookup.email) && !keys.emailKey) ||
      (given(lookup.phone) && !keys.phoneKey) ||
      (given(lookup.domain) && !keys.domainKey) ||
      (given(lookup.cnpj) && !keys.cnpj)
    ) {
      throw new HttpException('This value is not valid.', 400);
    }
    if (keys.domainKey && SHARED_MAIL_DOMAINS.includes(keys.domainKey)) {
      throw new HttpException(
        'This is a shared e-mail provider — look the person up by e-mail instead',
        400
      );
    }

    return keys;
  }

  private _hint(kind: SalesSuppressionKind, key: string | null) {
    return key ? this._prospectService.hintFor(kind, key) : null;
  }

  // false when the erasure's workflow was never started, was terminated or
  // lost its history. When Temporal cannot say, it is taken as running
  private async _workflowRuns(erasureId: string) {
    try {
      const handle = this._temporalService.client
        .getRawClient()
        ?.workflow.getHandle(workflowIdOf(erasureId));
      return !handle || (await handle.describe()).status.name === 'RUNNING';
    } catch (err) {
      return !(err instanceof WorkflowNotFoundError);
    }
  }

  private async _assertAdmin(orgId: string, userId: string) {
    const role = await this._salesRepository.memberRole(orgId, userId);
    if (!role || !ADMIN_ROLES.includes(role)) {
      throw new HttpException(
        'Only an admin of this organization can do this.',
        403
      );
    }
  }
}
