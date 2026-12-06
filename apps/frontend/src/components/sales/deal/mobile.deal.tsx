'use client';

import { FC } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useSalesDeal } from '@gitroom/frontend/components/sales/sales.hooks';
import { DealBody } from '@gitroom/frontend/components/sales/deal/deal.panel';
import { CloseIcon } from '@gitroom/frontend/components/ui/icons';

// Mobile (#23): the deal as a full screen
export const MobileDeal: FC<{
  id: string;
  onClose: () => void;
  onOpen: (id: string) => void;
}> = ({ id, onClose, onOpen }) => {
  const t = useT();
  const { data: deal } = useSalesDeal(id);

  return (
    <div className="fixed inset-0 z-[200] overflow-auto bg-newBgColorInner p-[16px] flex flex-col gap-[16px]">
      <div className="flex items-center gap-[12px]">
        <button
          type="button"
          aria-label={t('sales_close', 'Close')}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
        <b className="flex-1 text-[18px] font-[600]">
          {t('sales_deal', 'Deal')}
        </b>
        {deal && (
          <Link
            href={`/sales/companies/${deal.company.id}`}
            className="text-[14px] underline"
          >
            {t('sales_company', 'Company')}
          </Link>
        )}
      </div>
      {deal && (
        <DealBody
          key={`${deal.id}:${deal.valueCents}:${deal.nextAction}:${deal.nextActionAt}`}
          deal={deal}
          onOpen={onOpen}
        />
      )}
    </div>
  );
};
