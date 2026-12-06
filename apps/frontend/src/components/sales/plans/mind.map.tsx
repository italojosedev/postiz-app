'use client';

import {
  FC,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { SalesPlanBody } from '@gitroom/frontend/components/sales/sales.hooks';
import {
  formatSalesMoney,
  reverseFunnel,
} from '@gitroom/frontend/components/sales/sales.format';

export interface MapNode {
  label: string;
  // index of the line in the Markdown
  line: number;
  children: MapNode[];
}

const HEADING = /^(#{1,6})\s+(.*\S)\s*$/;
const ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*\S)\s*$/;
// what comes before the text of a heading or a list item
const PREFIX = /^(\s*(?:#{1,6}|[-*+]|\d+[.)])\s+)/;

// Headings nest by level; a list item nests under the nearest heading and, by
// its indent, under the item before it. Any other line is ignored.
export const markdownToTree = (markdown: string): MapNode[] => {
  const roots: MapNode[] = [];
  const headings: { level: number; node: MapNode }[] = [];
  const items: { indent: number; node: MapNode }[] = [];

  markdown.split('\n').forEach((text, line) => {
    const heading = HEADING.exec(text);
    if (heading) {
      const node: MapNode = { label: heading[2], line, children: [] };
      const level = heading[1].length;
      while (headings.length && headings[headings.length - 1].level >= level) {
        headings.pop();
      }
      (headings.length
        ? headings[headings.length - 1].node.children
        : roots
      ).push(node);
      headings.push({ level, node });
      items.length = 0;
      return;
    }
    const item = ITEM.exec(text);
    if (item) {
      const node: MapNode = { label: item[2], line, children: [] };
      const indent = item[1].replace(/\t/g, '    ').length;
      while (items.length && items[items.length - 1].indent >= indent) {
        items.pop();
      }
      const parent = items.length
        ? items[items.length - 1].node
        : headings.length
        ? headings[headings.length - 1].node
        : undefined;
      (parent ? parent.children : roots).push(node);
      items.push({ indent, node });
    }
  });
  return roots;
};

// Replaces the text of one line and keeps its marker and indent
export const replaceLine = (markdown: string, line: number, label: string) => {
  const lines = markdown.split('\n');
  const prefix = PREFIX.exec(lines[line])?.[1] ?? '';
  lines[line] = `${prefix}${label}`;
  return lines.join('\n');
};

const countAll = (node: MapNode): number =>
  node.children.reduce((sum, child) => sum + 1 + countAll(child), 0);

export type PlanFieldKey = 'goal' | 'icp' | 'funnel' | 'cadence';

export interface MapField {
  key: PlanFieldKey;
  label: string;
  lines: string[];
}

export type PlanValues = Pick<
  SalesPlanBody,
  | 'goalCents'
  | 'ticketCents'
  | 'currency'
  | 'period'
  | 'cycleDays'
  | 'rates'
  | 'icp'
>;

// Null while a number is missing or a rate is outside 1..100
export const planFunnel = (values: PlanValues) => {
  const { goalCents, ticketCents, rates, period } = values;
  const rated = Object.values(rates).every(
    (rate) => Number.isInteger(rate) && rate >= 1 && rate <= 100
  );
  return goalCents && ticketCents && rated
    ? reverseFunnel(goalCents, ticketCents, rates, period)
    : null;
};

// The read-only branches the structured fields of the plan make
export const useMapFields = (values: PlanValues): MapField[] => {
  const t = useT();
  const { goalCents, ticketCents, currency, period, cycleDays, icp } = values;
  const funnel = planFunnel(values);
  const money = (cents: number) => formatSalesMoney(cents, currency);
  const fields: MapField[] = [];

  const goal: string[] = [];
  if (goalCents) {
    goal.push(
      t('sales_map_goal', '{{goal}} / {{period}}', {
        goal: money(goalCents),
        period:
          period === 'QUARTER'
            ? t('sales_period_quarter_word', 'quarter')
            : t('sales_period_month_word', 'month'),
      })
    );
  }
  if (ticketCents) {
    goal.push(
      t('sales_map_ticket', 'Ticket {{ticket}}', { ticket: money(ticketCents) })
    );
  }
  fields.push({
    key: 'goal',
    label: t('sales_map_goal_label', 'Goal'),
    lines: goal,
  });

  const where = [
    icp.categories.join(', '),
    icp.city && icp.radiusKm
      ? t('sales_map_radius', 'Within {{radius}} km of {{city}}', {
          radius: icp.radiusKm,
          city: icp.city,
        })
      : icp.city,
    icp.exclude.length
      ? t('sales_map_exclude', 'Out: {{list}}', {
          list: icp.exclude.join(', '),
        })
      : '',
  ];
  fields.push({
    key: 'icp',
    label: t('sales_map_icp', 'ICP'),
    lines: where.filter((line): line is string => !!line),
  });

  fields.push({
    key: 'funnel',
    label: t('sales_map_funnel', 'Funnel'),
    lines: funnel
      ? [
          t(
            'sales_map_funnel_line',
            '{{won}} won ← {{proposals}} proposals ← {{meetings}} meetings ← {{replies}} replies ← {{contacts}} contacts · {{perWeek}} / week',
            funnel
          ),
        ]
      : [],
  });

  fields.push({
    key: 'cadence',
    label: t('sales_map_cadence', 'Cadence'),
    lines: cycleDays
      ? [t('sales_map_cycle', 'Sales cycle {{days}} days', { days: cycleDays })]
      : [],
  });
  return fields;
};

// Which branch is being edited and which are folded, shared by the map and the
// outline of a phone
export const useBranchState = (
  markdown: string,
  onMarkdown: (markdown: string) => void
) => {
  const [editing, setEditing] = useState<number | null>(null);
  const [folded, setFolded] = useState<number[]>([]);

  return {
    editing,
    folded,
    edit: (line: number) => setEditing(line),
    commit: (line: number, label: string) => {
      setEditing(null);
      const text = label.trim();
      if (text) {
        onMarkdown(replaceLine(markdown, line, text));
      }
    },
    cancel: () => setEditing(null),
    toggle: (line: number) =>
      setFolded(
        folded.includes(line)
          ? folded.filter((item) => item !== line)
          : [...folded, line]
      ),
  };
};

export type BranchState = ReturnType<typeof useBranchState>;

const InlineEdit: FC<{
  value: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}> = ({ value, onCommit, onCancel }) => {
  const [text, setText] = useState(value);

  return (
    <input
      autoFocus
      className="min-w-[160px] rounded-[6px] border border-btnPrimary bg-newBgColor px-[8px] py-[4px] text-[13px] text-newTextColor outline-none"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onCommit(text)}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'Enter') {
          onCommit(text);
        }
        if (event.key === 'Escape') {
          onCancel();
        }
      }}
    />
  );
};

// A Markdown branch: its label edits in place, and one with children folds
export const Branch: FC<{
  node: MapNode;
  state: BranchState;
  heading?: boolean;
}> = ({ node, state, heading }) => {
  const t = useT();
  const isFolded = state.folded.includes(node.line);
  const count = countAll(node);

  return (
    <div className="flex items-center gap-[6px]">
      {state.editing === node.line ? (
        <InlineEdit
          value={node.label}
          onCommit={(label) => state.commit(node.line, label)}
          onCancel={state.cancel}
        />
      ) : (
        <button
          type="button"
          onClick={() => state.edit(node.line)}
          className={clsx(
            'text-left text-[13px]',
            heading
              ? 'rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[6px] text-[14px]'
              : 'text-textItemBlur hover:text-newTextColor'
          )}
        >
          {node.label}
        </button>
      )}
      {!!count && (
        <button
          type="button"
          aria-label={
            isFolded
              ? t('sales_map_expand', 'Expand {{label}}', { label: node.label })
              : t('sales_map_collapse', 'Collapse {{label}}', {
                  label: node.label,
                })
          }
          onClick={() => state.toggle(node.line)}
          className="rounded-full bg-btnSimple px-[6px] text-[11px] leading-[18px]"
        >
          {isFolded ? `+${count}` : '−'}
        </button>
      )}
    </div>
  );
};

export const FieldBranch: FC<{
  field: MapField;
  onFocusField: (key: PlanFieldKey) => void;
}> = ({ field, onFocusField }) => (
  <button
    type="button"
    onClick={() => onFocusField(field.key)}
    className="flex items-center gap-[6px] rounded-[8px] border border-dashed border-btnPrimary bg-newBgColor px-[12px] py-[6px] text-[14px]"
  >
    <span className="size-[6px] rounded-full bg-btnPrimary" />
    {field.label}
  </button>
);

type Slot = 'only' | 'first' | 'middle' | 'last';

// The elbow that joins one child to the vertical line of its siblings
const Elbow: FC<{ slot: Slot }> = ({ slot }) => (
  <svg
    aria-hidden
    viewBox="0 0 24 100"
    preserveAspectRatio="none"
    className="absolute left-0 top-0 h-full w-[24px] text-newTableBorder"
  >
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      vectorEffect="non-scaling-stroke"
    >
      {slot !== 'only' && (
        <path
          vectorEffect="non-scaling-stroke"
          d={`M0 ${slot === 'first' ? 50 : 0} V ${slot === 'last' ? 50 : 100}`}
        />
      )}
      <path vectorEffect="non-scaling-stroke" d="M0 50 H24" />
    </g>
  </svg>
);

// A box with its children to the right, joined by SVG lines
const Tree: FC<{ box: ReactNode; kids: ReactNode[] }> = ({ box, kids }) => (
  <div className="flex items-center">
    <div className="shrink-0">{box}</div>
    {!!kids.length && (
      <div className="flex flex-col pl-[24px] relative">
        <svg
          aria-hidden
          viewBox="0 0 24 2"
          className="absolute left-0 top-1/2 h-[2px] w-[24px] -translate-y-1/2 text-newTableBorder"
        >
          <path
            d="M0 1 H24"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
        {kids.map((kid, index) => (
          <div key={index} className="relative py-[4px]">
            <Elbow
              slot={
                kids.length === 1
                  ? 'only'
                  : index === 0
                  ? 'first'
                  : index === kids.length - 1
                  ? 'last'
                  : 'middle'
              }
            />
            <div className="pl-[24px]">{kid}</div>
          </div>
        ))}
      </div>
    )}
  </div>
);

const MarkdownTree: FC<{
  node: MapNode;
  state: BranchState;
  depth: number;
}> = ({ node, state, depth }) => (
  <Tree
    box={<Branch node={node} state={state} heading={depth === 0} />}
    kids={
      state.folded.includes(node.line)
        ? []
        : node.children.map((child) => (
            <MarkdownTree
              key={child.line}
              node={child}
              state={state}
              depth={depth + 1}
            />
          ))
    }
  />
);

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;

// S#8, right column: the plan as a tree. Pan and zoom move a CSS transform.
export const MindMap: FC<{
  root: string;
  fields: MapField[];
  markdown: string;
  onMarkdown: (markdown: string) => void;
  onFocusField: (key: PlanFieldKey) => void;
  pan?: boolean;
}> = ({ root, fields, markdown, onMarkdown, onFocusField, pan }) => {
  const state = useBranchState(markdown, onMarkdown);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const tree = markdownToTree(markdown);

  // a native listener, as React's wheel listener cannot stop the page from
  // scrolling
  useEffect(() => {
    const element = frame.current;
    if (!pan || !element) {
      return;
    }
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setView((current) => ({
        ...current,
        k: Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, current.k * (event.deltaY < 0 ? 1.1 : 0.9))
        ),
      }));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [pan]);

  const move = (event: MouseEvent) => {
    if (drag.current) {
      const { x, y } = drag.current;
      drag.current = { x: event.clientX, y: event.clientY };
      setView((current) => ({
        ...current,
        x: current.x + event.clientX - x,
        y: current.y + event.clientY - y,
      }));
    }
  };

  const children = [
    ...fields.map((field) => (
      <Tree
        key={field.key}
        box={<FieldBranch field={field} onFocusField={onFocusField} />}
        kids={field.lines.map((line) => (
          <span key={line} className="text-[13px] text-textItemBlur">
            {line}
          </span>
        ))}
      />
    )),
    ...tree.map((node) => (
      <MarkdownTree key={node.line} node={node} state={state} depth={0} />
    )),
  ];

  return (
    <div
      ref={frame}
      className={clsx(
        'min-h-[420px] overflow-hidden',
        pan && 'cursor-grab active:cursor-grabbing'
      )}
      onMouseDown={(event) => {
        if (pan) {
          drag.current = { x: event.clientX, y: event.clientY };
        }
      }}
      onMouseMove={move}
      onMouseUp={() => (drag.current = null)}
      onMouseLeave={() => (drag.current = null)}
    >
      <div
        className="w-max origin-top-left p-[20px]"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
        }}
      >
        <Tree
          box={
            <div className="rounded-[8px] bg-btnPrimary px-[14px] py-[8px] text-[15px] font-[600] text-white">
              {root}
            </div>
          }
          kids={children}
        />
      </div>
    </div>
  );
};
