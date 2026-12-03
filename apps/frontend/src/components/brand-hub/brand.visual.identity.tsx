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
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  COLOR_ROLES,
  elementKey,
  FONT_CATALOG,
  FONT_ROLES,
  LOGO_KEYS,
  MAX_ELEMENTS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import {
  BrandColorRole,
  BrandFontRole,
  BrandKitFile,
  BrandLogoKey,
  BrandVisualIdentity as BrandKit,
  useBrandDna,
  useBrandExport,
  useBrandPermissions,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

const HEX = /^#[0-9A-Fa-f]{6}$/;

const WEIGHT_NAMES: Record<number, [string, string]> = {
  100: ['brand_weight_thin', 'Thin'],
  200: ['brand_weight_extra_light', 'Extra Light'],
  300: ['brand_weight_light', 'Light'],
  400: ['brand_weight_regular', 'Regular'],
  500: ['brand_weight_medium', 'Medium'],
  600: ['brand_weight_semi_bold', 'Semi Bold'],
  700: ['brand_weight_bold', 'Bold'],
  800: ['brand_weight_extra_bold', 'Extra Bold'],
  900: ['brand_weight_black', 'Black'],
};

// Bitmaps the client can recognize from the file alone, the server checks the
// bytes again
const RASTERS: { label: string; type: RegExp; extension: RegExp }[] = [
  { label: 'PNG', type: /^image\/png$/, extension: /\.png$/i },
  { label: 'JPG', type: /^image\/jpe?g$/, extension: /\.jpe?g$/i },
  { label: 'WebP', type: /^image\/webp$/, extension: /\.webp$/i },
  { label: 'GIF', type: /^image\/gif$/, extension: /\.gif$/i },
];

const rasterOf = (file: File) =>
  RASTERS.find(
    ({ type, extension }) => type.test(file.type) || extension.test(file.name)
  )?.label;

// The server limit of one SVG, repeated here so a big file fails before upload
const MAX_SVG_BYTES = 200 * 1024;

const kilobytes = (size: number) => (size / 1024).toFixed(1);

type CardKey = 'logos' | 'typography' | 'colors' | 'elements';

interface ElementDraft {
  // stable local identity, error messages stay on the element it names
  key: string;
  id?: string;
  name: string;
  file: File | null;
  saved: BrandKitFile | null;
}

interface KitDraft {
  colors: Record<BrandColorRole, string>;
  fonts: Record<BrandFontRole, { family: string; weight: number | null }>;
  logos: Record<BrandLogoKey, { file: File | null; clear: boolean }>;
  elements: ElementDraft[];
}

const fromSaved = (kit: BrandKit): KitDraft => ({
  colors: Object.fromEntries(
    COLOR_ROLES.map((role) => [role, kit.colors?.[role] ?? ''])
  ) as KitDraft['colors'],
  fonts: Object.fromEntries(
    FONT_ROLES.map((role) => [
      role,
      {
        family: kit.fonts?.[role]?.family ?? '',
        weight: kit.fonts?.[role]?.weight ?? null,
      },
    ])
  ) as KitDraft['fonts'],
  logos: Object.fromEntries(
    LOGO_KEYS.map((key) => [key, { file: null, clear: false }])
  ) as KitDraft['logos'],
  elements: (kit.elements || []).map((element) => ({
    key: element.id,
    id: element.id,
    name: element.name,
    file: null,
    saved: element,
  })),
});

const isDirty = (draft: KitDraft, kit: BrandKit) => {
  const saved = fromSaved(kit);
  return (
    COLOR_ROLES.some((role) => draft.colors[role] !== saved.colors[role]) ||
    FONT_ROLES.some(
      (role) =>
        draft.fonts[role].family !== saved.fonts[role].family ||
        draft.fonts[role].weight !== saved.fonts[role].weight
    ) ||
    LOGO_KEYS.some(
      (key) => !!draft.logos[key].file || draft.logos[key].clear
    ) ||
    draft.elements.length !== saved.elements.length ||
    draft.elements.some(
      (element, index) =>
        !!element.file ||
        element.id !== saved.elements[index].id ||
        element.name !== saved.elements[index].name
    )
  );
};

// The card an error key is shown on, null when it belongs to none and is
// listed under the banner instead
const cardOf = (key: string, draft: KitDraft): CardKey | null => {
  const [group, item, ...rest] = key.split('.');
  if (rest.length) {
    return null;
  }
  if (group === 'colors' && (COLOR_ROLES as readonly string[]).includes(item)) {
    return 'colors';
  }
  if (group === 'fonts' && (FONT_ROLES as readonly string[]).includes(item)) {
    return 'typography';
  }
  if (group === 'logos' && (LOGO_KEYS as readonly string[]).includes(item)) {
    return 'logos';
  }
  if (
    key === 'elements' ||
    draft.elements.some((element) => key === `element:${element.key}`)
  ) {
    return 'elements';
  }
  return null;
};

// A server path as an error key: nested shape paths go to their role or slot,
// elements.{index} goes to the element that was at that index when sent
const serverKey = (path: string, sent: string[]) => {
  const [group, item] = path.split('.');
  if (
    (group === 'colors' && (COLOR_ROLES as readonly string[]).includes(item)) ||
    (group === 'fonts' && (FONT_ROLES as readonly string[]).includes(item)) ||
    (group === 'logos' && (LOGO_KEYS as readonly string[]).includes(item))
  ) {
    return `${group}.${item}`;
  }
  if (group === 'elements' && item === undefined) {
    return 'elements';
  }
  if (group === 'elements' && /^(0|[1-9]\d*)$/.test(item || '')) {
    const key = sent[Number(item)];
    if (key !== undefined) {
      return `element:${key}`;
    }
  }
  return path;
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

const Badge: FC<{ error?: boolean; children: ReactNode }> = ({
  error,
  children,
}) => (
  <span
    className={clsx(
      'inline-flex items-center h-[24px] px-[8px] rounded-[6px] text-[12px] whitespace-nowrap',
      error ? 'bg-red-500/15 text-red-500' : 'bg-newColColor'
    )}
  >
    {children}
  </span>
);

const KitCard: FC<{
  title: string;
  subtitle: string;
  badges: ReactNode;
  children: ReactNode;
}> = ({ title, subtitle, badges, children }) => (
  <div className="border border-newBorder rounded-[8px] bg-newTableHeader p-[24px] mobile:p-[16px] flex flex-col gap-[20px]">
    <div className="flex flex-wrap items-center gap-[12px]">
      <div className="text-[16px] font-[500]">{title}</div>
      <div className="flex-1 min-w-[160px] text-[13px] text-textItemBlur">
        {subtitle}
      </div>
      {badges}
    </div>
    {children}
  </div>
);

const ErrorText: FC<{ message?: string }> = ({ message }) =>
  message ? (
    <div className="text-[12px] text-red-400 leading-[1.4]">{message}</div>
  ) : null;

// A drop is always stopped, or the browser leaves the page to open the file
const dropHandlers = (enabled: boolean, onFile: (file: File) => void) => ({
  onDragOver: (e: DragEvent) => e.preventDefault(),
  onDrop: (e: DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (enabled && file) {
      onFile(file);
    }
  },
});

// Click to choose a file, or drop one on it when droppable
const FileChooser: FC<{
  onFile: (file: File) => void;
  droppable?: boolean;
  className?: string;
  children: ReactNode;
}> = ({ onFile, droppable, className, children }) => (
  <label
    className={clsx('cursor-pointer', className)}
    {...dropHandlers(!!droppable, onFile)}
  >
    <input
      type="file"
      accept=".svg,image/svg+xml"
      className="sr-only"
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // the same file can be chosen again after a remove
        e.target.value = '';
        if (file) {
          onFile(file);
        }
      }}
    />
    {children}
  </label>
);

const linkClass =
  'text-[12px] font-[600] text-btnPrimary hover:underline cursor-pointer';

export const BrandVisualIdentity: FC<{
  onDirtyChange: (dirty: boolean) => void;
}> = ({ onDirtyChange }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data, mutate } = useBrandDna();
  const { data: permissions } = useBrandPermissions();
  const { mutate: mutateExport } = useBrandExport();
  const [draft, setDraft] = useState<KitDraft | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(0);
  const previews = useRef(new Map<File, string>());

  const kit = data?.visualIdentity;
  const savedDraft = useMemo(() => (kit ? fromSaved(kit) : null), [kit]);
  const current = draft ?? savedDraft;
  const dirty = !!draft && !!kit && isDirty(draft, kit);
  const canEdit = !!permissions?.canEdit;
  // file controls are hidden while a save is in flight, it would drop them
  const editable = canEdit && !saving;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);

  const labels = useMemo(
    () => ({
      logos: {
        primary: {
          label: t('brand_logo_primary', 'Primary'),
          description: t(
            'brand_logo_primary_description',
            'Your main logo. Upload or drag & drop an SVG.'
          ),
        },
        icon: {
          label: t('brand_logo_icon', 'Icon'),
          description: t(
            'brand_logo_icon_description',
            'The symbol on its own, for avatars and small sizes.'
          ),
        },
        lightBackground: {
          label: t('brand_logo_light_background', 'Light background'),
          description: t(
            'brand_logo_light_background_description',
            'The version that works on white.'
          ),
        },
        monochrome: {
          label: t('brand_logo_monochrome', 'Monochrome'),
          description: t(
            'brand_logo_monochrome_description',
            'One color, for overlays on photos and video.'
          ),
        },
      } as Record<BrandLogoKey, { label: string; description: string }>,
      fonts: {
        headings: {
          label: t('brand_font_headings', 'Headings'),
          hint: t('brand_font_headings_hint', 'Titles, hooks, overlays'),
          sample: t(
            'brand_font_headings_sample',
            'Every post starts with a hook'
          ),
        },
        body: {
          label: t('brand_font_body', 'Body'),
          hint: t(
            'brand_font_body_hint',
            'Captions, descriptions, small print'
          ),
          sample: t(
            'brand_font_body_sample',
            'The quick brown fox jumps over the lazy dog. 0123456789'
          ),
        },
      } as Record<
        BrandFontRole,
        { label: string; hint: string; sample: string }
      >,
      colors: {
        primary: t('brand_color_primary', 'Primary'),
        secondary: t('brand_color_secondary', 'Secondary'),
        accent: t('brand_color_accent', 'Accent'),
        background: t('brand_color_background', 'Background'),
        surface: t('brand_color_surface', 'Surface'),
        text: t('brand_color_text', 'Text'),
      } as Record<BrandColorRole, string>,
    }),
    [t]
  );

  const fileMessage = useCallback(
    (file: File) => {
      const type = rasterOf(file);
      return type
        ? t(
            'brand_kit_raster',
            '{{file}} is a {{type}}. This slot only accepts SVG files.',
            { file: file.name, type }
          )
        : file.size > MAX_SVG_BYTES
        ? t(
            'brand_kit_too_big',
            'This SVG is over 200 KB. Upload a smaller file.'
          )
        : undefined;
    },
    [t]
  );

  // What the client can know is wrong, with the same keys as server errors
  const clientErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    if (!current) {
      return errors;
    }
    for (const role of COLOR_ROLES) {
      const value = current.colors[role];
      if (value && !HEX.test(value)) {
        errors[`colors.${role}`] = t(
          'brand_color_invalid',
          'Use 6 characters, 0–9 and A–F. Example: #D82D7E'
        );
      }
    }
    for (const role of FONT_ROLES) {
      const font = current.fonts[role];
      if (font.family && font.weight === null) {
        errors[`fonts.${role}`] = t(
          'brand_font_choose_weight',
          'Choose a weight for the {{role}} font.',
          { role: labels.fonts[role].label }
        );
      }
    }
    for (const key of LOGO_KEYS) {
      const file = current.logos[key].file;
      const message = file && fileMessage(file);
      if (message) {
        errors[`logos.${key}`] = message;
      }
    }
    const keys = new Set<string>();
    for (const element of current.elements) {
      const name = element.name.trim();
      const message = !name
        ? t('brand_element_name_required', 'Give this element a name.')
        : keys.has(elementKey(name))
        ? t(
            'brand_element_name_taken',
            'An element with this name already exists.'
          )
        : element.file
        ? fileMessage(element.file)
        : undefined;
      if (name) {
        keys.add(elementKey(name));
      }
      if (message) {
        errors[`element:${element.key}`] = message;
      }
    }
    if (current.elements.length > MAX_ELEMENTS) {
      errors.elements = t(
        'brand_elements_max',
        'You can add at most {{count}} Graphic Elements.',
        { count: MAX_ELEMENTS }
      );
    }
    return errors;
  }, [current, labels, fileMessage, t]);

  const errors = useMemo(
    () => ({ ...serverErrors, ...clientErrors }),
    [serverErrors, clientErrors]
  );
  const errorCount = Object.keys(errors).length;

  const cardErrors = useMemo(() => {
    const counts: Record<CardKey, number> = {
      logos: 0,
      typography: 0,
      colors: 0,
      elements: 0,
    };
    const unplaced: string[] = [];
    if (current) {
      for (const [key, message] of Object.entries(errors)) {
        const card = cardOf(key, current);
        if (card) {
          counts[card]++;
        } else {
          unplaced.push(message);
        }
      }
    }
    return { counts, unplaced };
  }, [errors, current]);

  // Blob URLs of chosen files, revoked once the file leaves the draft
  const preview = (file: File) => {
    let url = previews.current.get(file);
    if (!url) {
      url = URL.createObjectURL(file);
      previews.current.set(file, url);
    }
    return url;
  };

  useEffect(() => {
    const live = new Set<File>();
    if (draft) {
      LOGO_KEYS.forEach(
        (key) => draft.logos[key].file && live.add(draft.logos[key].file!)
      );
      draft.elements.forEach(
        (element) => element.file && live.add(element.file)
      );
    }
    previews.current.forEach((url, file) => {
      if (!live.has(file)) {
        URL.revokeObjectURL(url);
        previews.current.delete(file);
      }
    });
  });

  useEffect(
    () => () => {
      previews.current.forEach((url) => URL.revokeObjectURL(url));
      previews.current.clear();
    },
    []
  );

  // Loads only the chosen family and weight of each role
  useEffect(() => {
    if (!current) {
      return;
    }
    for (const role of FONT_ROLES) {
      const { family, weight } = current.fonts[role];
      if (!family || !weight) {
        continue;
      }
      const href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(
        family
      ).replace(/%20/g, '+')}:wght@${weight}&display=swap`;
      const loaded = Array.from(
        document.head.querySelectorAll('link[rel="stylesheet"]')
      ).some((link) => link.getAttribute('href') === href);
      if (!loaded) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        document.head.appendChild(link);
      }
    }
  }, [current?.fonts]);

  // Applies an edit and drops the server errors of what it touched; errors
  // that belong to no field go too, the next save checks again
  const update = useCallback(
    (change: (value: KitDraft) => KitDraft, touched: string[]) => {
      // a save in flight would drop the edit when it succeeds
      if (!savedDraft || saving) {
        return;
      }
      const next = change(draft ?? savedDraft);
      setDraft(next);
      setServerErrors((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(
            ([key]) => !touched.includes(key) && !!cardOf(key, next)
          )
        )
      );
    },
    [draft, savedDraft, saving]
  );

  // a pasted value without # is completed
  const setColor = (role: BrandColorRole, typed: string) => {
    const value = /^[0-9A-Fa-f]{6}$/.test(typed) ? `#${typed}` : typed;
    return update(
      (kitDraft) => ({
        ...kitDraft,
        colors: { ...kitDraft.colors, [role]: value },
      }),
      [`colors.${role}`]
    );
  };

  const setFamily = (role: BrandFontRole, family: string) =>
    update(
      (value) => {
        const weights =
          FONT_CATALOG.find((entry) => entry.family === family)?.weights || [];
        const weight = value.fonts[role].weight;
        return {
          ...value,
          fonts: {
            ...value.fonts,
            [role]: {
              family,
              weight:
                weight !== null && weights.includes(weight) ? weight : null,
            },
          },
        };
      },
      [`fonts.${role}`]
    );

  const setWeight = (role: BrandFontRole, weight: number | null) =>
    update(
      (value) => ({
        ...value,
        fonts: { ...value.fonts, [role]: { ...value.fonts[role], weight } },
      }),
      [`fonts.${role}`]
    );

  const setLogo = (key: BrandLogoKey, file: File | null) =>
    update(
      (value) => ({
        ...value,
        logos: {
          ...value.logos,
          [key]: { file, clear: !file && !!kit?.logos?.[key] },
        },
      }),
      [`logos.${key}`]
    );

  const setElement = (key: string, change: Partial<ElementDraft>) =>
    update(
      (value) => ({
        ...value,
        elements: value.elements.map((element) =>
          element.key === key ? { ...element, ...change } : element
        ),
      }),
      [`element:${key}`]
    );

  const removeElement = (key: string) =>
    update(
      (value) => ({
        ...value,
        elements: value.elements.filter((element) => element.key !== key),
      }),
      [`element:${key}`, 'elements']
    );

  const addElement = (file: File) =>
    update(
      (value) => ({
        ...value,
        elements: [
          ...value.elements,
          {
            key: `new-${nextKey.current++}`,
            name: [...file.name.replace(/\.svg$/i, '')].slice(0, 100).join(''),
            file,
            saved: null,
          },
        ],
      }),
      ['elements']
    );

  const discard = useCallback(() => {
    setDraft(null);
    setServerErrors({});
  }, []);

  const save = useCallback(async () => {
    if (!draft) {
      return;
    }
    const sent = draft.elements.map((element) => element.key);
    const body = new FormData();
    body.append(
      'kit',
      JSON.stringify({
        colors: Object.fromEntries(
          COLOR_ROLES.map((role) => [role, draft.colors[role] || null])
        ),
        fonts: Object.fromEntries(
          FONT_ROLES.map((role) => [
            role,
            draft.fonts[role].family
              ? {
                  family: draft.fonts[role].family,
                  weight: draft.fonts[role].weight,
                }
              : null,
          ])
        ),
        clear: LOGO_KEYS.filter(
          (key) => draft.logos[key].clear && !draft.logos[key].file
        ),
        elements: draft.elements.map((element) =>
          element.id
            ? { id: element.id, name: element.name }
            : { name: element.name }
        ),
      })
    );
    for (const key of LOGO_KEYS) {
      const file = draft.logos[key].file;
      if (file) {
        body.append(`logos.${key}`, file, file.name);
      }
    }
    draft.elements.forEach((element, index) => {
      if (element.file) {
        body.append(`elements.${index}`, element.file, element.file.name);
      }
    });

    setSaving(true);
    try {
      const response = await fetch('/brand-hub/visual-identity', {
        method: 'PUT',
        body,
      });

      if (!response.ok) {
        const refused = await response.json().catch(() => ({}));
        if (response.status === 400 && Array.isArray(refused?.errors)) {
          const mapped: Record<string, string> = {};
          for (const error of refused.errors) {
            const key = serverKey(String(error?.path ?? 'kit'), sent);
            mapped[key] = mapped[key] ?? String(error?.message ?? '');
          }
          setServerErrors(mapped);
          return;
        }
        const message = Array.isArray(refused?.message)
          ? refused.message.join(' ')
          : refused?.message;
        toaster.show(
          (typeof message === 'string' && message) ||
            t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
        return;
      }

      await mutate(await response.json(), { revalidate: false });
      setDraft(null);
      setServerErrors({});
      mutateExport();
    } catch (err) {
      toaster.show(
        t('brand_save_failed', 'The changes could not be saved.'),
        'warning'
      );
    } finally {
      setSaving(false);
    }
  }, [draft, mutate, mutateExport, fetch, t, toaster]);

  // an error body is cached as data too, editing it would overwrite the
  // stored kit on Save
  if (!kit || !current || !permissions || !kit.colors || !kit.logos) {
    return null;
  }

  const filledLogos = LOGO_KEYS.filter((key) =>
    current.logos[key].file
      ? true
      : !current.logos[key].clear && !!kit.logos[key]
  ).length;
  const setFonts = FONT_ROLES.filter(
    (role) => current.fonts[role].family && current.fonts[role].weight
  ).length;
  const setColors = COLOR_ROLES.filter((role) =>
    HEX.test(current.colors[role])
  ).length;

  const errorBadge = (card: CardKey) =>
    cardErrors.counts[card] ? (
      <Badge error={true}>
        {cardErrors.counts[card] === 1
          ? t('brand_kit_errors_one', '1 error')
          : t('brand_kit_errors', '{{count}} errors', {
              count: cardErrors.counts[card],
            })}
      </Badge>
    ) : null;

  const svgHint = (
    <div className="text-[12px] text-textItemBlur">
      {t(
        'brand_kit_plain_svg_hint',
        'Upload plain SVG files. In Inkscape use Save As > Plain SVG; in Illustrator use File > Export > Export As > SVG.'
      )}
    </div>
  );

  const updatedAt = kit.updatedAt;

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex flex-wrap items-center gap-[12px]">
        <div className="flex-1 min-w-[240px]">
          <h3 className="text-[20px]">
            {t('brand_visual_identity', 'Visual Identity')}
          </h3>
          <div className="text-textItemBlur mt-[4px]">
            {t(
              'brand_visual_identity_subtitle',
              'The fixed kit every post, image and video of this organization is built from. Everything here is set by hand.'
            )}
          </div>
        </div>
        {canEdit && (
          <>
            {dirty && (
              <>
                <span className="flex items-center gap-[6px] text-[13px] text-textItemBlur">
                  <span className="w-[8px] h-[8px] rounded-full bg-orange-400" />
                  {t('brand_unsaved_changes_title', 'Unsaved changes')}
                </span>
                <Button
                  secondary={true}
                  className="rounded-[8px]"
                  onClick={discard}
                  disabled={saving}
                >
                  {t('brand_discard', 'Discard')}
                </Button>
              </>
            )}
            <Button
              className="rounded-[8px]"
              onClick={save}
              disabled={!dirty || errorCount > 0}
              loading={saving}
            >
              {t('brand_save_changes', 'Save changes')}
            </Button>
          </>
        )}
      </div>

      {errorCount > 0 && (
        <div
          role="alert"
          className="border border-red-500 bg-red-500/10 rounded-[8px] px-[16px] py-[12px] flex flex-col gap-[6px]"
        >
          <div className="font-[600]">
            {errorCount === 1
              ? t(
                  'brand_kit_errors_banner_one',
                  '1 thing needs fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.'
                )
              : t(
                  'brand_kit_errors_banner',
                  '{{count}} things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.',
                  { count: errorCount }
                )}
          </div>
          {cardErrors.unplaced.map((message, index) => (
            <ErrorText key={index} message={message} />
          ))}
        </div>
      )}

      <KitCard
        title={t('brand_logos', 'Logos')}
        subtitle={t(
          'brand_logos_subtitle',
          'Four fixed slots. Replace a file to change a logo; slots cannot be added or renamed.'
        )}
        badges={
          <>
            {errorBadge('logos')}
            <Badge>{t('brand_kit_svg_only', 'SVG only')}</Badge>
            <Badge>
              {t('brand_logos_filled', '{{count}} of 4 filled', {
                count: filledLogos,
              })}
            </Badge>
          </>
        }
      >
        <div className="grid grid-cols-4 mobile:grid-cols-2 gap-[12px]">
          {LOGO_KEYS.map((key) => {
            const logo = current.logos[key];
            const saved = logo.clear ? null : kit.logos[key];
            const shown = logo.file
              ? {
                  name: logo.file.name,
                  url: preview(logo.file),
                  size: logo.file.size,
                }
              : saved;
            const error = errors[`logos.${key}`];
            const choose = (file: File) => setLogo(key, file);

            if (!shown) {
              const content = (
                <>
                  <span className="w-[36px] h-[36px] rounded-[8px] bg-newColColor text-newTextColor flex items-center justify-center">
                    <PlusIcon />
                  </span>
                  <span className="font-[600] text-newTextColor">
                    {labels.logos[key].label}
                  </span>
                  <span className="text-[12px]">
                    {labels.logos[key].description}
                  </span>
                </>
              );
              return (
                <div
                  key={key}
                  data-testid={`brand-logo-${key}`}
                  className="flex flex-col gap-[8px]"
                >
                  {editable ? (
                    <FileChooser
                      onFile={choose}
                      droppable={true}
                      className={clsx(
                        'h-[210px] border border-dashed rounded-[8px] flex flex-col items-center justify-center gap-[8px] text-center p-[12px] text-textItemBlur hover:bg-boxHover',
                        error ? 'border-red-500' : 'border-textItemBlur'
                      )}
                    >
                      {content}
                    </FileChooser>
                  ) : (
                    <div className="h-[210px] border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[8px] text-center p-[12px] text-textItemBlur">
                      {content}
                    </div>
                  )}
                  <ErrorText message={error} />
                </div>
              );
            }

            return (
              <div
                key={key}
                data-testid={`brand-logo-${key}`}
                className={clsx(
                  'border rounded-[8px] bg-newBgColorInner p-[12px] flex flex-col gap-[10px]',
                  error ? 'border-red-500' : 'border-newBorder'
                )}
                {...dropHandlers(editable, choose)}
              >
                <div
                  className={clsx(
                    'h-[110px] rounded-[6px] flex items-center justify-center p-[12px]',
                    key === 'lightBackground' ? 'bg-white' : 'bg-newColColor'
                  )}
                >
                  <img
                    src={shown.url}
                    alt={labels.logos[key].label}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="font-[600]">{labels.logos[key].label}</div>
                <div className="text-[12px] text-textItemBlur truncate">
                  {shown.name} ·{' '}
                  {t('brand_kit_size', '{{size}} KB', {
                    size: kilobytes(shown.size),
                  })}
                </div>
                <div className="flex flex-wrap gap-[12px]">
                  {editable && (
                    <FileChooser onFile={choose} className={linkClass}>
                      {t('brand_kit_replace', 'Replace')}
                    </FileChooser>
                  )}
                  {!logo.file && saved && (
                    <a
                      href={saved.url}
                      target="_blank"
                      rel="noreferrer"
                      download={saved.name}
                      className={linkClass}
                    >
                      {t('brand_kit_download', 'Download')}
                    </a>
                  )}
                  {editable && (
                    <button
                      type="button"
                      className={linkClass}
                      onClick={() => setLogo(key, null)}
                    >
                      {t('brand_kit_remove', 'Remove')}
                    </button>
                  )}
                </div>
                <ErrorText message={error} />
              </div>
            );
          })}
        </div>
        {svgHint}
      </KitCard>

      <KitCard
        title={t('brand_typography', 'Typography')}
        subtitle={t(
          'brand_typography_subtitle',
          'Two fixed roles. Posts and generated media use these fonts and nothing else.'
        )}
        badges={
          <>
            {errorBadge('typography')}
            <Badge>
              {t('brand_fonts_set', '{{count}} of 2 set', { count: setFonts })}
            </Badge>
          </>
        }
      >
        <div className="grid grid-cols-2 mobile:grid-cols-1 gap-[12px]">
          {FONT_ROLES.map((role) => {
            const font = current.fonts[role];
            const weights =
              FONT_CATALOG.find((entry) => entry.family === font.family)
                ?.weights || [];
            const error = errors[`fonts.${role}`];
            return (
              <div
                key={role}
                data-testid={`brand-font-${role}`}
                className={clsx(
                  'border rounded-[8px] bg-newBgColorInner p-[16px] flex flex-col gap-[14px]',
                  error ? 'border-red-500' : 'border-newBorder'
                )}
              >
                <div className="flex items-center gap-[8px]">
                  <div className="flex-1 font-[600]">
                    {labels.fonts[role].label}
                  </div>
                  <div className="text-[12px] text-textItemBlur">
                    {labels.fonts[role].hint}
                  </div>
                </div>
                <div className="flex gap-[10px]">
                  <select
                    aria-label={t('brand_font_family', 'Font family')}
                    value={font.family}
                    disabled={!canEdit || saving}
                    onChange={(e) => setFamily(role, e.target.value)}
                    className="flex-[1.6] min-w-0 bg-newBgColorInner h-[38px] border border-newTableBorder rounded-[8px] px-[10px] text-[14px] text-textColor"
                  >
                    <option value="">
                      {t('brand_font_select', 'Select a font')}
                    </option>
                    {FONT_CATALOG.map((entry) => (
                      <option key={entry.family} value={entry.family}>
                        {entry.family}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={t('brand_font_weight', 'Weight')}
                    value={font.weight === null ? '' : String(font.weight)}
                    disabled={!canEdit || saving || !font.family}
                    onChange={(e) =>
                      setWeight(
                        role,
                        e.target.value ? Number(e.target.value) : null
                      )
                    }
                    className="flex-1 min-w-0 bg-newBgColorInner h-[38px] border border-newTableBorder rounded-[8px] px-[10px] text-[14px] text-textColor"
                  >
                    <option value="">{t('brand_font_weight', 'Weight')}</option>
                    {weights.map((weight) => (
                      <option key={weight} value={String(weight)}>
                        {weight}{' '}
                        {WEIGHT_NAMES[weight]
                          ? t(WEIGHT_NAMES[weight][0], WEIGHT_NAMES[weight][1])
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div
                  className={clsx(
                    'rounded-[8px] bg-newColColor px-[16px] py-[18px] min-h-[72px] flex items-center',
                    !(font.family && font.weight) && 'text-textItemBlur'
                  )}
                  style={
                    font.family && font.weight
                      ? {
                          fontFamily: `"${font.family}", sans-serif`,
                          fontWeight: font.weight,
                          fontSize: role === 'headings' ? 24 : 15,
                        }
                      : undefined
                  }
                >
                  {!font.family
                    ? t('brand_font_choose', 'Choose a font to see it here.')
                    : !font.weight
                    ? t(
                        'brand_font_choose_weight_sample',
                        'Choose a weight to see the {{role}} font here.',
                        { role: labels.fonts[role].label }
                      )
                    : labels.fonts[role].sample}
                </div>
                <ErrorText message={error} />
              </div>
            );
          })}
        </div>
      </KitCard>

      <KitCard
        title={t('brand_colors', 'Colors')}
        subtitle={t(
          'brand_colors_subtitle',
          'Six fixed roles. Type a hex value to change a color.'
        )}
        badges={
          <>
            {errorBadge('colors')}
            <Badge>{t('brand_colors_hex', 'HEX')}</Badge>
            <Badge>
              {t('brand_colors_set', '{{count}} of 6 set', {
                count: setColors,
              })}
            </Badge>
          </>
        }
      >
        <div className="grid grid-cols-6 mobile:grid-cols-3 gap-[12px]">
          {COLOR_ROLES.map((role) => {
            const value = current.colors[role];
            const valid = HEX.test(value);
            const error = errors[`colors.${role}`];
            return (
              <div
                key={role}
                data-testid={`brand-color-${role}`}
                className="flex flex-col gap-[8px] min-w-0"
              >
                <div
                  data-testid={`brand-swatch-${role}`}
                  className={clsx(
                    'h-[72px] rounded-[8px] flex items-center justify-center text-[12px] text-textItemBlur',
                    !value
                      ? 'border border-dashed border-textItemBlur'
                      : valid
                      ? 'border border-newBorder'
                      : 'border border-red-500'
                  )}
                  style={valid ? { backgroundColor: value } : undefined}
                >
                  {!!value &&
                    !valid &&
                    t('brand_color_no_preview', 'No preview')}
                </div>
                <div className="font-[600]">{labels.colors[role]}</div>
                <input
                  type="text"
                  aria-label={labels.colors[role]}
                  value={value}
                  placeholder="#"
                  maxLength={7}
                  readOnly={!canEdit || saving}
                  onChange={(e) => setColor(role, e.target.value.trim())}
                  className={clsx(
                    'h-[36px] w-full rounded-[8px] px-[10px] font-mono text-[13px] bg-newBgColorInner outline-none border',
                    error ? 'border-red-500' : 'border-newBorder'
                  )}
                />
                <ErrorText message={error} />
              </div>
            );
          })}
        </div>
      </KitCard>

      <KitCard
        title={t('brand_graphic_elements', 'Graphic Elements')}
        subtitle={t(
          'brand_graphic_elements_subtitle',
          'Vector shapes used as overlays and decorations. They take the brand colors above.'
        )}
        badges={
          <>
            {errorBadge('elements')}
            <Badge>{t('brand_kit_svg_only', 'SVG only')}</Badge>
            <Badge>
              {current.elements.length === 1
                ? t('brand_elements_one', '1 element')
                : t('brand_elements_count', '{{count}} elements', {
                    count: current.elements.length,
                  })}
            </Badge>
          </>
        }
      >
        <ErrorText message={errors.elements} />
        {!current.elements.length ? (
          editable ? (
            <FileChooser
              onFile={addElement}
              droppable={true}
              className="border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[8px] text-center p-[32px] text-textItemBlur hover:bg-boxHover"
            >
              <span className="w-[36px] h-[36px] rounded-[8px] bg-newColColor text-newTextColor flex items-center justify-center">
                <PlusIcon />
              </span>
              <span className="font-[600] text-newTextColor">
                {t('brand_elements_empty', 'No graphic elements yet')}
              </span>
              <span className="text-[12px]">
                {t(
                  'brand_elements_empty_description',
                  'Upload SVG shapes, patterns or stickers. You can also drag & drop them here.'
                )}
              </span>
            </FileChooser>
          ) : (
            <div className="border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[8px] text-center p-[32px] text-textItemBlur">
              <span className="font-[600] text-newTextColor">
                {t('brand_elements_empty', 'No graphic elements yet')}
              </span>
            </div>
          )
        ) : (
          <div className="grid grid-cols-5 mobile:grid-cols-2 gap-[12px]">
            {current.elements.map((element) => {
              const error = errors[`element:${element.key}`];
              const url = element.file
                ? preview(element.file)
                : element.saved?.url;
              const replace = (file: File) => setElement(element.key, { file });
              return (
                <div
                  key={element.key}
                  data-testid={`brand-element-${element.key}`}
                  className={clsx(
                    'border rounded-[8px] bg-newBgColorInner p-[10px] flex flex-col gap-[8px] min-w-0',
                    error ? 'border-red-500' : 'border-newBorder'
                  )}
                  {...dropHandlers(editable, replace)}
                >
                  <div className="h-[96px] rounded-[6px] bg-newColColor flex items-center justify-center p-[10px]">
                    {!!url && (
                      <img
                        src={url}
                        alt={element.name}
                        className="max-w-full max-h-full object-contain"
                      />
                    )}
                  </div>
                  <input
                    type="text"
                    aria-label={t('brand_element_name', 'Element name')}
                    value={element.name}
                    maxLength={100}
                    readOnly={!canEdit || saving}
                    onChange={(e) =>
                      setElement(element.key, { name: e.target.value })
                    }
                    className={clsx(
                      'h-[32px] w-full rounded-[6px] px-[8px] text-[13px] font-[600] bg-transparent outline-none border',
                      canEdit ? 'border-newBorder' : 'border-transparent'
                    )}
                  />
                  <div className="text-[12px] text-textItemBlur truncate">
                    {element.file
                      ? `${element.file.name} · ${t(
                          'brand_kit_size',
                          '{{size}} KB',
                          { size: kilobytes(element.file.size) }
                        )}`
                      : element.saved
                      ? t('brand_kit_size', '{{size}} KB', {
                          size: kilobytes(element.saved.size),
                        })
                      : ''}
                  </div>
                  {editable && (
                    <div className="flex flex-wrap gap-[12px]">
                      <FileChooser onFile={replace} className={linkClass}>
                        {t('brand_kit_replace', 'Replace')}
                      </FileChooser>
                      <button
                        type="button"
                        className={linkClass}
                        onClick={() => removeElement(element.key)}
                      >
                        {t('brand_kit_remove', 'Remove')}
                      </button>
                    </div>
                  )}
                  <ErrorText message={error} />
                </div>
              );
            })}
            {editable && current.elements.length < MAX_ELEMENTS && (
              <FileChooser
                onFile={addElement}
                droppable={true}
                className="min-h-[180px] border border-dashed border-textItemBlur rounded-[8px] flex flex-col items-center justify-center gap-[8px] text-center p-[12px] text-textItemBlur hover:bg-boxHover"
              >
                <span className="w-[36px] h-[36px] rounded-[8px] bg-newColColor text-newTextColor flex items-center justify-center">
                  <PlusIcon />
                </span>
                <span className="font-[600] text-newTextColor">
                  {t('brand_elements_add', 'Add element')}
                </span>
              </FileChooser>
            )}
          </div>
        )}
        {svgHint}
      </KitCard>

      <div className="flex justify-end text-textItemBlur text-[12px]">
        {!updatedAt
          ? t('brand_not_saved', 'Not saved yet')
          : kit.updatedBy
          ? t('brand_last_saved_by', 'Last saved {{date}} by {{name}}', {
              date: dayjs(updatedAt).format('MMM D, YYYY HH:mm'),
              name: kit.updatedBy,
            })
          : t(
              'brand_last_saved_former',
              'Last saved {{date}} by a former member',
              { date: dayjs(updatedAt).format('MMM D, YYYY HH:mm') }
            )}
      </div>
    </div>
  );
};
