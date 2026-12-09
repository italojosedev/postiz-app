'use client';

// the shared constants come from a DTO file with class-validator decorators
import 'reflect-metadata';
import React, {
  ChangeEvent,
  DragEvent,
  FC,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useForm } from 'react-hook-form';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  ASSET_MAX_BYTES,
  AssetKind,
  CreateProductDto,
  MAX_ASSETS,
  ProductDto,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
import {
  BrandProduct,
  useBrandExport,
  useBrandPermissions,
  useBrandProducts,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

type Translate = ReturnType<typeof useT>;
type Fetch = ReturnType<typeof useFetch>;

const MB = 1024 * 1024;

// The server limit of one SVG, repeated here so a big file fails before upload
const MAX_SVG_BYTES = 200 * 1024;

const RASTER = {
  type: /^image\/(png|jpe?g|webp)$/,
  extension: /\.(png|jpe?g|webp)$/i,
};
const SVG = { type: /^image\/svg\+xml$/, extension: /\.svg$/i };

const isRaster = (file: File) =>
  RASTER.type.test(file.type) || RASTER.extension.test(file.name);
const isSvg = (file: File) =>
  SVG.type.test(file.type) || SVG.extension.test(file.name);

const ACCEPT =
  '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';

const VALUE_PROPOSITION_TEMPLATE = '## Pains it solves\n-';

// The fields the server maps back to a form field
const FIELDS = [
  'name',
  'description',
  'valueProposition',
  'landingUrl',
] as const;
type ProductField = (typeof FIELDS)[number];

interface ProductFields {
  name: string;
  description: string;
  valueProposition: string;
  landingUrl: string;
}

// A file waiting to be uploaded, error is the message of a refused upload
interface QueuedFile {
  key: string;
  file: File;
  kind: AssetKind;
  error?: string;
}

const fieldsOf = (product: BrandProduct): ProductFields => ({
  name: product.name,
  description: product.description || '',
  valueProposition: product.valueProposition,
  landingUrl: product.landingUrl || '',
});

// What the client can know is wrong with each queued file before sending it,
// with the server texts. Files beyond the asset limit count the saved ones
const precheck = (queue: QueuedFile[], savedCount: number, t: Translate) => {
  const messages = new Map<string, string>();
  let accepted = savedCount;
  for (const queued of queue) {
    const { file } = queued;
    const message = isRaster(file)
      ? file.size > ASSET_MAX_BYTES
        ? t(
            'brand_product_file_too_big',
            'This file is {{size}} MB. The limit is {{limit}} MB per file.',
            {
              // rounded up to one decimal, 12 MB and not 12.0 MB
              size: Math.ceil((file.size / MB) * 10) / 10,
              limit: ASSET_MAX_BYTES / MB,
            }
          )
        : undefined
      : isSvg(file)
      ? file.size > MAX_SVG_BYTES
        ? t(
            'brand_kit_too_big',
            'This SVG is over 200 KB. Upload a smaller file.'
          )
        : undefined
      : t(
          'brand_product_file_type',
          'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).'
        );
    if (message) {
      messages.set(queued.key, message);
      continue;
    }
    if (accepted >= MAX_ASSETS) {
      messages.set(
        queued.key,
        t(
          'brand_product_assets_max',
          'A product can hold at most {{count}} assets.',
          { count: MAX_ASSETS }
        )
      );
      continue;
    }
    accepted++;
  }
  return messages;
};

// The message of a refused request, null when it is not a string
export const messageOf = (refused: any): string | null => {
  const message = Array.isArray(refused?.message)
    ? refused.message.join(' ')
    : refused?.message;
  return typeof message === 'string' && message ? message : null;
};

// Sends the queued files in one request, each part named by its kind. Returns
// the files that were not stored, with their message
const uploadAssets = async (
  fetch: Fetch,
  productId: string,
  queue: QueuedFile[],
  fallback: string
): Promise<QueuedFile[]> => {
  const body = new FormData();
  for (const queued of queue) {
    body.append(queued.kind, queued.file, queued.file.name);
  }
  try {
    const response = await fetch(`/brand-hub/products/${productId}/assets`, {
      method: 'POST',
      body,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = messageOf(result) || fallback;
      return queue.map((queued) => ({ ...queued, error: message }));
    }
    const files: any[] = Array.isArray(result?.files) ? result.files : [];
    return queue.flatMap((queued, index) => {
      const stored = files[index];
      if (stored?.id && !stored.error) {
        return [];
      }
      return [
        {
          ...queued,
          error:
            (typeof stored?.error === 'string' && stored.error) || fallback,
        },
      ];
    });
  } catch (err) {
    return queue.map((queued) => ({ ...queued, error: fallback }));
  }
};

const PlusIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
    <path
      d="M7 1v12M1 7h12"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

const ImageIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <rect
      x="3.5"
      y="4.5"
      width="17"
      height="15"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="m4 16 4.5-4.5 4 4L15 13l5 5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);

export const Badge: FC<{ children: ReactNode }> = ({ children }) => (
  <span className="inline-flex items-center h-[24px] px-[8px] rounded-[6px] text-[12px] whitespace-nowrap bg-newColColor">
    {children}
  </span>
);

// The read-only view shows the state, never a toggle
const ActiveBadge: FC<{ active: boolean }> = ({ active }) => {
  const t = useT();
  return (
    <Badge>
      {active
        ? t('brand_product_active', 'Active')
        : t('brand_product_inactive', 'Inactive')}
    </Badge>
  );
};

const ErrorText: FC<{ message?: string }> = ({ message }) =>
  message ? (
    <div className="text-[12px] text-red-400 leading-[1.4]">{message}</div>
  ) : null;

export const Switch: FC<{
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}> = ({ checked, label, disabled, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onChange(!checked);
    }}
    className={clsx(
      'relative shrink-0 w-[36px] h-[20px] rounded-full transition-colors',
      checked ? 'bg-btnPrimary' : 'bg-newColColor border border-newBorder',
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    )}
  >
    <span
      className={clsx(
        'absolute top-1/2 -translate-y-1/2 w-[14px] h-[14px] rounded-full bg-white transition-all',
        checked ? 'start-[19px]' : 'start-[2px]'
      )}
    />
  </button>
);

// Click to choose files, or drop them on it
const FilesChooser: FC<{
  onFiles: (files: File[]) => void;
  className?: string;
  children: ReactNode;
}> = ({ onFiles, className, children }) => (
  <label
    className={clsx('cursor-pointer', className)}
    onDragOver={(e: DragEvent) => e.preventDefault()}
    onDrop={(e: DragEvent) => {
      // a drop is always stopped, or the browser leaves the page to open it
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) {
        onFiles(files);
      }
    }}
  >
    <input
      type="file"
      multiple={true}
      accept={ACCEPT}
      className="sr-only"
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        // the same file can be chosen again after a remove
        e.target.value = '';
        if (files.length) {
          onFiles(files);
        }
      }}
    />
    {children}
  </label>
);

// A blob URL of a chosen image, revoked when the file leaves the screen
const FilePreview: FC<{ file: File }> = ({ file }) => {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!isRaster(file) && !isSvg(file)) {
      return;
    }
    const created = URL.createObjectURL(file);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  return url ? (
    <img
      src={url}
      alt={file.name}
      className="max-w-full max-h-full object-contain"
    />
  ) : (
    <span className="text-textItemBlur">
      <ImageIcon />
    </span>
  );
};

const KindTag: FC<{
  kind: AssetKind;
  onChange?: (kind: AssetKind) => void;
}> = ({ kind, onChange }) => {
  const t = useT();
  const labels: Record<AssetKind, string> = {
    reference: t('brand_product_reference', 'Reference'),
    cutout: t('brand_product_cutout', 'Cutout'),
  };
  if (!onChange) {
    return <Badge>{labels[kind]}</Badge>;
  }
  return (
    <div
      role="radiogroup"
      aria-label={t('brand_product_asset_kind', 'Asset kind')}
      className="inline-flex rounded-[6px] bg-newColColor p-[2px] text-[12px]"
    >
      {(Object.keys(labels) as AssetKind[]).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={kind === option}
          onClick={() => onChange(option)}
          className={clsx(
            'h-[20px] px-[8px] rounded-[4px]',
            kind === option
              ? 'bg-btnPrimary text-white'
              : 'text-textItemBlur hover:text-newTextColor'
          )}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
};

const linkClass =
  'text-[12px] font-[600] text-btnPrimary hover:underline cursor-pointer';

const inputClass = (error?: string) =>
  clsx(
    'w-full rounded-[8px] px-[12px] bg-newBgColorInner outline-none border text-[14px]',
    error ? 'border-red-500' : 'border-newBorder'
  );

// A queued file as a tile: preview, name, kind tag, message and Remove
const QueuedTile: FC<{
  queued: QueuedFile;
  message?: string;
  editable: boolean;
  onKind?: (kind: AssetKind) => void;
  onRemove?: () => void;
}> = ({ queued, message, editable, onKind, onRemove }) => {
  const t = useT();
  return (
    <div
      data-testid="brand-product-queued"
      className={clsx(
        'border rounded-[8px] bg-newBgColorInner p-[10px] flex flex-col gap-[8px] min-w-0',
        message ? 'border-red-500' : 'border-newBorder'
      )}
    >
      <div className="h-[96px] rounded-[6px] bg-newColColor flex items-center justify-center p-[10px]">
        <FilePreview file={queued.file} />
      </div>
      <div className="text-[13px] font-[600] truncate">{queued.file.name}</div>
      <div className="flex flex-wrap items-center gap-[8px]">
        <KindTag kind={queued.kind} onChange={editable ? onKind : undefined} />
        {editable && !!onRemove && (
          <button type="button" className={linkClass} onClick={onRemove}>
            {t('brand_kit_remove', 'Remove')}
          </button>
        )}
      </div>
      <ErrorText message={message} />
    </div>
  );
};

// Adds the chosen files to a queue, Reference by default
const useQueue = () => {
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const nextKey = useRef(0);
  const add = useCallback((files: File[]) => {
    setQueue((previous) => [
      ...previous,
      ...files.map((file) => ({
        key: `file-${nextKey.current++}`,
        file,
        kind: 'reference' as AssetKind,
      })),
    ]);
  }, []);
  const setKind = useCallback((key: string, kind: AssetKind) => {
    setQueue((previous) =>
      previous.map((queued) =>
        queued.key === key ? { ...queued, kind, error: undefined } : queued
      )
    );
  }, []);
  const remove = useCallback((key: string) => {
    setQueue((previous) => previous.filter((queued) => queued.key !== key));
  }, []);
  return { queue, setQueue, add, setKind, remove };
};

// Reads a refused product write: field errors go to the form, anything else
// is shown in the toaster
const useRefusal = () => {
  const t = useT();
  const toaster = useToaster();
  return useCallback(
    async (
      response: Response,
      setError: (field: ProductField, message: string) => void
    ) => {
      const refused = await response.json().catch(() => ({}));
      const unplaced: string[] = [];
      if (response.status === 400 && Array.isArray(refused?.errors)) {
        for (const error of refused.errors) {
          const path = String(error?.path ?? '');
          const message = String(error?.message ?? '');
          if ((FIELDS as readonly string[]).includes(path)) {
            setError(path as ProductField, message);
          } else if (message) {
            unplaced.push(message);
          }
        }
        if (!unplaced.length) {
          return;
        }
      }
      toaster.show(
        unplaced.join(' ') ||
          messageOf(refused) ||
          t('brand_save_failed', 'The changes could not be saved.'),
        'warning'
      );
    },
    [t, toaster]
  );
};

const FieldLabel: FC<{ children: ReactNode; extra?: ReactNode }> = ({
  children,
  extra,
}) => (
  <div className="flex items-center gap-[8px]">
    <div className="text-[13px] font-[600]">{children}</div>
    {extra}
  </div>
);

export const AddProductModal: FC<{
  close: () => void;
  onChanged: () => void;
  onCreated: (id: string) => void;
}> = ({ close, onChanged, onCreated }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const refusal = useRefusal();
  const { queue, setQueue, add, setKind, remove } = useQueue();
  const [saving, setSaving] = useState(false);
  // blocks a second submit before the saving state renders
  const busy = useRef(false);
  // the created Product, the files sent with it and how many were stored
  const [created, setCreated] = useState<{
    id: string;
    total: number;
    uploaded: number;
  } | null>(null);
  const resolver = useMemo(() => classValidatorResolver(CreateProductDto), []);
  const form = useForm<ProductFields & { active: boolean }>({
    defaultValues: {
      name: '',
      description: '',
      valueProposition: VALUE_PROPOSITION_TEMPLATE,
      landingUrl: '',
      active: true,
    },
    resolver,
  });
  const active = form.watch('active');
  const errors = form.formState.errors;
  const fallback = t(
    'brand_product_upload_failed',
    'This file could not be uploaded. Try again.'
  );

  const messages = useMemo(() => precheck(queue, 0, t), [queue, t]);

  const upload = useCallback(
    async (id: string, files: QueuedFile[]) => {
      const failed = await uploadAssets(fetch, id, files, fallback);
      onChanged();
      setQueue(failed);
      return failed;
    },
    [fetch, fallback, onChanged]
  );

  const submit = useCallback(
    async (values: ProductFields & { active: boolean }) => {
      if (busy.current) {
        return;
      }
      busy.current = true;
      setSaving(true);
      try {
        const response = await fetch('/brand-hub/products', {
          method: 'POST',
          body: JSON.stringify({
            name: values.name,
            description: values.description,
            valueProposition: values.valueProposition,
            // the form value is null once the server rules clear it
            landingUrl: values.landingUrl ?? '',
            active: values.active,
          }),
        });
        if (!response.ok) {
          await refusal(response, (field, message) =>
            form.setError(field, { type: 'server', message })
          );
          return;
        }
        const product: BrandProduct = await response.json();
        // selected at once, the modal can be closed while the files upload
        onCreated(product.id);
        onChanged();
        if (!queue.length) {
          close();
          return;
        }
        const failed = await upload(product.id, queue);
        if (!failed.length) {
          close();
          return;
        }
        setCreated({
          id: product.id,
          total: queue.length,
          uploaded: queue.length - failed.length,
        });
      } catch (err) {
        toaster.show(
          t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [fetch, queue, refusal, onChanged, onCreated, close, upload, toaster, t]
  );

  const retry = useCallback(async () => {
    if (!created || !queue.length || busy.current) {
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const failed = await upload(created.id, queue);
      if (!failed.length) {
        close();
        return;
      }
      setCreated({
        ...created,
        uploaded: created.uploaded + queue.length - failed.length,
      });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }, [created, queue, upload, close]);

  if (created) {
    return (
      <div className="flex flex-col gap-[16px] w-[560px] max-w-full">
        <div role="alert" className="font-[600]">
          {t(
            'brand_product_uploaded_count',
            '{{count}} of {{total}} uploaded',
            {
              count: created.uploaded,
              total: created.total,
            }
          )}
        </div>
        <div className="text-[13px] text-textItemBlur">
          {t(
            'brand_product_partial_upload',
            'The product was created. Retry the files that failed, or remove them.'
          )}
        </div>
        <div className="grid grid-cols-3 mobile:grid-cols-2 gap-[12px]">
          {queue.map((queued) => (
            <QueuedTile
              key={queued.key}
              queued={queued}
              message={queued.error}
              editable={!saving}
              onRemove={() => remove(queued.key)}
            />
          ))}
        </div>
        <div className="flex justify-end gap-[8px]">
          <Button
            secondary={true}
            className="rounded-[8px]"
            disabled={saving}
            onClick={close}
          >
            {t('brand_product_done', 'Done')}
          </Button>
          {!!queue.length && (
            <Button
              className="rounded-[8px]"
              loading={saving}
              disabled={saving}
              onClick={retry}
            >
              {t('brand_product_retry', 'Retry')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-[16px] w-[560px] max-w-full"
      onSubmit={form.handleSubmit(submit)}
    >
      <div className="flex flex-col gap-[6px]">
        <FieldLabel>{t('brand_product_name', 'Name')}</FieldLabel>
        <input
          type="text"
          aria-label={t('brand_product_name', 'Name')}
          maxLength={100}
          className={clsx('h-[40px]', inputClass(errors.name?.message))}
          {...form.register('name')}
        />
        <ErrorText message={errors.name?.message} />
      </div>
      <div className="flex flex-col gap-[6px]">
        <FieldLabel>{t('brand_product_description', 'Description')}</FieldLabel>
        <textarea
          aria-label={t('brand_product_description', 'Description')}
          rows={2}
          maxLength={500}
          className={clsx(
            'py-[10px] resize-none',
            inputClass(errors.description?.message)
          )}
          {...form.register('description')}
        />
        <ErrorText message={errors.description?.message} />
      </div>
      <div className="flex flex-col gap-[6px]">
        <FieldLabel>
          {t('brand_product_landing_page', 'Landing page')}
        </FieldLabel>
        <input
          type="url"
          aria-label={t('brand_product_landing_page', 'Landing page')}
          placeholder="https://"
          maxLength={2048}
          className={clsx('h-[40px]', inputClass(errors.landingUrl?.message))}
          {...form.register('landingUrl')}
        />
        <ErrorText message={errors.landingUrl?.message} />
      </div>
      <div className="flex flex-col gap-[6px]">
        <FieldLabel
          extra={<Badge>{t('brand_product_markdown', 'Markdown')}</Badge>}
        >
          {t('brand_product_value_proposition', 'Value proposition')}
        </FieldLabel>
        <textarea
          aria-label={t('brand_product_value_proposition', 'Value proposition')}
          rows={6}
          maxLength={4000}
          className={clsx(
            'py-[10px] font-mono text-[13px]',
            inputClass(errors.valueProposition?.message)
          )}
          {...form.register('valueProposition')}
        />
        <ErrorText message={errors.valueProposition?.message} />
      </div>
      <div className="flex flex-col gap-[6px]">
        <FieldLabel>
          {t('brand_product_media_assets', 'Media assets')}
        </FieldLabel>
        {!saving && (
          <FilesChooser
            onFiles={add}
            className="border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[6px] text-center p-[20px] text-textItemBlur hover:bg-boxHover"
          >
            <span className="w-[32px] h-[32px] rounded-[8px] bg-newColColor text-newTextColor flex items-center justify-center">
              <PlusIcon />
            </span>
            <span className="font-[600] text-newTextColor">
              {t(
                'brand_product_drop_files',
                'Drop PNG, JPG, WebP or SVG files, or click to choose'
              )}
            </span>
            <span className="text-[12px]">
              {t(
                'brand_product_assets_optional',
                'Optional. You can add them later.'
              )}
            </span>
          </FilesChooser>
        )}
        {!!queue.length && (
          <div className="grid grid-cols-3 mobile:grid-cols-2 gap-[12px]">
            {queue.map((queued) => (
              <QueuedTile
                key={queued.key}
                queued={queued}
                message={messages.get(queued.key) ?? queued.error}
                editable={!saving}
                onKind={(kind) => setKind(queued.key, kind)}
                onRemove={() => remove(queued.key)}
              />
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-[12px] border border-newBorder rounded-[8px] px-[14px] py-[12px]">
        <div className="flex-1 min-w-0">
          <div className="font-[600]">
            {t('brand_product_active', 'Active')}
          </div>
          <div className="text-[12px] text-textItemBlur">
            {t(
              'brand_product_active_hint',
              'Active products are included in the context export.'
            )}
          </div>
        </div>
        <Switch
          checked={active}
          label={t('brand_product_active', 'Active')}
          disabled={saving}
          onChange={(value) => form.setValue('active', value)}
        />
      </div>
      <div className="flex justify-end gap-[8px]">
        <Button
          secondary={true}
          className="rounded-[8px]"
          disabled={saving}
          onClick={close}
        >
          {t('brand_product_cancel', 'Cancel')}
        </Button>
        <Button
          type="submit"
          className="rounded-[8px]"
          loading={saving}
          disabled={messages.size > 0 || saving}
        >
          {t('brand_product_add', 'Add product')}
        </Button>
      </div>
    </form>
  );
};

const ProductEditor: FC<{
  product: BrandProduct;
  canEdit: boolean;
  toggling: boolean;
  onToggle: (product: BrandProduct, active: boolean) => void;
  onDelete: (product: BrandProduct) => void;
  onSaved: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}> = ({
  product,
  canEdit,
  toggling,
  onToggle,
  onDelete,
  onSaved,
  onDirtyChange,
}) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const refusal = useRefusal();
  const { queue, setQueue, add, setKind, remove } = useQueue();
  const [removed, setRemoved] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // blocks a second save before the saving state renders
  const busy = useRef(false);
  const resolver = useMemo(() => classValidatorResolver(ProductDto), []);
  const form = useForm<ProductFields>({
    defaultValues: fieldsOf(product),
    resolver,
  });
  const errors = form.formState.errors;
  const fieldsDirty = form.formState.isDirty;
  const dirty = fieldsDirty || !!queue.length || !!removed.length;
  const editable = canEdit && !saving;
  const assets = product.assets.filter((asset) => !removed.includes(asset.id));
  const fallback = t(
    'brand_product_upload_failed',
    'This file could not be uploaded. Try again.'
  );

  const messages = useMemo(
    () => precheck(queue, assets.length, t),
    [queue, assets.length, t]
  );

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);

  useEffect(() => () => onDirtyChange(false), []);

  const discard = useCallback(() => {
    form.reset();
    setQueue([]);
    setRemoved([]);
  }, [form]);

  // PUT when the fields changed (a refusal stops here), then the removed
  // assets, then one upload of the queued files
  const run = useCallback(
    async (values: ProductFields | null) => {
      if (busy.current) {
        return;
      }
      busy.current = true;
      setSaving(true);
      // a persisted write revalidates the list and the export, even when a
      // later step fails
      let wrote = false;
      // applied after the revalidation, so removed assets do not come back and
      // stored files do not vanish while the list is refetched
      let nextRemoved = removed;
      let nextQueue = queue;
      try {
        if (values) {
          const response = await fetch(`/brand-hub/products/${product.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              name: values.name,
              description: values.description,
              valueProposition: values.valueProposition,
              landingUrl: values.landingUrl ?? '',
            }),
          });
          if (!response.ok) {
            await refusal(response, (field, message) =>
              form.setError(field, { type: 'server', message })
            );
            return;
          }
          wrote = true;
          const saved: BrandProduct = await response.json();
          form.reset(fieldsOf(saved));
        }

        const notRemoved: string[] = [];
        let refusedMessage: string | null = null;
        for (const fileId of removed) {
          const response = await fetch(
            `/brand-hub/products/${product.id}/assets/${fileId}`,
            { method: 'DELETE' }
          ).catch((): null => null);
          if (response?.ok) {
            wrote = true;
            continue;
          }
          notRemoved.push(fileId);
          refusedMessage =
            refusedMessage ||
            messageOf(await response?.json().catch(() => ({})));
        }
        nextRemoved = notRemoved;
        if (notRemoved.length) {
          toaster.show(
            refusedMessage ||
              t('brand_save_failed', 'The changes could not be saved.'),
            'warning'
          );
        }

        if (queue.length) {
          wrote = true;
          nextQueue = await uploadAssets(fetch, product.id, queue, fallback);
        }
      } catch (err) {
        toaster.show(
          t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
      } finally {
        if (wrote) {
          await onSaved().catch((): undefined => undefined);
        }
        setRemoved(nextRemoved);
        setQueue(nextQueue);
        busy.current = false;
        setSaving(false);
      }
    },
    [product.id, removed, queue, fetch, refusal, toaster, fallback, onSaved, t]
  );

  const save = useCallback(() => {
    if (fieldsDirty) {
      return form.handleSubmit(run)();
    }
    return run(null);
  }, [fieldsDirty, form, run]);

  return (
    <div
      data-testid="brand-product-editor"
      className="flex-1 min-w-0 border border-newBorder rounded-[8px] bg-newTableHeader p-[24px] mobile:p-[16px] flex flex-col gap-[20px]"
    >
      <div className="flex flex-wrap items-start gap-[16px]">
        <div className="flex-1 min-w-[200px] flex flex-col gap-[6px]">
          <FieldLabel>{t('brand_product_name', 'Name')}</FieldLabel>
          <input
            type="text"
            aria-label={t('brand_product_name', 'Name')}
            maxLength={100}
            readOnly={!editable}
            className={clsx('h-[40px]', inputClass(errors.name?.message))}
            {...form.register('name')}
          />
          <ErrorText message={errors.name?.message} />
        </div>
        <div className="flex flex-col gap-[6px]">
          <FieldLabel>{t('brand_product_active', 'Active')}</FieldLabel>
          <div className="h-[40px] flex items-center">
            {canEdit ? (
              <Switch
                checked={product.active}
                label={t('brand_product_active', 'Active')}
                disabled={toggling}
                onChange={(value) => onToggle(product, value)}
              />
            ) : (
              <ActiveBadge active={product.active} />
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-[6px]">
        <FieldLabel>{t('brand_product_description', 'Description')}</FieldLabel>
        <textarea
          aria-label={t('brand_product_description', 'Description')}
          rows={2}
          maxLength={500}
          readOnly={!editable}
          className={clsx(
            'py-[10px] resize-none',
            inputClass(errors.description?.message)
          )}
          {...form.register('description')}
        />
        <ErrorText message={errors.description?.message} />
      </div>
      <div className="flex flex-col gap-[6px]">
        <FieldLabel>
          {t('brand_product_landing_page', 'Landing page')}
        </FieldLabel>
        <input
          type="url"
          aria-label={t('brand_product_landing_page', 'Landing page')}
          placeholder="https://"
          maxLength={2048}
          readOnly={!editable}
          className={clsx('h-[40px]', inputClass(errors.landingUrl?.message))}
          {...form.register('landingUrl')}
        />
        <ErrorText message={errors.landingUrl?.message} />
      </div>

      <div className="flex flex-col gap-[6px]">
        <FieldLabel
          extra={<Badge>{t('brand_product_markdown', 'Markdown')}</Badge>}
        >
          {t('brand_product_value_proposition', 'Value proposition')}
        </FieldLabel>
        <textarea
          aria-label={t('brand_product_value_proposition', 'Value proposition')}
          rows={8}
          maxLength={4000}
          readOnly={!editable}
          className={clsx(
            'py-[10px] font-mono text-[13px]',
            inputClass(errors.valueProposition?.message)
          )}
          {...form.register('valueProposition')}
        />
        <ErrorText message={errors.valueProposition?.message} />
      </div>

      <div className="flex flex-col gap-[10px]">
        <FieldLabel
          extra={
            <Badge>
              {t('brand_product_assets_count', '{{count}} of {{max}}', {
                count: assets.length,
                max: MAX_ASSETS,
              })}
            </Badge>
          }
        >
          {t('brand_product_media_assets', 'Media assets')}
        </FieldLabel>
        <div className="grid grid-cols-4 mobile:grid-cols-2 gap-[12px]">
          {assets.map((asset) => (
            <div
              key={asset.id}
              data-testid={`brand-product-asset-${asset.id}`}
              className="border border-newBorder rounded-[8px] bg-newBgColorInner p-[10px] flex flex-col gap-[8px] min-w-0"
            >
              <div className="h-[96px] rounded-[6px] bg-newColColor flex items-center justify-center p-[10px]">
                <img
                  src={asset.url}
                  alt={asset.name}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
              <div className="text-[13px] font-[600] truncate">
                {asset.name}
              </div>
              <div className="flex flex-wrap items-center gap-[8px]">
                <KindTag kind={asset.kind} />
                {editable && (
                  <button
                    type="button"
                    className={linkClass}
                    onClick={() =>
                      setRemoved((previous) => [...previous, asset.id])
                    }
                  >
                    {t('brand_kit_remove', 'Remove')}
                  </button>
                )}
              </div>
            </div>
          ))}
          {queue.map((queued) => (
            <QueuedTile
              key={queued.key}
              queued={queued}
              message={messages.get(queued.key) ?? queued.error}
              editable={editable}
              onKind={(kind) => setKind(queued.key, kind)}
              onRemove={() => remove(queued.key)}
            />
          ))}
          {editable && (
            <FilesChooser
              onFiles={add}
              className="min-h-[180px] border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[8px] text-center p-[12px] text-textItemBlur hover:bg-boxHover"
            >
              <span className="w-[36px] h-[36px] rounded-[8px] bg-newColColor text-newTextColor flex items-center justify-center">
                <PlusIcon />
              </span>
              <span className="font-[600] text-newTextColor">
                {t('brand_product_add_file', 'Add file')}
              </span>
              <span className="text-[12px]">
                {t('brand_product_file_types', 'PNG, JPG, WebP or SVG')}
              </span>
            </FilesChooser>
          )}
          {!editable && !assets.length && !queue.length && (
            <div className="text-[13px] text-textItemBlur">
              {t('brand_product_no_assets', 'No media assets yet')}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-[12px] pt-[16px] border-t border-newBorder">
        <div className="flex-1 min-w-[160px] text-textItemBlur text-[12px]">
          {product.updatedBy
            ? t('brand_last_saved_by', 'Last saved {{date}} by {{name}}', {
                date: dayjs(product.updatedAt).format('MMM D, YYYY HH:mm'),
                name: product.updatedBy,
              })
            : t(
                'brand_last_saved_former',
                'Last saved {{date}} by a former member',
                { date: dayjs(product.updatedAt).format('MMM D, YYYY HH:mm') }
              )}
        </div>
        {canEdit && (
          <>
            <button
              type="button"
              className="text-[13px] font-[600] text-red-500 hover:underline disabled:opacity-50"
              disabled={saving}
              onClick={() => onDelete(product)}
            >
              {t('brand_product_delete', 'Delete product')}
            </button>
            {dirty && (
              <span className="flex items-center gap-[6px] text-[13px] text-textItemBlur">
                <span className="w-[8px] h-[8px] rounded-full bg-orange-400" />
                {t('brand_unsaved_changes_title', 'Unsaved changes')}
              </span>
            )}
            <Button
              secondary={true}
              className="rounded-[8px]"
              onClick={discard}
              disabled={!dirty || saving}
            >
              {t('brand_discard', 'Discard')}
            </Button>
            <Button
              className="rounded-[8px]"
              onClick={save}
              disabled={!dirty || messages.size > 0 || saving}
              loading={saving}
            >
              {t('brand_save_changes', 'Save changes')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export const BrandProducts: FC<{
  onDirtyChange: (dirty: boolean) => void;
}> = ({ onDirtyChange }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const modals = useModals();
  const { data, mutate } = useBrandProducts();
  const { data: permissions } = useBrandPermissions();
  const { mutate: mutateExport } = useBrandExport();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string[]>([]);
  const dirty = useRef(false);

  const canEdit = !!permissions?.canEdit;
  // an error body is cached as data too
  const products = Array.isArray(data) ? data : null;
  const selected =
    products?.find((product) => product.id === selectedId) ?? products?.[0];

  const setDirty = useCallback(
    (value: boolean) => {
      dirty.current = value;
      onDirtyChange(value);
    },
    [onDirtyChange]
  );

  const changed = useCallback(
    () => Promise.all([mutate(), mutateExport()]),
    [mutate, mutateExport]
  );

  // The same question as the tab switch, before the editor's draft is lost
  const confirmLeave = useCallback(async () => {
    if (!dirty.current) {
      return true;
    }
    const leave = await deleteDialog(
      t(
        'brand_unsaved_changes',
        'You have unsaved changes. Leave without saving?'
      ),
      t('brand_leave', 'Leave'),
      t('brand_unsaved_changes_title', 'Unsaved changes'),
      t('brand_stay', 'Stay')
    );
    if (leave) {
      setDirty(false);
    }
    return leave;
  }, [setDirty, t]);

  const select = useCallback(
    async (id: string) => {
      if (id === selected?.id || !(await confirmLeave())) {
        return;
      }
      setSelectedId(id);
    },
    [selected?.id, confirmLeave]
  );

  const toggle = useCallback(
    async (product: BrandProduct, active: boolean) => {
      setToggling((previous) => [...previous, product.id]);
      try {
        const response = await fetch(
          `/brand-hub/products/${product.id}/active`,
          { method: 'PATCH', body: JSON.stringify({ active }) }
        );
        if (!response.ok) {
          toaster.show(
            messageOf(await response.json().catch(() => ({}))) ||
              t('brand_save_failed', 'The changes could not be saved.'),
            'warning'
          );
          return;
        }
        await changed();
      } catch (err) {
        toaster.show(
          t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
      } finally {
        setToggling((previous) => previous.filter((id) => id !== product.id));
      }
    },
    [fetch, toaster, changed, t]
  );

  const remove = useCallback(
    async (product: BrandProduct) => {
      if (
        !(await deleteDialog(
          t(
            'brand_product_delete_confirm',
            'Are you sure you want to delete {{name}}? Its description, value proposition and {{count}} media files will be removed, and it will no longer appear in the context export. This cannot be undone.',
            { name: product.name, count: product.assets.length }
          )
        ))
      ) {
        return;
      }
      try {
        const response = await fetch(`/brand-hub/products/${product.id}`, {
          method: 'DELETE',
        });
        if (!response.ok) {
          toaster.show(
            messageOf(await response.json().catch(() => ({}))) ||
              t('brand_save_failed', 'The changes could not be saved.'),
            'warning'
          );
          return;
        }
        setDirty(false);
        setSelectedId(
          products?.find((item) => item.id !== product.id)?.id ?? null
        );
        await changed();
      } catch (err) {
        toaster.show(
          t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
      }
    },
    [fetch, toaster, changed, products, setDirty, t]
  );

  const openAdd = useCallback(() => {
    modals.openModal({
      title: t('brand_product_add_title', 'Add a product'),
      withCloseButton: true,
      children: (close: () => void) => (
        <AddProductModal
          close={close}
          onChanged={changed}
          onCreated={(id) => {
            // a draft in the editor is kept, the new Product is in the list
            if (!dirty.current) {
              setSelectedId(id);
            }
          }}
        />
      ),
    });
  }, [modals, changed, t]);

  if (!products || !permissions) {
    return null;
  }

  const addButton = canEdit ? (
    <Button className="rounded-[8px]" onClick={openAdd}>
      <span className="flex items-center gap-[8px]">
        <PlusIcon />
        {t('brand_product_add_title', 'Add a product')}
      </span>
    </Button>
  ) : null;

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex flex-wrap items-center gap-[12px]">
        <div className="flex-1 min-w-[240px]">
          <h3 className="text-[20px]">
            {t('brand_products_count', 'Products ({{count}})', {
              count: products.length,
            })}
          </h3>
          <div className="text-textItemBlur mt-[4px]">
            {t(
              'brand_products_subtitle',
              'What this organization sells. Active products are included in the context export.'
            )}
          </div>
        </div>
        {!!products.length && addButton}
      </div>

      {!products.length || !selected ? (
        <div
          data-testid="brand-products-empty"
          className="border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[10px] text-center p-[48px] text-textItemBlur"
        >
          <span className="w-[40px] h-[40px] rounded-[8px] bg-newColColor text-newTextColor flex items-center justify-center">
            <ImageIcon />
          </span>
          <span className="font-[600] text-[16px] text-newTextColor">
            {t('brand_products_empty', 'No products yet')}
          </span>
          <span className="text-[13px] max-w-[420px]">
            {t(
              'brand_products_empty_description',
              'Add the products this organization sells, with the pains they solve and their images, so the AI pitches only what you actually sell.'
            )}
          </span>
          {addButton}
        </div>
      ) : (
        <div className="flex gap-[16px] mobile:flex-col items-start">
          <div className="w-[320px] mobile:w-full flex flex-col gap-[8px]">
            {products.map((product) => (
              <div
                key={product.id}
                data-testid={`brand-product-card-${product.id}`}
                role="button"
                tabIndex={0}
                aria-pressed={product.id === selected.id}
                onClick={() => select(product.id)}
                onKeyDown={(e) => {
                  // keys on the Active switch inside belong to the switch
                  if (e.target !== e.currentTarget) {
                    return;
                  }
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    select(product.id);
                  }
                }}
                className={clsx(
                  'flex items-center gap-[12px] p-[10px] rounded-[8px] border cursor-pointer hover:bg-boxHover',
                  product.id === selected.id
                    ? 'border-btnPrimary bg-boxHover'
                    : 'border-newBorder'
                )}
              >
                <div className="w-[48px] h-[48px] shrink-0 rounded-[6px] bg-newColColor flex items-center justify-center overflow-hidden text-textItemBlur">
                  {product.assets[0] ? (
                    <img
                      src={product.assets[0].url}
                      alt={product.assets[0].name}
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <ImageIcon />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-[600] truncate">{product.name}</div>
                  {!!product.description && (
                    <div className="text-[12px] text-textItemBlur line-clamp-2 break-words">
                      {product.description}
                    </div>
                  )}
                </div>
                {canEdit ? (
                  <Switch
                    checked={product.active}
                    label={t('brand_product_active_named', 'Active: {{name}}', {
                      name: product.name,
                    })}
                    disabled={toggling.includes(product.id)}
                    onChange={(value) => toggle(product, value)}
                  />
                ) : (
                  <ActiveBadge active={product.active} />
                )}
              </div>
            ))}
          </div>
          <ProductEditor
            key={selected.id}
            product={selected}
            canEdit={canEdit}
            toggling={toggling.includes(selected.id)}
            onToggle={toggle}
            onDelete={remove}
            onSaved={changed}
            onDirtyChange={setDirty}
          />
        </div>
      )}
    </div>
  );
};
