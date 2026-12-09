'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { SwipeDirection } from '@gitroom/frontend/components/approvals/mobile/use.swipe';
import {
  CheckmarkIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
} from '@gitroom/frontend/components/ui/icons';

// The classes are written in full so Tailwind finds them
export const roundActions = [
  {
    dir: 'left' as const,
    ring: 'border-[#f97066] text-[#f97066]',
    fill: 'bg-[#f97066] text-white',
    stamp: 'border-[#f97066] text-[#f97066]',
    size: 64,
  },
  {
    dir: 'down' as const,
    ring: 'border-[#ffac30] text-[#ffac30]',
    fill: 'bg-[#ffac30] text-white',
    stamp: 'border-[#ffac30] text-[#ffac30]',
    size: 52,
  },
  {
    dir: 'up' as const,
    ring: 'border-newTableTextFocused text-newTableTextFocused',
    fill: 'bg-newTableTextFocused text-white',
    stamp: 'border-newTableTextFocused text-newTableTextFocused',
    size: 52,
  },
  {
    dir: 'right' as const,
    ring: 'border-[#32d583] text-[#32d583]',
    fill: 'bg-[#32d583] text-white',
    stamp: 'border-[#32d583] text-[#32d583]',
    size: 64,
  },
];

const ActionIcon: FC<{ dir: SwipeDirection }> = ({ dir }) => {
  if (dir === 'left') {
    return <CloseIcon size={24} />;
  }
  if (dir === 'right') {
    return <CheckmarkIcon width={22} height={16} />;
  }
  return (
    <span className="flex flex-col items-center -space-y-[10px]">
      {dir === 'up' ? (
        <>
          <ChevronUpIcon size={22} />
          <ChevronUpIcon size={22} />
        </>
      ) : (
        <>
          <ChevronDownIcon size={22} />
          <ChevronDownIcon size={22} />
        </>
      )}
    </span>
  );
};

// The four round decision buttons, shared by the deck and the details sheet
export const RoundButtons: FC<{
  onDecide: (dir: SwipeDirection) => void;
  labels: Record<SwipeDirection, string>;
  disabled?: boolean;
  // The direction being dragged, the button grows and shows its release label
  active?: SwipeDirection | null;
  releases?: Record<SwipeDirection, string>;
  // The deck shows the labels under the buttons, the sheet keeps them for screen readers
  showLabels?: boolean;
  // The directions the card offers (C6-3); all four when left out
  allowed?: SwipeDirection[];
}> = ({
  onDecide,
  labels,
  disabled,
  active,
  releases,
  showLabels,
  allowed,
}) => (
  <div className="flex items-end justify-between px-[4px]">
    {roundActions
      .filter((action) => !allowed || allowed.includes(action.dir))
      .map((action) => {
        const isActive = active === action.dir;
        const size = action.size + (isActive ? 12 : 0);
        return (
          <button
            key={action.dir}
            type="button"
            aria-label={labels[action.dir]}
            disabled={disabled}
            onClick={() => onDecide(action.dir)}
            className="flex flex-col items-center gap-[6px] text-[12px] text-textItemBlur disabled:opacity-60"
          >
            <span
              style={{ width: size, height: size }}
              className={clsx(
                'rounded-full border-2 flex items-center justify-center transition-all',
                isActive ? action.fill : action.ring
              )}
            >
              <ActionIcon dir={action.dir} />
            </span>
            {showLabels && (
              <span className={clsx(isActive && action.ring)}>
                {isActive && releases
                  ? releases[action.dir]
                  : labels[action.dir]}
              </span>
            )}
          </button>
        );
      })}
  </div>
);
