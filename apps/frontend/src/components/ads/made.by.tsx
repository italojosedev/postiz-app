'use client';

import { FC } from 'react';

// The authorship pill: pink sparkle for the AI agent, grey person for people
export const MadeBy: FC<{ by: 'ai' | 'human'; name: string }> = ({
  by,
  name,
}) => {
  return (
    <span
      data-by={by}
      className={`inline-flex items-center gap-[5px] h-[22px] px-[8px] rounded-full text-[11px] font-semibold leading-none whitespace-nowrap ${
        by === 'ai' ? 'bg-ai/20 text-ai' : 'bg-btnSimple text-textItemBlur'
      }`}
    >
      {by === 'ai' ? (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          className="shrink-0"
        >
          <path
            d="M7 1.5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5 1.5-4Z"
            fill="currentColor"
          />
          <path
            d="M12.7 10.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"
            fill="currentColor"
          />
        </svg>
      ) : (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          className="shrink-0"
        >
          <circle
            cx="8"
            cy="5"
            r="2.8"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M2.5 14c.6-2.7 2.8-4.2 5.5-4.2s4.9 1.5 5.5 4.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )}
      <span className="text-newTextColor">{name}</span>
    </span>
  );
};
