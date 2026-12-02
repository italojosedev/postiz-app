'use client';

import React, { FC, useCallback, useState } from 'react';
import { useLangGraphInterrupt } from '@copilotkit/react-core';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const TOOL_APPROVAL = 'mastra_tool_approval';

type Approval = { toolName: string; args: unknown };
type Answer = { approved: boolean };

// The bridge sends the approval as a standard interrupt (details under
// metadata.mastra) or as the legacy on_interrupt value
export const approvalOf = (value: any): Approval | null => {
  let event = value;
  if (typeof event === 'string') {
    try {
      event = JSON.parse(event);
    } catch {
      return null;
    }
  }

  const details =
    event?.metadata?.mastra?.type === TOOL_APPROVAL
      ? event.metadata.mastra
      : event?.type === TOOL_APPROVAL
      ? event
      : null;

  if (!details || typeof details.toolName !== 'string') {
    return null;
  }

  return { toolName: details.toolName, args: details.args };
};

// deletePostTool -> Delete post
export const actionName = (toolName: string) => {
  const words = toolName
    .replace(/Tool$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const argsText = (args: unknown) => {
  if (typeof args === 'string') {
    return args;
  }
  try {
    return JSON.stringify(args ?? {}, null, 2);
  } catch {
    return String(args);
  }
};

export const ApprovalPrompt: FC<{
  approval: Approval;
  answer: (answer: Answer) => void;
}> = ({ approval, answer }) => {
  const t = useT();
  const [answered, setAnswered] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  const reply = useCallback(
    (approved: boolean) => () => {
      if (answered) {
        return;
      }
      setAnswered(true);
      answer({ approved });
    },
    [answered, answer]
  );

  return (
    <div
      data-testid="agent-approval"
      className="w-full flex flex-col gap-[12px] p-[16px] my-[8px] border border-newBorder rounded-[8px] bg-newBgColorInner text-textColor"
    >
      <div className="flex flex-col gap-[4px]">
        <div className="text-[14px] font-[600]">
          {t('agent_approval_title', 'Approve this action?')}
        </div>
        <div data-testid="agent-approval-action" className="text-[14px]">
          {actionName(approval.toolName)}
        </div>
      </div>
      <div className="flex flex-col gap-[8px] text-[12px] text-textItemBlur">
        <button
          type="button"
          aria-expanded={showDetails}
          className="cursor-pointer select-none w-fit text-start"
          onClick={() => setShowDetails((value) => !value)}
        >
          {t('agent_approval_details', 'Details')}
        </button>
        {showDetails && (
          <div className="p-[10px] rounded-[8px] bg-newColColor whitespace-pre-wrap break-words font-mono">
            {argsText(approval.args)}
          </div>
        )}
      </div>
      <div className="flex gap-[8px] justify-end">
        <Button
          secondary={true}
          className="rounded-[8px]"
          disabled={answered}
          onClick={reply(false)}
        >
          {t('agent_approval_decline', 'Decline')}
        </Button>
        <Button
          className="rounded-[8px]"
          disabled={answered}
          onClick={reply(true)}
        >
          {t('agent_approval_approve', 'Approve')}
        </Button>
      </div>
    </div>
  );
};

// Tools that delete or change data wait for the user's answer in the chat,
// only this resolve can approve them, never the text of a message
export const AgentApproval: FC = () => {
  useLangGraphInterrupt({
    agentId: 'postiz',
    enabled: ({ eventValue }) => !!approvalOf(eventValue),
    render: ({ event, resolve }) => {
      const approval = approvalOf(event.value);
      if (!approval) {
        return '';
      }

      return (
        <ApprovalPrompt
          approval={approval}
          // the v1 types only allow a string, the bridge reads { approved }
          answer={resolve as unknown as (answer: Answer) => void}
        />
      );
    },
  });

  return null;
};
