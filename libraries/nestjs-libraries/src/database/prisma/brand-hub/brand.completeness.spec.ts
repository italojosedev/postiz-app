import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'
);

describe('Brand completeness', () => {
  let ctx: TwoOrgs;

  beforeAll(async () => {
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  const part = (
    parts: { key: string; filled: boolean; required: boolean }[],
    key: string
  ) => parts.find((p) => p.key === key)!;

  it('an empty organization has nothing filled and is not complete', async () => {
    const { parts, complete } = await ctx.service.completeness(ctx.b.id);

    expect(complete).toBe(false);
    expect(parts.map((p) => p.key)).toEqual([
      'voice',
      'positioning',
      'audience',
      'colors',
      'fonts',
      'logo',
      'products',
    ]);
    expect(parts.every((p) => !p.filled)).toBe(true);
    expect(part(parts, 'products').required).toBe(false);
    expect(parts.filter((p) => p.key !== 'products').every((p) => p.required)).toBe(
      true
    );
  });

  it('is complete without a product once every required part is filled', async () => {
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'Warm and direct.');
    await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'The easy way.');
    await ctx.service.saveAudience(ctx.a.id, ctx.a.admin, {
      ageMin: null,
      ageMax: null,
      interests: ['marketing'],
    } as any);
    await ctx.service.saveVisualIdentity(
      ctx.a.id,
      ctx.a.admin,
      JSON.stringify({
        colors: { primary: '#112233' },
        fonts: { body: { family: 'Inter', weight: 400 } },
        elements: [],
      }),
      [{ fieldname: 'logos.primary', originalname: 'logo.svg', buffer: svg }]
    );

    const { parts, complete } = await ctx.service.completeness(ctx.a.id);

    expect(complete).toBe(true);
    expect(part(parts, 'products').filled).toBe(false);
    expect(parts.filter((p) => p.key !== 'products').every((p) => p.filled)).toBe(
      true
    );
  });

  it('a whitespace only voice is not filled', async () => {
    await ctx.service.saveBrandVoice(ctx.b.id, ctx.b.admin, '   ');

    const { parts } = await ctx.service.completeness(ctx.b.id);

    expect(part(parts, 'voice').filled).toBe(false);
  });
});
