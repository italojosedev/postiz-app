'use client';

import { FC, KeyboardEvent, ReactNode } from 'react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCampaignView,
  AdDraftLineKey,
  AdDraftLineView,
  AdDraftNote,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import {
  AD_DRAFT_LINES,
  AdDraftFormValues,
  DraftLineValue,
  formLineValue,
  sameLineValue,
  useLineLabels,
  useLineText,
} from '@gitroom/frontend/components/ads/form/ai/draft.line.value';
import { useFailureTexts } from '@gitroom/frontend/components/ads/form/ai/draft.failure';

dayjs.extend(relativeTime);

type LineState = 'done' | 'current' | 'waiting' | 'failed' | 'empty';

// The skeleton of a line the agent has not reached, about as long as its value
const skeletons: Partial<Record<AdDraftLineKey, string[]>> = {
  platforms: ['w-[34%]'],
  copyShort: ['w-[58%]'],
  copyLong: ['w-[92%]', 'w-[46%]'],
  copyAggressive: ['w-[88%]', 'w-[30%]'],
};

export const Spinner: FC = () => (
  <span
    aria-hidden="true"
    className="inline-block h-[14px] w-[14px] shrink-0 animate-spin rounded-full border-2 border-ai/30 border-t-ai"
  />
);

const Skeleton: FC<{ lineKey: AdDraftLineKey }> = ({ lineKey }) =>
  lineKey === 'assets' ? (
    <span className="flex gap-[10px]">
      <i className="block h-[36px] w-[36px] rounded-[6px] bg-btnSimple" />
      <i className="block h-[36px] w-[36px] rounded-[6px] bg-btnSimple" />
    </span>
  ) : (
    <span className="flex flex-col gap-[9px] pt-[5px]">
      {(skeletons[lineKey] || ['w-[40%]']).map((width) => (
        <i
          key={width}
          className={`block h-[12px] rounded-[6px] bg-btnSimple ${width}`}
        />
      ))}
    </span>
  );

const useActivities = (org: string): Record<AdDraftLineKey, string> => {
  const t = useT();
  return {
    name: t('ads_draft_activity_name', 'Naming the campaign'),
    objective: t(
      'ads_draft_activity_objective',
      'Choosing the objective from your brief'
    ),
    dailyBudget: t(
      'ads_draft_activity_dailyBudget',
      'Fitting the daily budget inside the spending limit'
    ),
    landingUrl: t('ads_draft_activity_landingUrl', 'Finding the landing page'),
    audience: t(
      'ads_draft_activity_audience',
      'Reading the Brand Hub profile of {{org}}',
      { org }
    ),
    platforms: t('ads_draft_activity_platforms', 'Choosing the platforms'),
    copyShort: t('ads_draft_activity_copyShort', 'Writing the short copy'),
    copyLong: t('ads_draft_activity_copyLong', 'Writing the long copy'),
    copyAggressive: t(
      'ads_draft_activity_copyAggressive',
      'Writing the aggressive copy'
    ),
    assets: t(
      'ads_draft_activity_assets',
      'Picking images and videos from Media'
    ),
  };
};

// The notes of the lines the agent did not reason about (Ruling B-2)
const useNotes = (product: string): Record<AdDraftNote, string> => {
  const t = useT();
  return {
    BRIEF_URL: t('ads_draft_note_brief_url', 'From your brief.'),
    PRODUCT_URL: t(
      'ads_draft_note_product_url',
      'The page saved with the product {{product}}.',
      { product }
    ),
    PLATFORMS_ALL: t(
      'ads_draft_note_platforms_all',
      'Both platforms, until an ad account is connected.'
    ),
    ASSETS_PRODUCT: t(
      'ads_draft_note_assets_product',
      'Picked from Media: the files of the product {{product}}.',
      { product }
    ),
    ASSETS_NEWEST: t(
      'ads_draft_note_assets_newest',
      'Picked from Media: the newest files.'
    ),
    BUDGET_MINIMUM: t(
      'ads_draft_note_budget_minimum',
      'The minimum for both platforms, since the brief names no amount.'
    ),
    BUDGET_LOWERED: t(
      'ads_draft_note_budget_lowered',
      'Lowered to fit the spending limit.'
    ),
  };
};

// Line by line: which ones are written, being written, waiting or missing.
// While the agent writes, a line of the agent is written once this run wrote
// it (Draft again rewrites them from line 1); the lines before the line the
// run started at and the lines a person wrote are done
export const draftLineStates = (campaign: AdCampaignView) => {
  const draft = campaign.draft;
  const lines = draft?.lines || [];
  const failure = draft?.failure;
  const drafting = campaign.status === 'DRAFTING';
  const from = (draft?.from || 1) - 1;
  const startedAt = draft?.startedAt ? dayjs(draft.startedAt) : null;
  const written = AD_DRAFT_LINES.map((key, index) => {
    const line = lines.find((l) => l.key === key);
    return (
      !!line &&
      (!drafting ||
        line.author === 'HUMAN' ||
        index < from ||
        !startedAt ||
        !dayjs(line.writtenAt).isBefore(startedAt))
    );
  });
  const current = drafting
    ? AD_DRAFT_LINES.find((_key, index) => index >= from && !written[index])
    : undefined;
  return AD_DRAFT_LINES.map((key, index) => {
    const line = lines.find((l) => l.key === key);
    const state: LineState = written[index]
      ? 'done'
      : failure?.key === key
      ? 'failed'
      : key === current
      ? 'current'
      : drafting
      ? 'waiting'
      : 'empty';
    return { key, line, state };
  });
};

const Row: FC<{
  lineKey: AdDraftLineKey;
  state: LineState;
  label: string;
  highlight?: string;
  onClick?: () => void;
  children: ReactNode;
  aside?: ReactNode;
  // #20: the label and the pill on top, the value under them
  compact?: boolean;
}> = ({
  lineKey,
  state,
  label,
  highlight,
  onClick,
  children,
  aside,
  compact,
}) => {
  const keyDown = (e: KeyboardEvent) => {
    if (onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick();
    }
  };
  const muted = state === 'waiting' || state === 'empty';
  return (
    <div
      data-line={lineKey}
      data-state={state}
      {...(onClick
        ? { role: 'button', tabIndex: 0, onClick, onKeyDown: keyDown }
        : {})}
      className={`border-t border-newTableBorder leading-[1.5] first:border-t-0 ${
        compact
          ? 'flex flex-col gap-[6px] px-[14px] py-[12px]'
          : 'grid min-h-[52px] grid-cols-[140px_minmax(0,1fr)_170px] items-start gap-[16px] px-[20px] py-[14px]'
      } ${highlight || ''} ${
        onClick ? 'cursor-pointer hover:bg-boxHover' : ''
      } ${muted ? 'text-textItemBlur' : ''}`}
    >
      {compact ? (
        <div className="flex items-center gap-[8px]">
          <span className="flex-1 text-[12px] text-textItemBlur">{label}</span>
          {aside}
        </div>
      ) : (
        <span className="text-[13px] font-semibold">{label}</span>
      )}
      <div className="min-w-0">{children}</div>
      {!compact && <div className="flex justify-end">{aside}</div>}
    </div>
  );
};

// #7, #14 and #25: the lines of the agent draft. Values come from the form
// (Ruling B-9), so an unsaved change already shows "Edited by you"
export const DraftLines: FC<{
  campaign: AdCampaignView;
  values: AdDraftFormValues;
  userId: string;
  busy: boolean;
  onEdit: (key: AdDraftLineKey) => void;
  onRestore: (key: AdDraftLineKey, original: unknown) => void;
  onStop: () => void;
  // The phone layout of #20
  compact?: boolean;
}> = ({
  campaign,
  values,
  userId,
  busy,
  onEdit,
  onRestore,
  onStop,
  compact,
}) => {
  const t = useT();
  const org = campaign.organization.name;
  const draft = campaign.draft;
  const drafting = campaign.status === 'DRAFTING';
  const labels = useLineLabels();
  const activities = useActivities(org);
  const notes = useNotes(draft?.sources?.productName || '');
  const failureTexts = useFailureTexts(org);
  const known = [...values.assets, ...campaign.assets];
  const lineText = useLineText(campaign.currency, known);
  const rows = draftLineStates(campaign);
  const total = AD_DRAFT_LINES.length;
  const written = rows.filter(({ state }) => state === 'done').length;
  const started = draft?.startedAt ? dayjs(draft.startedAt).fromNow() : '';

  // How a written line looks next to what the form holds now
  const look = (line: AdDraftLineView) => {
    const shown = drafting
      ? line.value
      : formLineValue(line.key, line.copyId, values);
    const changed = !drafting && !sameLineValue(line.key, shown, line.value);
    const hasOriginal =
      line.originalAi !== null && line.originalAi !== undefined;
    const restored =
      changed && hasOriginal && sameLineValue(line.key, shown, line.originalAi);
    const human = changed ? !restored : line.author === 'HUMAN';
    const restorable =
      human &&
      hasOriginal &&
      !drafting &&
      !sameLineValue(line.key, shown, line.originalAi) &&
      (line.key !== 'assets' ||
        (line.originalAi as string[]).every((mediaId) =>
          known.some((asset) => asset.mediaId === mediaId)
        ));
    return { shown, changed, human, restorable };
  };

  // Lines this person changed: saved under their name, or changed here now
  const edited = rows.filter(({ line }) => {
    const seen = line && look(line);
    return seen && seen.human && (seen.changed || line?.editedById === userId);
  }).length;

  const header = drafting ? (
    <>
      <div className="flex items-center gap-[12px] border-b border-newTableBorder px-[20px] py-[14px]">
        <Spinner />
        <div className="flex-1">
          <b className="block text-[15px] font-semibold">
            {t('ads_draft_writing', 'Writing the draft')}
          </b>
          <small className="block text-[13px] text-textItemBlur">
            <span>
              {t('ads_draft_progress', '{{n}} of {{total}} lines', {
                n: written,
                total,
              })}
            </span>
            {started && (
              <span>
                {' · '}
                {t('ads_draft_started', 'started {{ago}}', { ago: started })}
              </span>
            )}
            <span>
              {' · '}
              {t('ads_draft_usually', 'usually under a minute')}
            </span>
          </small>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onStop}
          className="h-[36px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-semibold text-newTextColor disabled:opacity-50"
        >
          {t('ads_draft_stop', 'Stop')}
        </button>
      </div>
      <div className="h-[3px] bg-btnSimple">
        <div
          className="h-full bg-ai transition-all"
          style={{ width: `${(written / total) * 100}%` }}
        />
      </div>
    </>
  ) : (
    <div className="flex items-center gap-[12px] border-b border-newTableBorder px-[20px] py-[14px]">
      <div className="flex-1">
        <b className="block text-[15px] font-semibold">
          {draft?.failure
            ? t('ads_draft_unfinished', 'Draft, not finished')
            : t('ads_draft', 'Draft')}
        </b>
        <small className="block text-[13px] text-textItemBlur">
          {draft?.failure
            ? t('ads_draft_written', '{{n}} of {{total}} lines written', {
                n: written,
                total,
              })
            : compact
            ? [
                t('ads_draft_tap', 'Tap a line to change it.'),
                ...(edited > 0
                  ? [
                      t(
                        'ads_draft_edited_of',
                        '{{n}} of {{total}} edited by you.',
                        { n: edited, total }
                      ),
                    ]
                  : []),
              ].join(' ')
            : started
            ? t(
                'ads_draft_written_ago',
                'Written by the agent {{ago}}. Click a line to change it.',
                { ago: started }
              )
            : t(
                'ads_draft_written_click',
                'Written by the agent. Click a line to change it.'
              )}
        </small>
      </div>
      {!draft?.failure && !compact && (
        <span className="text-[13px] text-textItemBlur">
          <span>{t('ads_draft_count', '{{n}} lines', { n: written })}</span>
          {edited > 0 && (
            <>
              <span>{' · '}</span>
              <span>
                {t('ads_draft_edited_count', '{{n}} edited by you', {
                  n: edited,
                })}
              </span>
            </>
          )}
        </span>
      )}
    </div>
  );

  return (
    <section className="overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      {header}
      {rows.map(({ key, line, state }) => {
        if (state === 'current') {
          return (
            <Row
              key={key}
              lineKey={key}
              compact={compact}
              state={state}
              label={labels[key]}
              highlight="bg-boxHover"
            >
              <span className="flex items-center gap-[10px] text-textItemBlur">
                <Spinner />
                {activities[key]}
              </span>
            </Row>
          );
        }
        if (state === 'waiting') {
          return (
            <Row
              key={key}
              lineKey={key}
              compact={compact}
              state={state}
              label={labels[key]}
            >
              <Skeleton lineKey={key} />
            </Row>
          );
        }
        if (state === 'failed' && draft?.failure) {
          return (
            <Row
              key={key}
              lineKey={key}
              compact={compact}
              state={state}
              label={labels[key]}
              highlight="bg-[#f97066]/[0.06]"
              aside={
                <button
                  type="button"
                  onClick={() => onEdit(key)}
                  className="text-[13px] underline"
                >
                  {t('ads_draft_write_here', 'Write it here')}
                </button>
              }
            >
              <span className="text-[#f97066]">
                {t('ads_draft_line_failed', 'Could not be written')}
              </span>
              <small className="mt-[3px] block text-[12px] text-textItemBlur">
                {failureTexts.line[draft.failure.reason]}
              </small>
            </Row>
          );
        }
        if (state === 'empty' || !line) {
          return (
            <Row
              key={key}
              lineKey={key}
              compact={compact}
              state="empty"
              label={labels[key]}
            >
              {key === 'assets'
                ? t('ads_draft_not_picked', 'Not picked')
                : t('ads_draft_not_written', 'Not written')}
            </Row>
          );
        }

        const { shown, changed, human, restorable } = look(line);
        const why = line.rationale || (line.note ? notes[line.note] : '');
        return (
          <Row
            key={key}
            lineKey={key}
            compact={compact}
            state={state}
            label={labels[key]}
            highlight={human ? 'bg-boxHover' : ''}
            onClick={drafting ? undefined : () => onEdit(key)}
            aside={
              <MadeBy
                by={human ? 'human' : 'ai'}
                name={
                  !human
                    ? t('ads_ai_agent', 'AI agent')
                    : changed
                    ? t('ads_draft_edited_you', 'Edited by you')
                    : t('ads_edited_by_pill', 'Edited by {{name}}', {
                        name:
                          line.editedBy?.name ||
                          t('ads_made_by_people', 'People'),
                      })
                }
              />
            }
          >
            {shown === null || shown === undefined ? (
              <span className="text-textItemBlur">
                {t('ads_draft_removed', 'Removed')}
              </span>
            ) : (
              <DraftLineValue
                lineKey={key}
                value={shown}
                currency={campaign.currency}
                assets={known}
              />
            )}
            {!human && why && (
              <small className="mt-[3px] block text-[12px] text-textItemBlur">
                {why}
              </small>
            )}
            {restorable && (
              <small className="mt-[3px] block text-[12px] text-textItemBlur">
                {t('ads_draft_agent_wrote', 'The agent wrote: “{{text}}”', {
                  text: lineText(key, line.originalAi),
                })}{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRestore(key, line.originalAi);
                  }}
                  className="text-newTextColor underline"
                >
                  {t('ads_draft_restore', 'Restore')}
                </button>
              </small>
            )}
          </Row>
        );
      })}
    </section>
  );
};
