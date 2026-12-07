import 'reflect-metadata';
import { createHash } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { TemporalService } from 'nestjs-temporal-core';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import { SalesImportDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.import.dto';

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const manager = new ProspectSourceManager({
  get: (target: any) => (target === GooglePlacesProvider ? google : cnpj),
} as unknown as ModuleRef);

// sha256 of "EMAIL:john@acme.com"
const JOHN_HASH =
  'a4428e03054eae9f15bb5370e8ee4a809eefa321f14de39e8e09c75fe30bc526';

let counter = 0;
const unique = () => `${Date.now()}${++counter}`;

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (err: any) {
    return err.getStatus?.() ?? 500;
  }
};

describe('SalesService import and opt-out', () => {
  let ctx: SalesOrgs;
  let prospect: ProspectService;
  let service: SalesService;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
    prospect = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      {} as unknown as TemporalService,
      {} as IbgeDirectory
    );
    service = new SalesService(prospect, ctx.sales, ctx.outreach);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const importOf = (
    rows: SalesImportDto['rows'],
    patch: Partial<SalesImportDto> = {}
  ): SalesImportDto => ({
    source: 'csv',
    origin: 'trade-fair.csv',
    legalBasis: 'LEGITIMATE_INTEREST',
    rows,
    ...patch,
  });

  const dealsOf = (orgId: string) =>
    ctx.prisma.salesDeal.count({ where: { organizationId: orgId } });

  it('addSuppression of "  John@ACME.com " stores one hash and hint j***@acme.com', async () => {
    await service.addSuppression(ctx.a.id, ctx.a.admin, {
      kind: 'EMAIL',
      value: '  John@ACME.com ',
      reason: 'Asked to stop',
    });

    const rows = await ctx.prisma.salesSuppression.findMany({
      where: { organizationId: ctx.a.id, kind: 'EMAIL' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].valueHash).toBe(JOHN_HASH);
    expect(rows[0].valueHint).toBe('j***@acme.com');
    expect(rows[0].byId).toBe(ctx.a.admin);

    expect(await service.suppression(ctx.a.id)).toEqual([
      expect.objectContaining({
        kind: 'EMAIL',
        valueHint: 'j***@acme.com',
        reason: 'Asked to stop',
        by: { name: 'Admin' },
      }),
    ]);
  });

  it('addSuppression is 400 when the value does not normalize', async () => {
    expect(
      await status(
        service.addSuppression(ctx.a.id, ctx.a.admin, {
          kind: 'PHONE',
          value: '12345',
          reason: 'Asked to stop',
        })
      )
    ).toBe(400);
  });

  it('a phone (11) 98765-4321 and 5511987654321 hash the same', async () => {
    for (const value of ['(11) 98765-4321', '5511987654321']) {
      await service.addSuppression(ctx.a.id, ctx.a.admin, {
        kind: 'PHONE',
        value,
        reason: 'Asked to stop',
      });
    }

    const rows = await ctx.prisma.salesSuppression.findMany({
      where: { organizationId: ctx.a.id, kind: 'PHONE' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].valueHash).toBe(prospect.hashKey('PHONE', '5511987654321'));
    expect(rows[0].valueHint).toBe('+55 11 ****-4321');
  });

  it('previewImport marks a row whose e-mail is suppressed', async () => {
    const preview = await service.previewImport(
      ctx.a.id,
      importOf([
        { company: `Opted ${unique()}`, email: 'JOHN@acme.com' },
        { company: `Fresh ${unique()}`, email: 'ana@fresh.com.br' },
      ])
    );

    expect(preview.rows.map((row) => row.status)).toEqual([
      'suppressed',
      'new',
    ]);
    expect(preview.counts).toEqual({
      new: 1,
      existing: 0,
      suppressed: 1,
      invalid: 0,
    });
  });

  it('previewImport marks a row matching an existing domain as existing', async () => {
    const host = `known-${unique()}.com.br`;
    await ctx.seedCompany(ctx.a.id, { domainKey: host });

    const preview = await service.previewImport(
      ctx.a.id,
      importOf([{ company: 'Known', website: `https://www.${host}/about` }])
    );

    expect(preview.rows).toEqual([{ index: 0, status: 'existing' }]);
  });

  it('previewImport marks CNPJ 11.222.333/0001-0 invalid', async () => {
    const preview = await service.previewImport(
      ctx.a.id,
      importOf([
        { company: 'Bad CNPJ', cnpj: '11.222.333/0001-0' },
        { company: '' },
        { company: 'Bad mail', email: 'nobody@' },
      ])
    );

    expect(preview.rows.map((row) => row.status)).toEqual([
      'invalid',
      'invalid',
      'invalid',
    ]);
    expect(preview.rows.every((row) => row.reason)).toBe(true);
  });

  it('previewImport makes no writes', async () => {
    const before = await ctx.prisma.prospectSearch.count({
      where: { organizationId: ctx.a.id },
    });
    await service.previewImport(
      ctx.a.id,
      importOf([{ company: `Dry ${unique()}` }])
    );

    expect(
      await ctx.prisma.prospectSearch.count({
        where: { organizationId: ctx.a.id },
      })
    ).toBe(before);
  });

  it('import without legalBasis is 400', async () => {
    expect(
      await status(
        service.import(
          ctx.a.id,
          ctx.a.admin,
          importOf([{ company: 'No basis' }], { legalBasis: '  ' })
        )
      )
    ).toBe(400);
  });

  it('import of 3 rows (1 new, 1 existing with a new contact, 1 suppressed) returns added 1, contactsAdded 1, suppressed 1 and creates no deal', async () => {
    const host = `shop-${unique()}.com.br`;
    const companyId = await ctx.seedCompany(ctx.a.id, { domainKey: host });
    const deals = await dealsOf(ctx.a.id);

    const result = await service.import(
      ctx.a.id,
      ctx.a.admin,
      importOf([
        { company: `Brand new ${unique()}`, phone: '(21) 3333-4444' },
        {
          company: 'Shop',
          website: host,
          contactName: 'Maria',
          role: 'Owner',
          email: `maria-${unique()}@shop.com.br`,
        },
        { company: 'Opted out', email: 'john@acme.com' },
      ])
    );

    expect(result).toMatchObject({
      added: 1,
      contactsAdded: 1,
      suppressed: 1,
      invalid: 0,
    });
    expect(await dealsOf(ctx.a.id)).toBe(deals);
    const contacts = await ctx.prisma.salesContact.findMany({
      where: { companyId },
    });
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({
      name: 'Maria',
      role: 'Owner',
      source: 'csv',
      legalBasis: 'LEGITIMATE_INTEREST',
    });
  });

  it('import creates a csv search whose candidate shows in candidates(searchId, pending)', async () => {
    const name = `Padaria ${unique()}`;
    const result = await service.import(
      ctx.a.id,
      ctx.a.admin,
      importOf([{ company: name, phone: '(11) 91234-5678', city: 'Sao Paulo' }])
    );

    const search = await ctx.prisma.prospectSearch.findUnique({
      where: { id: result.searchId },
    });
    expect(search).toMatchObject({
      provider: 'csv',
      status: 'DONE',
      found: 1,
      createdById: ctx.a.admin,
      query: expect.objectContaining({
        text: 'trade-fair.csv',
        origin: 'trade-fair.csv',
        legalBasis: 'LEGITIMATE_INTEREST',
      }),
    });

    const pending = await prospect.candidates(
      ctx.a.id,
      result.searchId,
      'pending'
    );
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      name,
      city: 'Sao Paulo',
      source: 'csv',
      review: 'PENDING',
    });
    expect(pending[0].fitScore).toBeGreaterThan(0);
    expect(pending[0].fitParts.length).toBeGreaterThan(0);
  });

  it('the sourceRef of a CSV row is the sha256 of name|domain|phone', async () => {
    const name = `Separated ${unique()}`;
    const result = await service.import(
      ctx.a.id,
      ctx.a.admin,
      importOf([
        {
          company: name,
          website: 'https://www.loja.com.br',
          phone: '(11) 91234-0000',
        },
      ])
    );

    const [candidate] = await ctx.prisma.prospectCandidate.findMany({
      where: { searchId: result.searchId },
    });
    expect(candidate.sourceRef).toBe(
      `csv:${createHash('sha256')
        .update(`${name.toLowerCase()}|loja.com.br|5511912340000`)
        .digest('hex')}`
    );
  });

  it('a row repeating an earlier one in the file is existing and makes no candidate', async () => {
    const name = `Twice ${unique()}`;
    const rows = [
      { company: name, phone: '(11) 95555-0001' },
      { company: name, phone: '(11) 95555-0001' },
    ];

    const preview = await service.previewImport(ctx.a.id, importOf(rows));
    expect(preview.rows).toEqual([
      { index: 0, status: 'new' },
      { index: 1, status: 'existing', reason: 'duplicate in file' },
    ]);

    const result = await service.import(ctx.a.id, ctx.a.admin, importOf(rows));
    expect(result.added).toBe(1);
    expect(
      await ctx.prisma.prospectCandidate.count({
        where: { searchId: result.searchId },
      })
    ).toBe(1);
  });

  const keysOf = async (searchId: string) =>
    (await prospect.candidates(ctx.a.id, searchId, 'pending'))[0].fitParts;
  const points = (parts: { key: string; points: number }[], key: string) =>
    parts.find((part) => part.key === key)?.points;

  it('a CSV row with no reviews data gets no low_rating part', async () => {
    const result = await service.import(
      ctx.a.id,
      ctx.a.admin,
      importOf([
        { company: `Unmeasured ${unique()}`, phone: '(11) 94444-0001' },
      ])
    );

    expect(points(await keysOf(result.searchId), 'low_rating')).toBe(0);
  });

  it('a CSV row with phone "123" gets no phone points', async () => {
    const result = await service.import(
      ctx.a.id,
      ctx.a.admin,
      importOf([{ company: `Junk phone ${unique()}`, phone: '123' }])
    );

    expect(points(await keysOf(result.searchId), 'has_phone')).toBe(0);
  });

  it('a Google-shaped candidate with no reviews still gets low_rating', () => {
    const company = {
      sourceRef: 'place-x',
      name: 'No reviews',
      address: '',
      city: '',
      lat: null,
      lng: null,
      categories: [],
      extra: {},
      reviewsCount: 0,
    };
    const fit = prospect.fitFor(
      {
        ...company,
        signals: prospect.signalsFor(company, undefined, null),
      },
      null,
      { customer: false, suppressed: false }
    );

    expect(points(fit.parts, 'low_rating')).toBe(15);
  });

  it('a file of 200 rows classifies every row', async () => {
    const tag = unique();
    const host = `bulk-${tag}.com.br`;
    await ctx.seedCompany(ctx.a.id, { domainKey: host });
    await service.addSuppression(ctx.a.id, ctx.a.admin, {
      kind: 'DOMAIN',
      value: `blocked-${tag}.com.br`,
      reason: 'Asked to stop',
    });
    const rows: SalesImportDto['rows'] = [];
    for (let i = 0; i < 200; i++) {
      rows.push(
        i % 4 === 0
          ? { company: `Known ${i}`, website: host }
          : i % 4 === 1
          ? { company: `Blocked ${i}`, website: `blocked-${tag}.com.br` }
          : i % 4 === 2
          ? { company: '' }
          : { company: `Fresh ${tag} ${i}`, phone: `(11) 9${i}00-0000` }
      );
    }

    const preview = await service.previewImport(ctx.a.id, importOf(rows));
    // the 50 "Known" rows hit the same company; only the first is not a repeat
    expect(preview.counts).toEqual({
      new: 50,
      existing: 50,
      suppressed: 50,
      invalid: 50,
    });
    expect(preview.rows[1].status).toBe('suppressed');
    expect(preview.rows[2].status).toBe('invalid');
    expect(preview.rows[3].status).toBe('new');
  });

  it('suppression list is 404-free but scoped: org B sees none of org A', async () => {
    expect(await service.suppression(ctx.b.id)).toEqual([]);
    expect((await service.suppression(ctx.a.id)).length).toBeGreaterThan(0);
  });
});
