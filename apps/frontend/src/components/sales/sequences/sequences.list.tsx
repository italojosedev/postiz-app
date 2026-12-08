'use client';

import { FC } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { MobileSetupNote } from '@gitroom/frontend/components/sales/mobile.setup.note';
import { useSequences } from '@gitroom/frontend/components/sales/sales.hooks';

export const SequencesList: FC = () => {
  const t = useT();
  const mobile = useIsMobile();
  const { data: sequences } = useSequences();

  return (
    <SalesLayout active="sequences">
      {mobile ? (
        <MobileSetupNote />
      ) : (
        <>
          <div className="flex items-center gap-[12px]">
            <h3 className="flex-1 text-[18px]">
              {t('sales_sequences', 'Sequences')}
            </h3>
            <Link
              href="/sales/sequences/new"
              className="flex h-[40px] items-center rounded-[8px] bg-btnPrimary px-[16px] font-[600] text-white"
            >
              {t('sales_new_sequence', 'New sequence')}
            </Link>
          </div>
          <p className="text-[13px] text-textItemBlur">
            {t(
              'sales_sequences_note',
              'Each due step becomes a message in the Outbox. Nothing is sent until a person approves it.'
            )}
          </p>
          {sequences && !sequences.length && (
            <span className="text-[13px] text-textItemBlur">
              {t('sales_no_sequences', 'No sequences yet.')}
            </span>
          )}
          <div className="grid grid-cols-2 gap-[12px]">
            {(sequences || []).map((sequence) => (
              <Link
                key={sequence.id}
                href={`/sales/sequences/${sequence.id}`}
                className="flex flex-col gap-[6px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px]"
              >
                <b className="text-[15px] font-[600]">{sequence.name}</b>
                <span className="text-[13px] text-textItemBlur">
                  {[
                    t('sales_sequence_steps', '{{n}} steps', {
                      n: sequence.steps,
                    }),
                    t('sales_sequence_enrolled', '{{n}} enrolled', {
                      n: sequence.activeEnrollments,
                    }),
                    t('sales_sequence_replies', '{{n}} replies', {
                      n: sequence.replies,
                    }),
                  ].join(' · ')}
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
    </SalesLayout>
  );
};
