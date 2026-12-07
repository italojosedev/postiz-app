import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';

// Named apart from the SalesActivity model (the deal timeline). An activity
// on main can never change its parameters, so every one takes a single object
// of ids: the state lives on the search and its candidates
@Injectable()
@Activity()
export class SalesTasksActivity {
  constructor(
    private _prospectService: ProspectService,
    private _salesService: SalesService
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

  @ActivityMethod()
  async sweepSalesWinBack(_: Record<string, never>) {
    return this._salesService.sweepWinBack();
  }
}
