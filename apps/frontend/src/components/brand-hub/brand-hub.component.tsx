'use client';

import React, {
  FC,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { SVGLine } from '@gitroom/frontend/components/launches/launches.component';
import { BrandDocumentEditor } from '@gitroom/frontend/components/brand-hub/brand.document.editor';
import { BrandContextExport } from '@gitroom/frontend/components/brand-hub/brand.context.export';
import { BrandVisualIdentity } from '@gitroom/frontend/components/brand-hub/brand.visual.identity';
import { BrandAudience } from '@gitroom/frontend/components/brand-hub/brand.audience';
import { BrandProducts } from '@gitroom/frontend/components/brand-hub/brand.products';
import { BrandCommentReplies } from '@gitroom/frontend/components/brand-hub/brand.comment.replies';
import { BrandEditors } from '@gitroom/frontend/components/brand-hub/brand.editors';
import { useBrandPermissions } from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

type BrandTab =
  | 'visual-identity'
  | 'brand-voice'
  | 'positioning'
  | 'audience'
  | 'products'
  | 'comment-replies'
  | 'context-export'
  | 'brand-editors';

export const BrandHubComponent: FC = () => {
  const t = useT();
  const router = useRouter();
  const url = useSearchParams();
  const dirty = useRef(false);
  const { data: permissions, error: permissionsError } = useBrandPermissions();
  const canManageEditors = !!permissions?.canManageEditors;

  const list = useMemo(
    () =>
      [
        {
          tab: 'visual-identity',
          label: t('brand_visual_identity', 'Visual Identity'),
        },
        { tab: 'brand-voice', label: t('brand_voice', 'Brand Voice') },
        { tab: 'positioning', label: t('brand_positioning', 'Positioning') },
        { tab: 'audience', label: t('brand_audience_tab', 'Audience') },
        { tab: 'products', label: t('brand_products', 'Products') },
        {
          tab: 'comment-replies',
          label: t('brand_comment_replies_tab', 'Comment replies'),
        },
        {
          tab: 'context-export',
          label: t('brand_context_export', 'Context Export'),
        },
        // only the members who can change the Brand Editors see the section
        ...(canManageEditors
          ? [
              {
                tab: 'brand-editors',
                label: t('brand_editors', 'Brand Editors'),
              },
            ]
          : []),
      ] as { tab: BrandTab; label: string }[],
    [t, canManageEditors]
  );

  // The Brand Editors tab is known before the permissions load, it falls
  // back below when they say no
  const [tab, setTab] = useState<BrandTab>(() => {
    const requested = url.get('tab');
    return requested === 'brand-editors' ||
      list.some((p) => p.tab === requested)
      ? (requested as BrandTab)
      : 'brand-voice';
  });

  useEffect(() => {
    if (
      tab === 'brand-editors' &&
      (permissions || permissionsError) &&
      !canManageEditors
    ) {
      setTab('brand-voice');
      router.replace('/brand?tab=brand-voice');
    }
  }, [tab, permissions, permissionsError, canManageEditors, router]);

  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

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
      dirty.current = false;
    }
    return leave;
  }, [t]);

  // Closing or reloading the browser tab
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty.current) {
        return;
      }
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  // Internal links, like the main menu, navigate on the client and never fire
  // beforeunload, so the click is stopped before it reaches them
  useEffect(() => {
    const click = async (event: MouseEvent) => {
      if (
        !dirty.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.(
        'a[href]'
      ) as HTMLAnchorElement | null;
      if (
        !anchor ||
        (anchor.target && anchor.target !== '_self') ||
        anchor.hasAttribute('download')
      ) {
        return;
      }
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (await confirmLeave()) {
        router.push(
          destination.pathname + destination.search + destination.hash
        );
      }
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, [confirmLeave]);

  const switchTab = useCallback(
    async (next: BrandTab) => {
      if (next === tab || !(await confirmLeave())) {
        return;
      }
      setTab(next);
      router.replace(`/brand?tab=${next}`);
    },
    [tab, confirmLeave]
  );

  return (
    <>
      <div className="bg-newBgColorInner p-[20px] mobile:p-[12px] flex flex-col transition-all w-[260px] mobile:w-full">
        <div className="flex flex-1 flex-col gap-[15px] mobile:flex-row mobile:gap-[8px] mobile:overflow-x-auto mobile:pb-[6px] scrollbar scrollbar-thumb-fifth scrollbar-track-newBgColor">
          {list.map(({ tab: tabKey, label }) => (
            <div
              key={tabKey}
              className={clsx(
                'cursor-pointer flex items-center gap-[12px] group/profile hover:bg-boxHover rounded-e-[8px] mobile:shrink-0 mobile:whitespace-nowrap mobile:rounded-[8px] mobile:px-[12px] mobile:py-[8px]',
                tabKey === tab && 'bg-boxHover'
              )}
              onClick={() => switchTab(tabKey)}
            >
              <div
                className={clsx(
                  'h-full w-[4px] rounded-s-[3px] opacity-0 group-hover/profile:opacity-100 transition-opacity mobile:hidden',
                  tabKey === tab && 'opacity-100'
                )}
              >
                <SVGLine />
              </div>
              {label}
            </div>
          ))}
        </div>
      </div>
      <div className="bg-newBgColorInner flex-1 min-w-0 flex-col flex p-[20px] mobile:p-[12px] gap-[12px]">
        {tab === 'brand-voice' || tab === 'positioning' ? (
          <BrandDocumentEditor
            key={tab}
            section={tab}
            onDirtyChange={setDirty}
          />
        ) : tab === 'visual-identity' ? (
          <BrandVisualIdentity key={tab} onDirtyChange={setDirty} />
        ) : tab === 'audience' ? (
          <BrandAudience key={tab} onDirtyChange={setDirty} />
        ) : tab === 'products' ? (
          <BrandProducts key={tab} onDirtyChange={setDirty} />
        ) : tab === 'comment-replies' ? (
          <BrandCommentReplies key={tab} onDirtyChange={setDirty} />
        ) : tab === 'context-export' ? (
          <BrandContextExport onOpenTab={switchTab} />
        ) : tab === 'brand-editors' && canManageEditors ? (
          <BrandEditors />
        ) : null}
      </div>
    </>
  );
};
