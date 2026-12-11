import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { BrandFileSlot, Prisma, Role } from '@prisma/client';
import {
  assetKind,
  BrandSnapshot,
  BrandVisualIdentity,
  LOGO_SLOTS,
  PRODUCT_ASSET_SLOTS,
  toCommentReplies,
  toVisualIdentity,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';
import { CommentReplyRules } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import {
  LOGO_KEYS,
  LogoKey,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';

const saverSelect = { select: { name: true, lastName: true } };

// One Brand Editor grant: the USER Role or one member, never both
export type EditorGrant = { role: typeof Role.USER } | { userId: string };

const productOrder = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

// The asset files of a Product, in upload order, only of this Organization
const productFiles = <T extends Prisma.BrandFileSelect>(
  organizationId: string,
  select: T
) => ({
  where: { organizationId, slot: { in: PRODUCT_ASSET_SLOTS } },
  select,
  orderBy: productOrder,
});

// What GET /brand-hub/products shows of a Product
const productSelect = (organizationId: string) => ({
  id: true,
  name: true,
  description: true,
  valuePropositionMd: true,
  landingUrl: true,
  active: true,
  createdAt: true,
  updatedAt: true,
  updatedBy: saverSelect,
  files: productFiles(organizationId, {
    id: true,
    slot: true,
    name: true,
    contentType: true,
    svgToken: true,
    publicUrl: true,
  }),
});

// The assets of a Product as the snapshot holds them
const toAssets = <
  T extends {
    slot: BrandFileSlot;
    svgToken: string | null;
    publicUrl: string | null;
  }
>(
  files: T[]
) => files.map(({ slot, ...file }) => ({ ...file, kind: assetKind(slot) }));

export interface ProductFields {
  name: string;
  description: string;
  valuePropositionMd: string;
  // undefined leaves the stored page as it is
  landingUrl?: string | null;
}

const VISUAL_IDENTITY_SLOTS = [
  ...Object.values(LOGO_SLOTS),
  BrandFileSlot.ELEMENT,
];

// Logo Slots and Graphic Elements in createdAt, id order: a slot holding more
// than one row shows the newest
const toKitFiles = <T extends { slot: BrandFileSlot }>(files: T[]) => {
  const logos: Partial<Record<LogoKey, T>> = {};
  const elements: T[] = [];
  for (const file of files) {
    if (file.slot === BrandFileSlot.ELEMENT) {
      elements.push(file);
      continue;
    }
    const key = LOGO_KEYS.find((logo) => LOGO_SLOTS[logo] === file.slot);
    if (key) {
      logos[key] = file;
    }
  }
  return { logos, elements };
};

@Injectable()
export class BrandHubRepository {
  constructor(
    private _brandDna: PrismaRepository<'brandDna'>,
    private _brandEditorGrant: PrismaRepository<'brandEditorGrant'>,
    private _brandFile: PrismaRepository<'brandFile'>,
    private _organization: PrismaRepository<'organization'>,
    private _product: PrismaRepository<'product'>,
    private _userOrganization: PrismaRepository<'userOrganization'>,
    private _transaction: PrismaTransaction
  ) {}

  // The only way to write the Brand DNA of an organization: the row is created on
  // the first save, and the revision bump takes its row lock, so concurrent writes
  // of the same organization run one after the other. Two first saves can still
  // race on the insert, the loser gets P2002 and its rolled back transaction is
  // retried once, when the row exists
  async withOrgWriteLock<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>
  ): Promise<T> {
    try {
      return await this.runWriteLock(organizationId, fn);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return this.runWriteLock(organizationId, fn);
      }
      throw err;
    }
  }

  private runWriteLock<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      await tx.brandDna.upsert({
        where: { organizationId },
        create: { organizationId },
        update: {},
        select: { id: true },
      });

      await tx.brandDna.update({
        where: { organizationId },
        data: { revision: { increment: 1 } },
        select: { id: true },
      });

      return fn(tx);
    });
  }

  // The only builder of a BrandSnapshot. Pass tx inside withOrgWriteLock to read
  // what the locked transaction sees
  async loadSnapshot(
    organizationId: string,
    tx?: Prisma.TransactionClient
  ): Promise<BrandSnapshot> {
    const organization = await (
      tx || this._organization.model
    ).organization.findUnique({
      where: { id: organizationId },
      select: { name: true },
    });

    const brandDna = await (tx || this._brandDna.model).brandDna.findUnique({
      where: { organizationId },
      select: {
        brandVoiceMd: true,
        positioningMd: true,
        visualIdentity: true,
        commentReplies: true,
      },
    });

    const files = await (tx || this._brandFile.model).brandFile.findMany({
      where: {
        organizationId,
        slot: { in: VISUAL_IDENTITY_SLOTS },
        svgToken: { not: null },
      },
      select: { id: true, slot: true, name: true, svgToken: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    const products = await (tx || this._product.model).product.findMany({
      where: { organizationId, active: true, deletedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        valuePropositionMd: true,
        createdAt: true,
        files: productFiles(organizationId, {
          slot: true,
          svgToken: true,
          publicUrl: true,
        }),
      },
      orderBy: productOrder,
    });

    const kit = toKitFiles(
      files.map((file) => ({ ...file, svgToken: file.svgToken as string }))
    );

    return {
      organizationName: organization?.name ?? '',
      brandVoiceMd: brandDna?.brandVoiceMd ?? null,
      positioningMd: brandDna?.positioningMd ?? null,
      visualIdentity: toVisualIdentity(brandDna?.visualIdentity),
      commentReplies: brandDna?.commentReplies
        ? toCommentReplies(brandDna.commentReplies)
        : null,
      logos: Object.fromEntries(
        Object.entries(kit.logos).map(([key, { id, name, svgToken }]) => [
          key,
          { id, name, svgToken },
        ])
      ),
      elements: kit.elements.map(({ id, name, svgToken }) => ({
        id,
        name,
        svgToken,
      })),
      products: products.map(({ files, ...product }) => ({
        ...product,
        assets: toAssets(files),
      })),
    };
  }

  // Which brand version an Agent run injected: when each part was saved and
  // the Active Products with their last change. Never the content
  async loadBrandVersion(organizationId: string) {
    const brandDna = await this._brandDna.model.brandDna.findUnique({
      where: { organizationId },
      select: {
        brandVoiceUpdatedAt: true,
        positioningUpdatedAt: true,
        visualIdentityUpdatedAt: true,
      },
    });

    const products = await this._product.model.product.findMany({
      where: { organizationId, active: true, deletedAt: null },
      select: { id: true, updatedAt: true },
      orderBy: productOrder,
    });

    return {
      brandVoiceUpdatedAt: brandDna?.brandVoiceUpdatedAt ?? null,
      positioningUpdatedAt: brandDna?.positioningUpdatedAt ?? null,
      visualIdentityUpdatedAt: brandDna?.visualIdentityUpdatedAt ?? null,
      products,
    };
  }

  getBrandDna(organizationId: string) {
    return this._brandDna.model.brandDna.findUnique({
      where: { organizationId },
      select: {
        brandVoiceMd: true,
        brandVoiceUpdatedAt: true,
        brandVoiceUpdatedBy: saverSelect,
        positioningMd: true,
        positioningUpdatedAt: true,
        positioningUpdatedBy: saverSelect,
        visualIdentity: true,
        visualIdentityUpdatedAt: true,
        visualIdentityUpdatedBy: saverSelect,
        commentReplies: true,
        commentRepliesUpdatedAt: true,
        commentRepliesUpdatedBy: saverSelect,
        audienceAgeMin: true,
        audienceAgeMax: true,
        audienceInterests: true,
      },
    });
  }

  // The Logo Slots and Graphic Elements of GET /brand-hub. svgContent is read
  // only to give the size of each file
  async getVisualIdentityFiles(organizationId: string) {
    const files = await this._brandFile.model.brandFile.findMany({
      where: {
        organizationId,
        slot: { in: VISUAL_IDENTITY_SLOTS },
        svgToken: { not: null },
      },
      select: {
        id: true,
        slot: true,
        name: true,
        svgToken: true,
        svgContent: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return toKitFiles(files);
  }

  saveBrandVoice(
    organizationId: string,
    userId: string,
    markdown: string | null,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        brandVoiceMd: markdown,
        brandVoiceUpdatedAt: new Date(),
        brandVoiceUpdatedById: userId,
      },
      select: { id: true },
    });
  }

  // The Audience as the locked transaction sees it
  async getAudience(organizationId: string, tx: Prisma.TransactionClient) {
    const brandDna = await tx.brandDna.findUnique({
      where: { organizationId },
      select: {
        audienceAgeMin: true,
        audienceAgeMax: true,
        audienceInterests: true,
      },
    });

    return {
      ageMin: brandDna?.audienceAgeMin ?? null,
      ageMax: brandDna?.audienceAgeMax ?? null,
      interests: brandDna?.audienceInterests ?? [],
    };
  }

  saveAudience(
    organizationId: string,
    audience: {
      ageMin: number | null;
      ageMax: number | null;
      interests: string[];
    },
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        audienceAgeMin: audience.ageMin,
        audienceAgeMax: audience.ageMax,
        audienceInterests: audience.interests,
      },
      select: { id: true },
    });
  }

  savePositioning(
    organizationId: string,
    userId: string,
    markdown: string | null,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        positioningMd: markdown,
        positioningUpdatedAt: new Date(),
        positioningUpdatedById: userId,
      },
      select: { id: true },
    });
  }

  // Stores the colors and fonts of the kit, null when every role is empty.
  // Logos and elements live only in BrandFile
  saveVisualIdentity(
    organizationId: string,
    userId: string,
    visualIdentity: BrandVisualIdentity | null,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        visualIdentity: visualIdentity
          ? { v: 1, ...visualIdentity }
          : Prisma.DbNull,
        visualIdentityUpdatedAt: new Date(),
        visualIdentityUpdatedById: userId,
      },
      select: { id: true },
    });
  }

  // Stores the comment reply rules with their version
  saveCommentReplies(
    organizationId: string,
    userId: string,
    rules: CommentReplyRules,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        commentReplies: { v: 1, ...rules },
        commentRepliesUpdatedAt: new Date(),
        commentRepliesUpdatedById: userId,
      },
      select: { id: true },
    });
  }

  // Hard-deletes the files by id and every file of the slots, only of this
  // Organization: a deleted token serves 404 at once
  deleteFiles(
    organizationId: string,
    files: { ids: string[]; slots: BrandFileSlot[] },
    tx: Prisma.TransactionClient
  ) {
    if (!files.ids.length && !files.slots.length) {
      return Promise.resolve({ count: 0 });
    }

    return tx.brandFile.deleteMany({
      where: {
        organizationId,
        OR: [{ id: { in: files.ids } }, { slot: { in: files.slots } }],
      },
    });
  }

  renameElement(
    organizationId: string,
    id: string,
    name: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.updateMany({
      where: { id, organizationId, slot: BrandFileSlot.ELEMENT },
      data: { name },
    });
  }

  // The only method without an organizationId: the token is the credential of
  // the public file route, and a deleted Organization serves nothing
  findFileByToken(token: string) {
    return this._brandFile.model.brandFile.findFirst({
      where: { svgToken: token, organization: { deletedAt: null } },
      select: { svgContent: true, contentType: true },
    });
  }

  createSvgFile(
    organizationId: string,
    file: {
      slot: BrandFileSlot;
      name: string;
      svgToken: string;
      svgContent: string;
      createdAt?: Date;
      productId?: string;
    },
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.create({
      data: {
        organizationId,
        ...(file.productId ? { productId: file.productId } : {}),
        slot: file.slot,
        name: file.name,
        contentType: 'image/svg+xml',
        svgToken: file.svgToken,
        svgContent: file.svgContent,
        ...(file.createdAt ? { createdAt: file.createdAt } : {}),
      },
      select: { id: true, svgToken: true },
    });
  }

  // A PNG, JPG or WebP Product asset, already in the upload provider
  createRasterFile(
    organizationId: string,
    file: {
      productId: string;
      slot: BrandFileSlot;
      name: string;
      contentType: string;
      storagePath: string;
      publicUrl: string;
      createdAt: Date;
    },
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.create({
      data: { organizationId, ...file },
      select: { id: true },
    });
  }

  countProductFiles(
    organizationId: string,
    productId: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.count({ where: { organizationId, productId } });
  }

  findProductFile(
    organizationId: string,
    productId: string,
    id: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.findFirst({
      where: { id, organizationId, productId },
      select: { id: true, storagePath: true },
    });
  }

  deleteProductFile(
    organizationId: string,
    productId: string,
    id: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.deleteMany({
      where: { id, organizationId, productId },
    });
  }

  // The provider paths of a Product's rasters, to remove after commit
  async getProductRasterPaths(
    organizationId: string,
    productId: string,
    tx: Prisma.TransactionClient
  ) {
    const files = await tx.brandFile.findMany({
      where: { organizationId, productId, storagePath: { not: null } },
      select: { storagePath: true },
    });

    return files.map((file) => file.storagePath as string);
  }

  // Hard-deletes every file of a Product: its SVG tokens serve 404 at once
  deleteProductFiles(
    organizationId: string,
    productId: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.deleteMany({ where: { organizationId, productId } });
  }

  // Hard-deletes every Brand Hub row of a deleted Organization, files before
  // Products (BrandFile.product is Restrict), and returns the raster paths to
  // remove from the upload provider after commit
  async purgeOrganization(
    organizationId: string,
    tx: Prisma.TransactionClient
  ) {
    const rasters = await tx.brandFile.findMany({
      where: { organizationId, storagePath: { not: null } },
      select: { storagePath: true },
    });
    const files = await tx.brandFile.deleteMany({ where: { organizationId } });
    const products = await tx.product.deleteMany({
      where: { organizationId },
    });
    const grants = await tx.brandEditorGrant.deleteMany({
      where: { organizationId },
    });
    await tx.brandDna.deleteMany({ where: { organizationId } });

    return {
      paths: rasters.map((file) => file.storagePath as string),
      files: files.count,
      products: products.count,
      grants: grants.count,
    };
  }

  // Non-deleted Products, Active or not, in the export order
  getProducts(organizationId: string) {
    return this._product.model.product.findMany({
      where: { organizationId, deletedAt: null },
      select: productSelect(organizationId),
      orderBy: productOrder,
    });
  }

  getProduct(organizationId: string, id: string) {
    return this._product.model.product.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: productSelect(organizationId),
    });
  }

  // A Product as the write lock sees it, to apply a change to the snapshot
  async findProduct(
    organizationId: string,
    id: string,
    tx: Prisma.TransactionClient
  ) {
    const product = await tx.product.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        valuePropositionMd: true,
        active: true,
        createdAt: true,
        files: productFiles(organizationId, {
          id: true,
          slot: true,
          svgToken: true,
          publicUrl: true,
        }),
      },
    });

    if (!product) {
      return null;
    }

    const { files, ...fields } = product;
    return { ...fields, assets: toAssets(files) };
  }

  countProducts(organizationId: string, tx: Prisma.TransactionClient) {
    return tx.product.count({ where: { organizationId, deletedAt: null } });
  }

  // The names of the non-deleted Products, for the duplicate name check
  getProductNames(
    organizationId: string,
    exceptId: string | undefined,
    tx: Prisma.TransactionClient
  ) {
    return tx.product.findMany({
      where: {
        organizationId,
        deletedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true, name: true },
    });
  }

  createProduct(
    organizationId: string,
    userId: string,
    product: ProductFields & { active: boolean },
    tx: Prisma.TransactionClient
  ) {
    return tx.product.create({
      data: { organizationId, ...product, updatedById: userId },
      select: { id: true },
    });
  }

  // Never changes active: only setProductActive does
  updateProduct(
    organizationId: string,
    userId: string,
    id: string,
    product: ProductFields,
    tx: Prisma.TransactionClient
  ) {
    return tx.product.update({
      where: { id_organizationId: { id, organizationId }, deletedAt: null },
      data: {
        name: product.name,
        description: product.description,
        valuePropositionMd: product.valuePropositionMd,
        landingUrl: product.landingUrl,
        updatedById: userId,
      },
      select: { id: true },
    });
  }

  setProductActive(
    organizationId: string,
    userId: string,
    id: string,
    active: boolean,
    tx: Prisma.TransactionClient
  ) {
    return tx.product.update({
      where: { id_organizationId: { id, organizationId }, deletedAt: null },
      data: { active, updatedById: userId },
      select: { id: true },
    });
  }

  // An asset upload or removal is a Product write too
  touchProduct(
    organizationId: string,
    userId: string,
    id: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.product.update({
      where: { id_organizationId: { id, organizationId }, deletedAt: null },
      data: { updatedById: userId },
      select: { id: true },
    });
  }

  softDeleteProduct(
    organizationId: string,
    userId: string,
    id: string,
    tx: Prisma.TransactionClient
  ) {
    return tx.product.update({
      where: { id_organizationId: { id, organizationId }, deletedAt: null },
      data: { deletedAt: new Date(), updatedById: userId },
      select: { id: true },
    });
  }

  getMembership(organizationId: string, userId: string) {
    return this._userOrganization.model.userOrganization.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      select: {
        role: true,
        disabled: true,
        user: { select: { deletedAt: true } },
      },
    });
  }

  // A grant for the role or for the user id of a member, in this Organization
  hasEditorGrant(organizationId: string, userId: string, role: Role) {
    return this._brandEditorGrant.model.brandEditorGrant.findFirst({
      where: { organizationId, OR: [{ role }, { userId }] },
      select: { id: true },
    });
  }

  getEditorGrants(organizationId: string) {
    return this._brandEditorGrant.model.brandEditorGrant.findMany({
      where: { organizationId },
      select: { role: true, userId: true },
    });
  }

  // The active, non-deleted members of this Organization
  getEditorMembers(organizationId: string) {
    return this._userOrganization.model.userOrganization.findMany({
      where: { organizationId, disabled: false, user: { deletedAt: null } },
      select: {
        role: true,
        user: {
          select: { id: true, name: true, lastName: true, email: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Idempotent: a grant that exists already is skipped
  addEditorGrant(organizationId: string, grant: EditorGrant) {
    return this._brandEditorGrant.model.brandEditorGrant.createMany({
      data: [{ organizationId, ...grant }],
      skipDuplicates: true,
    });
  }

  removeEditorGrant(organizationId: string, grant: EditorGrant) {
    return this._brandEditorGrant.model.brandEditorGrant.deleteMany({
      where: { organizationId, ...grant },
    });
  }
}
