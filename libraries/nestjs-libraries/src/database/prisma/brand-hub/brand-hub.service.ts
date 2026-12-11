import { HttpException, Injectable, Logger } from '@nestjs/common';
import { BrandFileSlot, Prisma, Role } from '@prisma/client';
import { randomBytes } from 'crypto';
import { Readable } from 'stream';
import { chunk } from 'lodash';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import {
  BrandHubRepository,
  EditorGrant,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import {
  assetUrl,
  BrandContextService,
  brandFileUrl,
  EXPORT_CAP,
  exportBodySize,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import {
  ASSET_SLOTS,
  assetKind,
  BrandSnapshot,
  BrandSnapshotAsset,
  BrandSnapshotProduct,
  BrandVisualIdentity,
  LOGO_SLOTS,
  toCommentReplies,
  toVisualIdentity,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';
import {
  COLOR_ROLES,
  elementKey,
  FONT_CATALOG,
  FONT_ROLES,
  LOGO_KEYS,
  LogoKey,
  MAX_ELEMENTS,
  VisualIdentityDto,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import {
  CommentRepliesPatchDto,
  CommentReplyRules,
  MAX_BLOCKED_ENTRIES,
  normalizeHandle,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import {
  ASSET_KINDS,
  ASSET_MAX_BYTES,
  AssetKind,
  CreateProductDto,
  MAX_ASSETS,
  MAX_PRODUCTS,
  ProductDto,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
import { BrandAudienceDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.audience.dto';
import { EditorGrantDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/editor.grant.dto';
import { acceptSvg } from '@gitroom/helpers/utils/accept.svg';
import { UploadFactory } from '@gitroom/nestjs-libraries/upload/upload.factory';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { fileTypeFromBuffer } = require('file-type');

export type BrandPart =
  | 'voice'
  | 'positioning'
  | 'audience'
  | 'colors'
  | 'fonts'
  | 'logo'
  | 'products';

type Saver = { name: string | null; lastName: string | null } | null;

const isManager = (role: Role) =>
  role === Role.ADMIN || role === Role.SUPERADMIN;

// The members the Brand Editors list shows: not disabled, user not deleted
const isActiveMember = <
  T extends { disabled: boolean; user: { deletedAt: Date | null } }
>(
  membership: T | null
): membership is T =>
  !!membership && !membership.disabled && !membership.user.deletedAt;

// A multipart file part of PUT /brand-hub/visual-identity or
// POST /brand-hub/products/:id/assets, as multer gives it
export type BrandFilePart = Pick<
  Express.Multer.File,
  'fieldname' | 'originalname' | 'buffer'
>;

export interface KitError {
  path: string;
  message: string;
}

// A kit that passed every check, ready to be written
interface CheckedKit {
  visualIdentity: BrandVisualIdentity | null;
  clear: LogoKey[];
  logos: Partial<Record<LogoKey, { name: string; svg: string }>>;
  elements: { id?: string; name: string; svg?: string }[];
}

const HEX = /^#[0-9a-fA-F]{6}$/;

// A file that is not in the export yet has a token of the same size
const PLACEHOLDER_TOKEN = 'x'.repeat(43);

const FONT_ROLE_LABELS = { headings: 'Headings', body: 'Body' };

const FOREIGN_PART = 'This file does not belong to a logo slot or an element.';

// Bitmaps get their own message instead of the acceptSvg one. A Product asset
// can be one of them, GIF excepted
const RASTERS: {
  label: string;
  contentType: string;
  productAsset: boolean;
  test: (bytes: Buffer) => boolean;
}[] = [
  {
    label: 'PNG',
    contentType: 'image/png',
    productAsset: true,
    test: (bytes) =>
      bytes[0] === 0x89 && bytes.toString('latin1', 1, 4) === 'PNG',
  },
  {
    label: 'JPG',
    contentType: 'image/jpeg',
    productAsset: true,
    test: (bytes) =>
      bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  {
    label: 'WebP',
    contentType: 'image/webp',
    productAsset: true,
    test: (bytes) =>
      bytes.toString('latin1', 0, 4) === 'RIFF' &&
      bytes.toString('latin1', 8, 12) === 'WEBP',
  },
  {
    label: 'GIF',
    contentType: 'image/gif',
    productAsset: false,
    test: (bytes) => bytes.toString('latin1', 0, 4) === 'GIF8',
  },
];

const MB = 1024 * 1024;

const ASSET_ERRORS = {
  kind: 'Mark this file as Reference or Cutout.',
  upload: 'This file could not be uploaded. Try again.',
  type: 'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).',
  limit: `A product can hold at most ${MAX_ASSETS} assets.`,
  // rounded up to one decimal, 12 MB and not 12.0 MB
  size: (bytes: number) =>
    `This file is ${Math.ceil((bytes / MB) * 10) / 10} MB. The limit is ${
      ASSET_MAX_BYTES / MB
    } MB per file.`,
};

// A Product asset part after the checks that need no database: an accepted
// SVG, a raster already in the upload provider, or the reason it was refused
type CheckedAsset = { name: string; kind: AssetKind | null } & (
  | { svg: string }
  | { contentType: string; path: string }
  | { error: string }
);

// What the write lock did with the checked parts, by request index
interface SavedAssets {
  created: Map<number, { id: string; url: string }>;
  overLimit: number[];
}

// What purgeOrganization deleted: the raster paths to remove after commit
interface PurgedOrganization {
  paths: string[];
  files: number;
  products: number;
  grants: number;
}

type ProductRow = {
  id: string;
  name: string;
  description: string;
  valuePropositionMd: string;
  landingUrl: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: Saver;
  files: {
    id: string;
    slot: BrandFileSlot;
    name: string;
    contentType: string;
    svgToken: string | null;
    publicUrl: string | null;
  }[];
};

// A file name is only shown back: one line, at most 100 characters
const partName = (part: BrandFilePart, fallback: string) =>
  [...(part.originalname || '').replace(/\s+/g, ' ').trim()]
    .slice(0, 100)
    .join('') || fallback;

// The export order of Products: createdAt, then id
const byCreatedAt = (a: BrandSnapshotProduct, b: BrandSnapshotProduct) =>
  a.createdAt.getTime() - b.createdAt.getTime() ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// A block list after a patch: the new list (or the stored one) plus the added
// entries, without the removed ones, normalized and once each
const mergeBlockList = (
  replace: string[] | undefined,
  current: string[],
  add: string[] | undefined,
  remove: string[] | undefined,
  normalize: (value: string) => string
) => {
  const removed = new Set((remove || []).map(normalize));
  return [
    ...new Set(
      [...(replace ?? current), ...(add || [])]
        .map(normalize)
        .filter((value) => value && !removed.has(value))
    ),
  ];
};

// E-mails are stored and compared lower-case
const normalizeEmail = (value: string) => value.trim().toLowerCase();

// class-validator errors with their full property path, like colors.primary,
// and the first message of each. The Brand Hub screen and the MCP tools show
// these same messages
export const shapeErrors = (errors: ValidationError[], parent = ''): KitError[] =>
  errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    return [
      ...(error.constraints
        ? [{ path, message: Object.values(error.constraints)[0] }]
        : []),
      ...shapeErrors(error.children || [], path),
    ];
  });

@Injectable()
export class BrandHubService {
  private storage = UploadFactory.createStorage();
  private readonly _logger = new Logger(BrandHubService.name);

  constructor(
    private _brandHubRepository: BrandHubRepository,
    private _brandContextService: BrandContextService
  ) {}

  // What a member can do in the Brand Hub, from one membership read. Only an
  // active membership counts: a grant of a disabled member gives nothing
  private async rights(organizationId: string, userId: string) {
    const membership = await this._brandHubRepository.getMembership(
      organizationId,
      userId
    );

    if (!isActiveMember(membership)) {
      return { canEdit: false, canManageEditors: false };
    }

    if (isManager(membership.role)) {
      return { canEdit: true, canManageEditors: true };
    }

    const grant = await this._brandHubRepository.hasEditorGrant(
      organizationId,
      userId,
      membership.role
    );

    return { canEdit: !!grant, canManageEditors: false };
  }

  // The only check of who can change the Brand Hub of an organization
  async assertCanEdit(organizationId: string, userId: string) {
    if (!(await this.rights(organizationId, userId)).canEdit) {
      throw new HttpException('Forbidden', 403);
    }
  }

  // Only an active ADMIN or SUPERADMIN changes the Brand Editors, a grant
  // never gives that
  async assertCanManageEditors(organizationId: string, userId: string) {
    if (!(await this.rights(organizationId, userId)).canManageEditors) {
      throw new HttpException('Forbidden', 403);
    }
  }

  getPermissions(organizationId: string, userId: string) {
    return this.rights(organizationId, userId);
  }

  async getEditors(organizationId: string, userId: string) {
    await this.assertCanManageEditors(organizationId, userId);
    return this.editors(organizationId);
  }

  // One grant change per call, so two managers never overwrite each other
  async setEditorGrant(
    organizationId: string,
    userId: string,
    body: EditorGrantDto
  ) {
    await this.assertCanManageEditors(organizationId, userId);

    if (!body.role === !body.userId) {
      throw new HttpException('Send either role or userId.', 400);
    }

    const grant: EditorGrant = body.role
      ? { role: Role.USER }
      : { userId: body.userId as string };

    if (!body.granted) {
      await this._brandHubRepository.removeEditorGrant(organizationId, grant);
      this._logger.log(`Brand Editor grant removed in ${organizationId}`);
      return this.editors(organizationId);
    }

    // Revoking an absent grant above reveals nothing, so the member check is
    // only for an addition
    if (body.userId) {
      const membership = await this._brandHubRepository.getMembership(
        organizationId,
        body.userId
      );
      if (!isActiveMember(membership)) {
        throw new HttpException('Member not found', 404);
      }
    }

    await this._brandHubRepository.addEditorGrant(organizationId, grant);
    this._logger.log(`Brand Editor grant added in ${organizationId}`);
    return this.editors(organizationId);
  }

  // The Brand Editors section: the USER Role grant and every active member
  private async editors(organizationId: string) {
    const [grants, members] = await Promise.all([
      this._brandHubRepository.getEditorGrants(organizationId),
      this._brandHubRepository.getEditorMembers(organizationId),
    ]);

    const userRole = grants.some((grant) => grant.role === Role.USER);
    const granted = new Set(
      grants.filter((grant) => grant.userId).map((grant) => grant.userId)
    );

    return {
      userRole,
      members: members.map(({ role, user }) => {
        const permanent = isManager(role);
        const memberGranted = granted.has(user.id);
        return {
          id: user.id,
          name: this.displayName(user),
          email: user.email,
          role,
          permanent,
          granted: memberGranted,
          editor:
            permanent || memberGranted || (userRole && role === Role.USER),
        };
      }),
    };
  }

  private displayName(saver: Saver) {
    if (!saver) {
      return null;
    }

    return `${saver.name || ''} ${saver.lastName || ''}`.trim() || null;
  }

  // A blank document is stored as null, the same as a part that was never saved
  private partValue(markdown: string) {
    return markdown.trim() === '' ? null : markdown;
  }

  // Runs inside withOrgWriteLock, before the write, with the snapshot loaded
  // there. A change is refused only when it makes the export bigger and over
  // the cap, so shrinking always succeeds
  private assertWithinCap(
    snapshot: BrandSnapshot,
    nextSnapshot: BrandSnapshot
  ) {
    const now = new Date();
    const current = exportBodySize(
      this._brandContextService.render(snapshot, now)
    );
    const next = exportBodySize(
      this._brandContextService.render(nextSnapshot, now)
    );

    if (next > EXPORT_CAP && next > current) {
      throw new HttpException(
        `The context export would have ${next.toLocaleString(
          'en-US'
        )} characters. The limit is ${EXPORT_CAP.toLocaleString('en-US')}.`,
        400
      );
    }
  }

  async getBrandDna(organizationId: string) {
    const [brandDna, files] = await Promise.all([
      this._brandHubRepository.getBrandDna(organizationId),
      this._brandHubRepository.getVisualIdentityFiles(organizationId),
    ]);
    const kit = toVisualIdentity(brandDna?.visualIdentity || {})!;
    const file = (row: {
      id: string;
      name: string;
      svgToken: string | null;
      svgContent: string | null;
    }) => ({
      id: row.id,
      name: row.name,
      url: brandFileUrl(row.svgToken as string),
      size: Buffer.byteLength(row.svgContent || '', 'utf8'),
    });

    return {
      brandVoice: {
        markdown: brandDna?.brandVoiceMd ?? null,
        updatedAt: brandDna?.brandVoiceUpdatedAt ?? null,
        updatedBy: this.displayName(brandDna?.brandVoiceUpdatedBy ?? null),
      },
      positioning: {
        markdown: brandDna?.positioningMd ?? null,
        updatedAt: brandDna?.positioningUpdatedAt ?? null,
        updatedBy: this.displayName(brandDna?.positioningUpdatedBy ?? null),
      },
      audience: {
        ageMin: brandDna?.audienceAgeMin ?? null,
        ageMax: brandDna?.audienceAgeMax ?? null,
        interests: brandDna?.audienceInterests ?? [],
      },
      visualIdentity: {
        colors: kit.colors,
        fonts: kit.fonts,
        logos: Object.fromEntries(
          LOGO_KEYS.map((key) => {
            const logo = files.logos[key];
            return [key, logo ? file(logo) : null];
          })
        ) as Record<LogoKey, ReturnType<typeof file> | null>,
        elements: files.elements.map(file),
        updatedAt: brandDna?.visualIdentityUpdatedAt ?? null,
        updatedBy: this.displayName(brandDna?.visualIdentityUpdatedBy ?? null),
      },
      commentReplies: {
        ...toCommentReplies(brandDna?.commentReplies),
        updatedAt: brandDna?.commentRepliesUpdatedAt ?? null,
        updatedBy: this.displayName(brandDna?.commentRepliesUpdatedBy ?? null),
      },
    };
  }

  // What the brand still lacks, for the setup status. Products are optional
  async completeness(organizationId: string) {
    const [dna, products] = await Promise.all([
      this.getBrandDna(organizationId),
      this.getProducts(organizationId),
    ]);
    const filled = (markdown: string | null) => !!markdown?.trim();
    const { colors, fonts, logos } = dna.visualIdentity;
    const parts: { key: BrandPart; filled: boolean; required: boolean }[] = [
      { key: 'voice', filled: filled(dna.brandVoice.markdown), required: true },
      {
        key: 'positioning',
        filled: filled(dna.positioning.markdown),
        required: true,
      },
      {
        key: 'audience',
        filled:
          dna.audience.ageMin != null ||
          dna.audience.ageMax != null ||
          dna.audience.interests.length > 0,
        required: true,
      },
      { key: 'colors', filled: !!colors.primary, required: true },
      {
        key: 'fonts',
        filled: !!fonts.headings || !!fonts.body,
        required: true,
      },
      { key: 'logo', filled: !!logos.primary, required: true },
      {
        key: 'products',
        filled: products.some((product) => product.active),
        required: false,
      },
    ];

    return {
      parts,
      complete: parts.every((part) => !part.required || part.filled),
    };
  }

  async saveBrandVoice(
    organizationId: string,
    userId: string,
    markdown: string
  ) {
    await this.assertCanEdit(organizationId, userId);
    const value = this.partValue(markdown);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        this.assertWithinCap(snapshot, { ...snapshot, brandVoiceMd: value });
        return this._brandHubRepository.saveBrandVoice(
          organizationId,
          userId,
          value,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  async saveAudience(
    organizationId: string,
    userId: string,
    body: BrandAudienceDto
  ) {
    await this.assertCanEdit(organizationId, userId);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => this.writeAudience(organizationId, body, tx)
    );

    return this.getBrandDna(organizationId);
  }

  // Saves only the Audience fields that are sent, merged inside the write lock
  // with the stored ones, and checked with the rules of BrandAudienceDto
  async saveAudienceFields(
    organizationId: string,
    userId: string,
    fields: Partial<BrandAudienceDto>
  ) {
    await this.assertCanEdit(organizationId, userId);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const stored = await this._brandHubRepository.getAudience(
          organizationId,
          tx
        );
        const body = plainToInstance(BrandAudienceDto, {
          ageMin: fields.ageMin !== undefined ? fields.ageMin : stored.ageMin,
          ageMax: fields.ageMax !== undefined ? fields.ageMax : stored.ageMax,
          interests: fields.interests ?? stored.interests,
        });
        const errors = shapeErrors(await validate(body));
        if (errors.length) {
          this.refuse(errors);
        }

        return this.writeAudience(organizationId, body, tx);
      }
    );

    return this.getBrandDna(organizationId);
  }

  // The write of an Audience, inside withOrgWriteLock: an interest repeated
  // with another case is kept once
  private writeAudience(
    organizationId: string,
    body: BrandAudienceDto,
    tx: Prisma.TransactionClient
  ) {
    const seen = new Set<string>();
    const interests = body.interests.filter((interest) => {
      const key = interest.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

    return this._brandHubRepository.saveAudience(
      organizationId,
      {
        ageMin: body.ageMin ?? null,
        ageMax: body.ageMax ?? null,
        interests,
      },
      tx
    );
  }

  async savePositioning(
    organizationId: string,
    userId: string,
    markdown: string
  ) {
    await this.assertCanEdit(organizationId, userId);
    const value = this.partValue(markdown);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        this.assertWithinCap(snapshot, { ...snapshot, positioningMd: value });
        return this._brandHubRepository.savePositioning(
          organizationId,
          userId,
          value,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  // The only place a svgToken is made: 32 random bytes, 43 base64url characters.
  // svg must come from acceptSvg, tx from withOrgWriteLock
  createSvgFile(
    organizationId: string,
    slot: BrandFileSlot,
    name: string,
    svg: string,
    tx: Prisma.TransactionClient,
    createdAt?: Date,
    productId?: string
  ) {
    return this._brandHubRepository.createSvgFile(
      organizationId,
      {
        slot,
        name,
        svgToken: randomBytes(32).toString('base64url'),
        svgContent: svg,
        createdAt,
        productId,
      },
      tx
    );
  }

  // A file part as an accepted SVG, or the reason it was refused
  private acceptPart(part: BrandFilePart): { svg: string } | { error: string } {
    const raster = RASTERS.find(({ test }) => test(part.buffer));
    if (raster) {
      return {
        error: `${part.originalname} is a ${raster.label}. This slot only accepts SVG files.`,
      };
    }

    return acceptSvg(part.buffer.toString('utf8'));
  }

  private refuse(errors: KitError[]): never {
    throw new HttpException(
      {
        message:
          errors.length === 1
            ? '1 thing needs fixing before you can save'
            : `${errors.length} things need fixing before you can save`,
        errors,
      },
      400
    );
  }

  // Every check of a Visual Identity save that needs no database, so a refused
  // kit never takes the write lock. Throws one 400 with every problem
  private async checkKit(
    kit: string | undefined,
    parts: BrandFilePart[]
  ): Promise<CheckedKit> {
    let raw: unknown;
    try {
      raw = typeof kit === 'string' ? JSON.parse(kit) : undefined;
    } catch (err) {
      raw = undefined;
    }

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      this.refuse([{ path: 'kit', message: 'Send the kit as a JSON object.' }]);
    }

    return this.checkKitObject(raw, parts);
  }

  // The checks of checkKit on a kit already parsed
  private async checkKitObject(
    raw: object,
    parts: BrandFilePart[]
  ): Promise<CheckedKit> {
    const dto = plainToInstance(VisualIdentityDto, raw, {
      enableImplicitConversion: false,
    });
    const errors = shapeErrors(
      await validate(dto, { skipMissingProperties: false })
    );
    const fail = (path: string, message: string) => {
      errors.push({ path, message });
    };

    const colors = {} as BrandVisualIdentity['colors'];
    for (const role of COLOR_ROLES) {
      const value = (dto.colors as any)?.[role];
      colors[role] = null;
      if (typeof value !== 'string' || value === '') {
        continue;
      }
      if (!HEX.test(value)) {
        fail(
          `colors.${role}`,
          'Use 6 characters, 0–9 and A–F. Example: #D82D7E'
        );
        continue;
      }
      colors[role] = value.toUpperCase();
    }

    const fonts = {} as BrandVisualIdentity['fonts'];
    for (const role of FONT_ROLES) {
      const font = (dto.fonts as any)?.[role];
      fonts[role] = null;
      // a wrong type is already a shape error
      if (
        !font ||
        typeof font !== 'object' ||
        (font.family != null && typeof font.family !== 'string') ||
        (font.weight != null && !Number.isInteger(font.weight))
      ) {
        continue;
      }

      const family: string | null = font.family || null;
      const weight: number | null = font.weight ?? null;
      const path = `fonts.${role}`;
      if (!family && weight === null) {
        continue;
      }

      const catalog = FONT_CATALOG.find((entry) => entry.family === family);
      if (!catalog) {
        fail(path, 'Choose a font from the list.');
      } else if (weight === null) {
        fail(path, `Choose a weight for the ${FONT_ROLE_LABELS[role]} font.`);
      } else if (!catalog.weights.includes(weight)) {
        fail(path, `${catalog.family} does not come in weight ${weight}.`);
      } else {
        fonts[role] = { family: catalog.family, weight };
      }
    }

    const elements = Array.isArray(dto.elements) ? dto.elements : [];
    const clear = Array.isArray(dto.clear)
      ? LOGO_KEYS.filter((key) => dto.clear!.includes(key))
      : [];

    // Part names are error paths: logos.{key} or elements.{index}
    const sent = new Set<string>();
    const logos: CheckedKit['logos'] = {};
    const elementSvgs = new Map<number, string>();
    for (const part of parts) {
      const [group, key, ...rest] = part.fieldname.split('.');
      const logo =
        group === 'logos' && !rest.length
          ? LOGO_KEYS.find((logoKey) => logoKey === key)
          : undefined;
      const index =
        group === 'elements' &&
        !rest.length &&
        /^(0|[1-9]\d*)$/.test(key || '') &&
        Number(key) < elements.length
          ? Number(key)
          : undefined;

      if (sent.has(part.fieldname) || (!logo && index === undefined)) {
        fail(part.fieldname, FOREIGN_PART);
        continue;
      }
      sent.add(part.fieldname);

      const accepted = this.acceptPart(part);
      if ('error' in accepted) {
        fail(part.fieldname, accepted.error);
        continue;
      }

      if (logo) {
        logos[logo] = {
          name: partName(part, `${logo}.svg`),
          svg: accepted.svg,
        };
      } else {
        elementSvgs.set(index!, accepted.svg);
      }
    }

    for (const key of clear) {
      if (sent.has(`logos.${key}`)) {
        fail(`logos.${key}`, 'Clear the slot or upload a file, not both.');
      }
    }

    if (elements.length > MAX_ELEMENTS) {
      fail('elements', `You can add at most ${MAX_ELEMENTS} Graphic Elements.`);
    }

    const keys = new Set<string>();
    const ids = new Set<string>();
    const checkedElements: CheckedKit['elements'] = [];
    elements.forEach((element, index) => {
      // a wrong type is already a shape error
      if (
        !element ||
        typeof element !== 'object' ||
        typeof element.name !== 'string' ||
        (element.id != null && typeof element.id !== 'string')
      ) {
        return;
      }

      const path = `elements.${index}`;
      const name = element.name.trim();
      if (!name) {
        fail(path, 'Give this element a name.');
      } else if ([...name].length > 100) {
        fail(path, 'Use at most 100 characters.');
      } else if (/[\r\n\u2028\u2029]/.test(name)) {
        fail(path, 'Use one line for the name.');
      } else if (keys.has(elementKey(name))) {
        fail(path, 'An element with this name already exists.');
      }
      keys.add(elementKey(name));

      const id = element.id || undefined;
      if (id && ids.has(id)) {
        fail(path, 'This element is listed twice.');
      } else if (!id && !sent.has(path)) {
        fail(path, 'Upload an SVG file for this element.');
      }
      if (id) {
        ids.add(id);
      }

      checkedElements.push({ id, name, svg: elementSvgs.get(index) });
    });

    const unique = errors.filter(
      (error, index) =>
        errors.findIndex(
          (other) =>
            other.path === error.path && other.message === error.message
        ) === index
    );
    if (unique.length) {
      this.refuse(unique);
    }

    const empty =
      COLOR_ROLES.every((role) => colors[role] === null) &&
      FONT_ROLES.every((role) => fonts[role] === null);

    return {
      visualIdentity: empty ? null : { colors, fonts },
      clear,
      logos,
      elements: checkedElements,
    };
  }

  // Saves the whole Visual Identity kit, all or nothing. kit is the JSON field
  // of the multipart request, parts its files
  async saveVisualIdentity(
    organizationId: string,
    userId: string,
    kit: string | undefined,
    parts: BrandFilePart[]
  ) {
    await this.assertCanEdit(organizationId, userId);
    const checked = await this.checkKit(kit, parts || []);

    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );

        const existing = new Map(
          snapshot.elements.map((element) => [element.id, element])
        );
        if (
          checked.elements.some(
            (element) => element.id && !existing.has(element.id)
          )
        ) {
          throw new HttpException('Graphic Element not found', 404);
        }

        const listed = new Map(
          checked.elements
            .filter((element) => element.id)
            .map((element) => [element.id as string, element])
        );
        const kept = snapshot.elements
          .filter(
            (element) => listed.has(element.id) && !listed.get(element.id)!.svg
          )
          .map((element) => ({
            ...element,
            name: listed.get(element.id)!.name,
          }));
        const added = checked.elements.filter((element) => element.svg);
        const logoKeys = Object.keys(checked.logos) as LogoKey[];

        const logos = { ...snapshot.logos };
        for (const key of checked.clear) {
          delete logos[key];
        }
        for (const key of logoKeys) {
          logos[key] = {
            id: '',
            name: checked.logos[key]!.name,
            svgToken: PLACEHOLDER_TOKEN,
          };
        }

        this.assertWithinCap(snapshot, {
          ...snapshot,
          visualIdentity: checked.visualIdentity,
          logos,
          elements: [
            ...kept,
            ...added.map((element) => ({
              id: '',
              name: element.name,
              svgToken: PLACEHOLDER_TOKEN,
            })),
          ],
        });

        await this._brandHubRepository.deleteFiles(
          organizationId,
          {
            ids: snapshot.elements
              .filter(
                (element) =>
                  !listed.has(element.id) || !!listed.get(element.id)!.svg
              )
              .map((element) => element.id),
            slots: [...checked.clear, ...logoKeys].map(
              (key) => LOGO_SLOTS[key]
            ),
          },
          tx
        );

        for (const element of kept) {
          if (element.name !== existing.get(element.id)!.name) {
            await this._brandHubRepository.renameElement(
              organizationId,
              element.id,
              element.name,
              tx
            );
          }
        }

        for (const key of logoKeys) {
          await this.createSvgFile(
            organizationId,
            LOGO_SLOTS[key],
            checked.logos[key]!.name,
            checked.logos[key]!.svg,
            tx
          );
        }

        // after every existing element, in request order
        const now = Date.now();
        for (const [index, element] of added.entries()) {
          await this.createSvgFile(
            organizationId,
            BrandFileSlot.ELEMENT,
            element.name,
            element.svg!,
            tx,
            new Date(now + index)
          );
        }

        return this._brandHubRepository.saveVisualIdentity(
          organizationId,
          userId,
          checked.visualIdentity,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  // Saves only the colors and fonts, merged inside the write lock with the
  // stored ones: a role left out keeps its value, null clears it. Checked as
  // saveVisualIdentity checks them; the logos and Graphic Elements are kept
  async saveColorsAndFonts(
    organizationId: string,
    userId: string,
    sent: {
      colors?: Partial<BrandVisualIdentity['colors']>;
      fonts?: Partial<BrandVisualIdentity['fonts']>;
    }
  ) {
    await this.assertCanEdit(organizationId, userId);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        const stored = snapshot.visualIdentity;
        const colors: Record<string, string | null | undefined> =
          sent.colors || {};
        const fonts: Record<string, unknown> = sent.fonts || {};
        // a kit without elements: this save never touches the files
        const { visualIdentity } = await this.checkKitObject(
          {
            colors: Object.fromEntries(
              COLOR_ROLES.map((role) => [
                role,
                colors[role] !== undefined
                  ? colors[role]
                  : stored?.colors[role] ?? null,
              ])
            ),
            fonts: Object.fromEntries(
              FONT_ROLES.map((role) => [
                role,
                fonts[role] !== undefined
                  ? fonts[role]
                  : stored?.fonts[role] ?? null,
              ])
            ),
            elements: [],
          },
          []
        );

        this.assertWithinCap(snapshot, { ...snapshot, visualIdentity });
        return this._brandHubRepository.saveVisualIdentity(
          organizationId,
          userId,
          visualIdentity,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  async getCommentReplies(organizationId: string): Promise<CommentReplyRules> {
    return (
      (await this._brandHubRepository.loadSnapshot(organizationId))
        .commentReplies ?? toCommentReplies(null)
    );
  }

  // Saves the comment reply rules, merged inside the write lock with the stored
  // ones: a field left out keeps its value, a list field replaces the list and
  // add/remove edit it. Handles and e-mails are stored lower-case, once each
  async saveCommentReplies(
    organizationId: string,
    userId: string,
    patch: CommentRepliesPatchDto
  ) {
    await this.assertCanEdit(organizationId, userId);

    const dto = plainToInstance(CommentRepliesPatchDto, patch);
    const errors = shapeErrors(await validate(dto));
    if (errors.length) {
      this.refuse(errors);
    }

    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        const stored = snapshot.commentReplies ?? toCommentReplies(null);
        const rules: CommentReplyRules = {
          autoReply: dto.autoReply ?? stored.autoReply,
          scope: dto.scope ?? stored.scope,
          instructionsMd: dto.instructionsMd ?? stored.instructionsMd,
          skipTones: dto.skipTones ?? stored.skipTones,
          blockedHandles: mergeBlockList(
            dto.blockedHandles,
            stored.blockedHandles,
            dto.addBlockedHandles,
            dto.removeBlockedHandles,
            normalizeHandle
          ),
          blockedEmails: mergeBlockList(
            dto.blockedEmails,
            stored.blockedEmails,
            dto.addBlockedEmails,
            dto.removeBlockedEmails,
            normalizeEmail
          ),
        };

        const tooMany = (['blockedHandles', 'blockedEmails'] as const).filter(
          (key) => rules[key].length > MAX_BLOCKED_ENTRIES
        );
        if (tooMany.length) {
          this.refuse(
            tooMany.map((path) => ({
              path,
              message: `Use at most ${MAX_BLOCKED_ENTRIES} entries.`,
            }))
          );
        }

        this.assertWithinCap(snapshot, { ...snapshot, commentReplies: rules });
        return this._brandHubRepository.saveCommentReplies(
          organizationId,
          userId,
          rules,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  private toProduct(row: ProductRow) {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      valueProposition: row.valuePropositionMd,
      landingUrl: row.landingUrl,
      active: row.active,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      updatedBy: this.displayName(row.updatedBy),
      assets: row.files.map((file) => ({
        id: file.id,
        kind: assetKind(file.slot),
        name: file.name,
        contentType: file.contentType,
        url: assetUrl(file),
      })),
    };
  }

  // The snapshot with the Active Products replaced, in the export order
  private withProducts(
    snapshot: BrandSnapshot,
    products: BrandSnapshotProduct[]
  ): BrandSnapshot {
    return { ...snapshot, products: [...products].sort(byCreatedAt) };
  }

  private productFields(body: ProductDto) {
    return {
      name: body.name,
      description: body.description ?? '',
      valuePropositionMd: body.valueProposition,
      landingUrl: body.landingUrl,
    };
  }

  // No DB unique backs the name, so every Product write must go through
  // withOrgWriteLock for this check to hold. Compared in code, not with a
  // Prisma insensitive filter, which runs as ILIKE where _ and % match anything
  private async assertUniqueName(
    organizationId: string,
    name: string,
    exceptId: string | undefined,
    tx: Prisma.TransactionClient
  ) {
    const names = await this._brandHubRepository.getProductNames(
      organizationId,
      exceptId,
      tx
    );
    const key = name.toLowerCase();
    if (names.some((product) => product.name.toLowerCase() === key)) {
      this.refuse([
        { path: 'name', message: 'A product with this name already exists.' },
      ]);
    }
  }

  private async loadProduct(
    organizationId: string,
    id: string,
    tx: Prisma.TransactionClient
  ) {
    const product = await this._brandHubRepository.findProduct(
      organizationId,
      id,
      tx
    );
    if (!product) {
      throw new HttpException('Product not found', 404);
    }

    return product;
  }

  private async getProduct(organizationId: string, id: string) {
    const product = await this._brandHubRepository.getProduct(
      organizationId,
      id
    );
    if (!product) {
      throw new HttpException('Product not found', 404);
    }

    return this.toProduct(product);
  }

  async getProducts(organizationId: string) {
    const products = await this._brandHubRepository.getProducts(organizationId);
    return products.map((product) => this.toProduct(product));
  }

  async createProduct(
    organizationId: string,
    userId: string,
    body: CreateProductDto
  ) {
    await this.assertCanEdit(organizationId, userId);
    const fields = this.productFields(body);
    const active = body.active ?? true;

    const { id } = await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );

        if (
          (await this._brandHubRepository.countProducts(organizationId, tx)) >=
          MAX_PRODUCTS
        ) {
          throw new HttpException(
            `You can have at most ${MAX_PRODUCTS} products.`,
            400
          );
        }

        await this.assertUniqueName(organizationId, fields.name, undefined, tx);

        if (active) {
          this.assertWithinCap(
            snapshot,
            this.withProducts(snapshot, [
              ...snapshot.products,
              { id: '', ...fields, createdAt: new Date(), assets: [] },
            ])
          );
        }

        return this._brandHubRepository.createProduct(
          organizationId,
          userId,
          { ...fields, active },
          tx
        );
      }
    );

    return this.getProduct(organizationId, id);
  }

  // Changes the name, description and Value Proposition, never active
  async updateProduct(
    organizationId: string,
    userId: string,
    id: string,
    body: ProductDto
  ) {
    await this.assertCanEdit(organizationId, userId);
    const fields = this.productFields(body);

    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        const product = await this.loadProduct(organizationId, id, tx);
        await this.assertUniqueName(organizationId, fields.name, id, tx);

        if (product.active) {
          this.assertWithinCap(
            snapshot,
            this.withProducts(snapshot, [
              ...snapshot.products.filter((item) => item.id !== id),
              {
                id,
                ...fields,
                createdAt: product.createdAt,
                assets: product.assets,
              },
            ])
          );
        }

        return this._brandHubRepository.updateProduct(
          organizationId,
          userId,
          id,
          fields,
          tx
        );
      }
    );

    return this.getProduct(organizationId, id);
  }

  async setProductActive(
    organizationId: string,
    userId: string,
    id: string,
    active: boolean
  ) {
    await this.assertCanEdit(organizationId, userId);

    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        const product = await this.loadProduct(organizationId, id, tx);
        const others = snapshot.products.filter((item) => item.id !== id);

        this.assertWithinCap(
          snapshot,
          this.withProducts(
            snapshot,
            active
              ? [
                  ...others,
                  {
                    id,
                    name: product.name,
                    description: product.description,
                    valuePropositionMd: product.valuePropositionMd,
                    createdAt: product.createdAt,
                    assets: product.assets,
                  },
                ]
              : others
          )
        );

        return this._brandHubRepository.setProductActive(
          organizationId,
          userId,
          id,
          active,
          tx
        );
      }
    );

    return this.getProduct(organizationId, id);
  }

  // Soft delete: the Product leaves every list and the export at once, its
  // files are hard-deleted with it and its rasters removed after commit
  async deleteProduct(organizationId: string, userId: string, id: string) {
    await this.assertCanEdit(organizationId, userId);

    const rasters = await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        await this.loadProduct(organizationId, id, tx);
        this.assertWithinCap(
          snapshot,
          this.withProducts(
            snapshot,
            snapshot.products.filter((item) => item.id !== id)
          )
        );

        const paths = await this._brandHubRepository.getProductRasterPaths(
          organizationId,
          id,
          tx
        );
        await this._brandHubRepository.deleteProductFiles(
          organizationId,
          id,
          tx
        );
        await this._brandHubRepository.softDeleteProduct(
          organizationId,
          userId,
          id,
          tx
        );

        return paths;
      }
    );

    await this.removeRasters(organizationId, id, 'delete product', rasters);
    return { id };
  }

  // Account deletion: hard-deletes the Organization's Brand DNA, Products,
  // files and editor grants, then removes its rasters after commit. Called
  // from UsersService.deleteAccount, so it never throws: a failure is logged
  // and the account deletion goes on
  async purgeOrganization(organizationId: string) {
    let purged: PurgedOrganization;
    try {
      purged = await this._brandHubRepository.withOrgWriteLock(
        organizationId,
        (tx) => this._brandHubRepository.purgeOrganization(organizationId, tx)
      );
    } catch (err) {
      console.error(
        `Brand Hub could not purge the organization (organization ${organizationId}, purge organization):`,
        (err as Error)?.message
      );
      return;
    }

    await this.removeRasters(
      organizationId,
      null,
      'purge organization',
      purged.paths
    );
    this._logger.log(
      `Brand Hub purged (organization ${organizationId}): ${purged.files} files, ${purged.products} products, ${purged.grants} grants, ${purged.paths.length} rasters`
    );
  }

  // Removes rasters from the upload provider, 10 at a time: a purge can hold
  // 50 Products x 20 assets. A failure is only logged, with ids and the
  // action, never the file
  private async removeRasters(
    organizationId: string,
    productId: string | null,
    action: string,
    paths: string[]
  ) {
    for (const batch of chunk(paths, 10)) {
      await Promise.all(
        batch.map(async (path) => {
          try {
            await this.storage.removeFile(path);
          } catch (err) {
            console.error(
              productId
                ? `Brand Hub could not remove a product file (organization ${organizationId}, product ${productId}, ${action}):`
                : `Brand Hub could not remove a file (organization ${organizationId}, ${action}):`,
              (err as Error)?.message
            );
          }
        })
      );
    }
  }

  // A Product asset part checked without the database. A raster is uploaded
  // here, before the write lock
  private async checkAsset(
    organizationId: string,
    productId: string,
    part: BrandFilePart
  ): Promise<CheckedAsset> {
    const kind = ASSET_KINDS.find((item) => item === part.fieldname) || null;
    const name = partName(part, kind || 'asset');
    if (!kind) {
      return { name, kind, error: ASSET_ERRORS.kind };
    }

    const raster = RASTERS.find(({ test }) => test(part.buffer));
    if (raster?.productAsset) {
      if (part.buffer.length > ASSET_MAX_BYTES) {
        return { name, kind, error: ASSET_ERRORS.size(part.buffer.length) };
      }

      // the provider sniffs the bytes again: what it would refuse or read as
      // another type (APNG, a truncated file) is refused here, never retried.
      // A sniff that throws is a refusal too, so it never fails the other
      // parts of the request after their rasters were uploaded
      const detected: { mime: string } | undefined = await fileTypeFromBuffer(
        part.buffer
      ).catch((): undefined => undefined);
      if (detected?.mime !== raster.contentType) {
        return { name, kind, error: ASSET_ERRORS.type };
      }

      try {
        const uploaded = await this.storage.uploadFile({
          buffer: part.buffer,
          mimetype: raster.contentType,
          size: part.buffer.length,
          path: '',
          fieldname: '',
          destination: '',
          stream: new Readable(),
          filename: '',
          originalname: '',
          encoding: '',
        });
        return {
          name,
          kind,
          contentType: raster.contentType,
          path: uploaded.path,
        };
      } catch (err) {
        console.error(
          `Brand Hub could not upload a product file (organization ${organizationId}, product ${productId}, upload assets):`,
          (err as Error)?.message
        );
        return { name, kind, error: ASSET_ERRORS.upload };
      }
    }

    const text = raster ? '' : part.buffer.toString('utf8');
    if (!/<svg/i.test(text)) {
      return { name, kind, error: ASSET_ERRORS.type };
    }

    const accepted = acceptSvg(text);
    return 'error' in accepted
      ? { name, kind, error: accepted.error }
      : { name, kind, svg: accepted.svg };
  }

  // Adds assets to a Product, each part on its own: the response lists, in
  // request order, the id and URL of a stored file or its error. The part's
  // field name is its kind
  async addProductAssets(
    organizationId: string,
    userId: string,
    id: string,
    parts: BrandFilePart[]
  ) {
    await this.assertCanEdit(organizationId, userId);
    await this.getProduct(organizationId, id);
    if (!parts?.length) {
      throw new HttpException('Choose at least one file.', 400);
    }

    const checked = await Promise.all(
      parts.map((part) => this.checkAsset(organizationId, id, part))
    );
    const uploaded = checked.flatMap((asset) =>
      'path' in asset ? [asset.path] : []
    );

    let saved: SavedAssets;
    try {
      saved = await this._brandHubRepository.withOrgWriteLock(
        organizationId,
        (tx) => this.saveAssets(organizationId, userId, id, checked, tx)
      );
    } catch (err) {
      await this.removeRasters(organizationId, id, 'upload assets', uploaded);
      throw err;
    }

    await this.removeRasters(
      organizationId,
      id,
      'upload assets',
      checked.flatMap((asset, index) =>
        'path' in asset && saved.overLimit.includes(index) ? [asset.path] : []
      )
    );

    return {
      files: checked.map((asset, index) => {
        const { name, kind } = asset;
        if ('error' in asset) {
          return { name, kind, error: asset.error };
        }
        if (saved.overLimit.includes(index)) {
          return { name, kind, error: ASSET_ERRORS.limit };
        }
        return { name, kind, ...saved.created.get(index)! };
      }),
    };
  }

  // The write of addProductAssets, inside withOrgWriteLock. Returns what it
  // decided instead of changing checked, so a retried transaction starts over
  private async saveAssets(
    organizationId: string,
    userId: string,
    id: string,
    checked: CheckedAsset[],
    tx: Prisma.TransactionClient
  ): Promise<SavedAssets> {
    const snapshot = await this._brandHubRepository.loadSnapshot(
      organizationId,
      tx
    );
    const product = await this.loadProduct(organizationId, id, tx);
    let room =
      MAX_ASSETS -
      (await this._brandHubRepository.countProductFiles(
        organizationId,
        id,
        tx
      ));

    const accepted: number[] = [];
    const overLimit: number[] = [];
    checked.forEach((asset, index) => {
      if ('error' in asset) {
        return;
      }
      if (room <= 0) {
        overLimit.push(index);
        return;
      }
      room--;
      accepted.push(index);
    });

    if (product.active && accepted.length) {
      this.assertWithinCap(
        snapshot,
        this.withProducts(snapshot, [
          ...snapshot.products.filter((item) => item.id !== id),
          {
            id,
            name: product.name,
            description: product.description,
            valuePropositionMd: product.valuePropositionMd,
            createdAt: product.createdAt,
            assets: [
              ...product.assets,
              ...accepted.map((index): BrandSnapshotAsset => {
                const asset = checked[index];
                return {
                  kind: asset.kind!,
                  svgToken: 'svg' in asset ? PLACEHOLDER_TOKEN : null,
                  publicUrl: 'path' in asset ? asset.path : null,
                };
              }),
            ],
          },
        ])
      );
    }

    // after every existing asset, in request order
    const created: SavedAssets['created'] = new Map();
    const now = Date.now();
    for (const [order, index] of accepted.entries()) {
      const asset = checked[index];
      const slot = ASSET_SLOTS[asset.kind!];
      const createdAt = new Date(now + order);
      if ('svg' in asset) {
        const file = await this.createSvgFile(
          organizationId,
          slot,
          asset.name,
          asset.svg,
          tx,
          createdAt,
          id
        );
        created.set(index, {
          id: file.id,
          url: brandFileUrl(file.svgToken as string),
        });
      } else if ('path' in asset) {
        const file = await this._brandHubRepository.createRasterFile(
          organizationId,
          {
            productId: id,
            slot,
            name: asset.name,
            contentType: asset.contentType,
            storagePath: asset.path,
            publicUrl: asset.path,
            createdAt,
          },
          tx
        );
        created.set(index, { id: file.id, url: asset.path });
      }
    }

    if (accepted.length) {
      await this._brandHubRepository.touchProduct(
        organizationId,
        userId,
        id,
        tx
      );
    }

    return { created, overLimit };
  }

  // Hard-deletes one asset of a Product: an SVG URL serves 404 at once, a
  // raster is removed from the provider after commit
  async removeProductAsset(
    organizationId: string,
    userId: string,
    id: string,
    fileId: string
  ) {
    await this.assertCanEdit(organizationId, userId);

    const file = await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        const snapshot = await this._brandHubRepository.loadSnapshot(
          organizationId,
          tx
        );
        const product = await this.loadProduct(organizationId, id, tx);
        const file = await this._brandHubRepository.findProductFile(
          organizationId,
          id,
          fileId,
          tx
        );
        if (!file) {
          throw new HttpException('Asset not found', 404);
        }

        if (product.active) {
          this.assertWithinCap(
            snapshot,
            this.withProducts(snapshot, [
              ...snapshot.products.filter((item) => item.id !== id),
              {
                id,
                name: product.name,
                description: product.description,
                valuePropositionMd: product.valuePropositionMd,
                createdAt: product.createdAt,
                assets: product.assets.filter((asset) => asset.id !== fileId),
              },
            ])
          );
        }

        await this._brandHubRepository.deleteProductFile(
          organizationId,
          id,
          fileId,
          tx
        );
        await this._brandHubRepository.touchProduct(
          organizationId,
          userId,
          id,
          tx
        );

        return file;
      }
    );

    if (file.storagePath) {
      await this.removeRasters(organizationId, id, 'remove asset', [
        file.storagePath,
      ]);
    }

    return { id: fileId };
  }

  // The stored SVG of the public file route, or null when there is nothing to
  // serve: unknown token, deleted Organization or a file that is not an SVG
  async getSvgFile(token: string) {
    const file = await this._brandHubRepository.findFileByToken(token);
    if (file?.contentType !== 'image/svg+xml' || file.svgContent === null) {
      return null;
    }

    return file.svgContent;
  }
}
