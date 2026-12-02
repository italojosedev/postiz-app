import { HttpException, Injectable } from '@nestjs/common';
import { BrandFileSlot, Prisma, Role } from '@prisma/client';
import { randomBytes } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import {
  BrandContextService,
  brandFileUrl,
  EXPORT_CAP,
  exportBodySize,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import {
  BrandSnapshot,
  BrandSnapshotProduct,
  BrandVisualIdentity,
  LOGO_SLOTS,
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
  CreateProductDto,
  MAX_PRODUCTS,
  ProductDto,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
import { acceptSvg } from '@gitroom/helpers/utils/accept.svg';

type Saver = { name: string | null; lastName: string | null } | null;

// A multipart file part of PUT /brand-hub/visual-identity, as multer gives it
export type BrandFilePart = Pick<
  Express.Multer.File,
  'fieldname' | 'originalname' | 'buffer'
>;

interface KitError {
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

// Bitmaps get their own message instead of the acceptSvg one
const RASTERS: { label: string; test: (bytes: Buffer) => boolean }[] = [
  {
    label: 'PNG',
    test: (bytes) =>
      bytes[0] === 0x89 && bytes.toString('latin1', 1, 4) === 'PNG',
  },
  {
    label: 'JPG',
    test: (bytes) =>
      bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  {
    label: 'WebP',
    test: (bytes) =>
      bytes.toString('latin1', 0, 4) === 'RIFF' &&
      bytes.toString('latin1', 8, 12) === 'WEBP',
  },
  {
    label: 'GIF',
    test: (bytes) => bytes.toString('latin1', 0, 4) === 'GIF8',
  },
];

type ProductRow = {
  id: string;
  name: string;
  description: string;
  valuePropositionMd: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: Saver;
};

// The export order of Products: createdAt, then id
const byCreatedAt = (a: BrandSnapshotProduct, b: BrandSnapshotProduct) =>
  a.createdAt.getTime() - b.createdAt.getTime() ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// class-validator errors with their full property path, like colors.primary
const shapeErrors = (errors: ValidationError[], parent = ''): KitError[] =>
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
  constructor(
    private _brandHubRepository: BrandHubRepository,
    private _brandContextService: BrandContextService
  ) {}

  private async canEdit(organizationId: string, userId: string) {
    const membership = await this._brandHubRepository.getMembership(
      organizationId,
      userId
    );

    return (
      !!membership &&
      !membership.disabled &&
      (membership.role === Role.ADMIN || membership.role === Role.SUPERADMIN)
    );
  }

  // The only check of who can change the Brand Hub of an organization
  async assertCanEdit(organizationId: string, userId: string) {
    if (!(await this.canEdit(organizationId, userId))) {
      throw new HttpException('Forbidden', 403);
    }
  }

  async getPermissions(organizationId: string, userId: string) {
    const canEdit = await this.canEdit(organizationId, userId);
    return { canEdit, canManageEditors: canEdit };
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
    createdAt?: Date
  ) {
    return this._brandHubRepository.createSvgFile(
      organizationId,
      {
        slot,
        name,
        svgToken: randomBytes(32).toString('base64url'),
        svgContent: svg,
        createdAt,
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
        // the file name is only shown back, on one line and at most 100
        // characters like an element name
        const name =
          [...(part.originalname || '').replace(/\s+/g, ' ').trim()]
            .slice(0, 100)
            .join('') || `${logo}.svg`;
        logos[logo] = { name, svg: accepted.svg };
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

  private toProduct(row: ProductRow) {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      valueProposition: row.valuePropositionMd,
      active: row.active,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      updatedBy: this.displayName(row.updatedBy),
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
              { id: '', ...fields, createdAt: new Date() },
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
              { id, ...fields, createdAt: product.createdAt },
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

  // Soft delete: the Product leaves every list and the export at once
  async deleteProduct(organizationId: string, userId: string, id: string) {
    await this.assertCanEdit(organizationId, userId);

    return this._brandHubRepository.withOrgWriteLock(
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

        return this._brandHubRepository.softDeleteProduct(
          organizationId,
          userId,
          id,
          tx
        );
      }
    );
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
