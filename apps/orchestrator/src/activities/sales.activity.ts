import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { SalesPrivacyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.service';

// Named apart from the SalesActivity model (the deal timeline). An activity
// on main can never change its parameters, so every one takes a single object
// of ids: the state lives on the search and its candidates
@Injectable()
@Activity()
export class SalesTasksActivity {
  constructor(
    private _prospectService: ProspectService,
    private _salesService: SalesService,
    private _salesMailboxService: SalesMailboxService,
    private _salesSequenceService: SalesSequenceService,
    private _salesPrivacyService: SalesPrivacyService
  ) {}

  @ActivityMethod()
  async searchProspects({ searchId }: { searchId: string }) {
    return this._prospectService.runSearch({ searchId });
  }

  @ActivityMethod()
  async enrichProspect({ candidateId }: { candidateId: string }) {
    return this._prospectService.enrichCandidate({ candidateId });
  }

  @ActivityMethod()
  async finishProspectSearch({ searchId }: { searchId: string }) {
    return this._prospectService.finishSearch({ searchId });
  }

  // "customer" says the reason was written for the customer to read
  @ActivityMethod()
  async failProspectSearch({
    searchId,
    reason,
    customer,
  }: {
    searchId: string;
    reason: string;
    customer?: boolean;
  }) {
    return this._prospectService.failSearch({ searchId, reason, customer });
  }

  // The free scraper's search: a job that is started, checked and collected
  @ActivityMethod()
  async startScraperSearch({ searchId }: { searchId: string }) {
    return this._prospectService.startScraper({ searchId });
  }

  @ActivityMethod()
  async checkScraperSearch({ searchId }: { searchId: string }) {
    return this._prospectService.checkScraper({ searchId });
  }

  @ActivityMethod()
  async collectScraperSearch({ searchId }: { searchId: string }) {
    return this._prospectService.collectScraper({ searchId });
  }

  @ActivityMethod()
  async sweepSalesWinBack(_: Record<string, never>) {
    return this._salesService.sweepWinBack();
  }

  // The mailbox workflow's tick: what to send now, and how long to wait
  @ActivityMethod()
  async dueSalesMessages({ mailboxId }: { mailboxId: string }) {
    return this._salesMailboxService.due(mailboxId);
  }

  @ActivityMethod()
  async sendSalesMessage({ messageId }: { messageId: string }) {
    return this._salesMailboxService.send({ messageId });
  }

  @ActivityMethod()
  async pollSalesReplies({ mailboxId }: { mailboxId: string }) {
    return this._salesMailboxService.poll({ mailboxId });
  }

  // The enrollment workflow's tick: start the due steps, and how long to wait
  @ActivityMethod()
  async advanceSalesEnrollment({ enrollmentId }: { enrollmentId: string }) {
    return this._salesSequenceService.advance({ enrollmentId });
  }

  // The privacy erasure's loop: one batch of what is left, then the close
  @ActivityMethod()
  async eraseSalesBatch({ erasureId }: { erasureId: string }) {
    return this._salesPrivacyService.eraseBatch({ erasureId });
  }

  @ActivityMethod()
  async finishSalesErasure({ erasureId }: { erasureId: string }) {
    return this._salesPrivacyService.finishErase({ erasureId });
  }

  @ActivityMethod()
  async failSalesErasure({
    erasureId,
    reason,
  }: {
    erasureId: string;
    reason: string;
  }) {
    return this._salesPrivacyService.failErase({ erasureId, reason });
  }
}
