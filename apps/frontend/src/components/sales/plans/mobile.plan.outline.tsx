'use client';

import { FC } from 'react';
import {
  Branch,
  BranchState,
  FieldBranch,
  MapNode,
  markdownToTree,
  PlanFieldKey,
  PlanValues,
  useBranchState,
  useMapFields,
} from '@gitroom/frontend/components/sales/plans/mind.map';

const Outline: FC<{ node: MapNode; state: BranchState; depth: number }> = ({
  node,
  state,
  depth,
}) => (
  <div className="flex flex-col gap-[6px]">
    <Branch node={node} state={state} heading={depth === 0} />
    {!!node.children.length && !state.folded.includes(node.line) && (
      <div className="ml-[8px] flex flex-col gap-[6px] border-l border-newTableBorder pl-[12px]">
        {node.children.map((child) => (
          <Outline
            key={child.line}
            node={child}
            state={state}
            depth={depth + 1}
          />
        ))}
      </div>
    )}
  </div>
);

// Mobile (20): the mind map as an outline, with no pan or zoom
export const MobilePlanOutline: FC<{
  values: PlanValues;
  markdown: string;
  onMarkdown: (markdown: string) => void;
  onFocusField: (key: PlanFieldKey) => void;
}> = ({ values, markdown, onMarkdown, onFocusField }) => {
  const fields = useMapFields(values);
  const state = useBranchState(markdown, onMarkdown);

  return (
    <div className="flex flex-col gap-[10px]">
      {fields.map((field) => (
        <div key={field.key} className="flex flex-col gap-[6px]">
          <FieldBranch field={field} onFocusField={onFocusField} />
          {!!field.lines.length && (
            <div className="ml-[8px] flex flex-col gap-[6px] border-l border-newTableBorder pl-[12px]">
              {field.lines.map((line) => (
                <span key={line} className="text-[13px] text-textItemBlur">
                  {line}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
      {markdownToTree(markdown).map((node) => (
        <Outline key={node.line} node={node} state={state} depth={0} />
      ))}
    </div>
  );
};
