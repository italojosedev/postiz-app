'use client';

import { FC, useEffect, useRef, useState } from 'react';
import DrawChart from 'chart.js/auto';
import dayjs from 'dayjs';
import useCookie from 'react-use-cookie';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { AdMetricsView } from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdRoas } from '@gitroom/frontend/components/ads/ads.format';

const hourLabel = (hour: string) => dayjs(hour).format('MMM D, h:mm A');

// C3-19 (#4 / #18): for each hour of the range, the ROAS of the 48 hours
// ending there, which is what the loss alert watches, against the 1.0
// break-even. "View as table" reads the same hours as rows
export const RoasChart: FC<{
  hours: AdMetricsView['roasHours'];
  mobile?: boolean;
}> = ({ hours, mobile }) => {
  const t = useT();
  const [mode] = useCookie('mode', 'dark');
  const [table, setTable] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const chart = useRef<null | DrawChart>(null);
  const none = t('ads_none', '—');

  useEffect(() => {
    if (table || !ref.current) {
      return;
    }
    chart.current = new DrawChart(ref.current, {
      type: 'line',
      options: {
        maintainAspectRatio: false,
        responsive: true,
        interaction: {
          mode: 'index',
          intersect: false,
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: mode === 'dark' ? '#2b2b2b' : '#e7e9eb' },
          },
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: mobile ? 3 : 7 },
          },
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            enabled: true,
            backgroundColor: mode === 'dark' ? '#1e1d1d' : '#fff',
            titleColor: mode === 'dark' ? '#fff' : '#000',
            bodyColor: mode === 'dark' ? '#9c9c9c' : '#777',
            borderColor: mode === 'dark' ? '#2b2b2b' : '#e7e9eb',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            displayColors: false,
            callbacks: {
              // ROAS reads as everywhere else, one decimal floored; the
              // break-even line is its label alone
              label: (item) =>
                item.datasetIndex === 0
                  ? `${item.dataset.label}: ${
                      item.parsed.y === null
                        ? none
                        : formatAdRoas(item.parsed.y).text
                    }`
                  : item.dataset.label || '',
            },
          },
        },
      },
      data: {
        labels: hours.map(({ hour }) => hourLabel(hour)),
        datasets: [
          {
            label: t('ads_column_roas', 'ROAS'),
            // an hour without spend has no ROAS: the line breaks there
            data: hours.map(({ roas }) => roas),
            borderColor: 'rgb(97, 43, 211)',
            borderWidth: 2,
            tension: 0.4,
            pointRadius: 0,
            pointHoverRadius: 5,
            spanGaps: false,
          },
          {
            label: t('ads_roas_break_even', 'Break-even 1.0'),
            data: hours.map(() => 1),
            borderColor: '#f97066',
            borderWidth: 1.5,
            borderDash: [6, 5],
            pointRadius: 0,
            pointHoverRadius: 0,
          },
        ],
      },
    });
    return () => {
      chart?.current?.destroy();
    };
  }, [hours, table, mode, mobile, none]);

  return (
    <div className="flex flex-col overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="flex items-center gap-[12px] border-b border-newTableBorder px-[14px] py-[12px] md:px-[20px] md:py-[14px]">
        <span className="flex flex-1 flex-col">
          <b className="text-[15px] font-semibold">
            {t('ads_roas_chart', 'ROAS, all variants')}
          </b>
          <small className="text-[12px] text-textItemBlur md:text-[13px]">
            {mobile
              ? t('ads_roas_chart_note_short', 'Hourly. Break-even is 1.0.')
              : t(
                  'ads_roas_chart_note',
                  'Revenue divided by spend, hourly. Break-even is 1.0.'
                )}
          </small>
        </span>
        <button
          type="button"
          aria-pressed={table}
          onClick={() => setTable(!table)}
          className="shrink-0 text-[13px] text-textItemBlur"
        >
          {table
            ? t('ads_view_as_chart', 'View as chart')
            : t('ads_view_as_table', 'View as table')}
        </button>
      </div>
      {table ? (
        <div
          data-testid="roas-table"
          className="flex max-h-[320px] flex-col overflow-y-auto text-[13px]"
        >
          <div className="sticky top-0 grid grid-cols-[minmax(0,1fr)_80px] gap-[12px] bg-newTableHeader px-[14px] py-[10px] text-[12px] text-textItemBlur md:px-[20px]">
            <span>{t('ads_column_hour', 'Hour')}</span>
            <span className="text-end">{t('ads_column_roas', 'ROAS')}</span>
          </div>
          {hours.map(({ hour, roas }) => (
            <div
              key={hour}
              className="grid grid-cols-[minmax(0,1fr)_80px] gap-[12px] border-t border-newTableBorder px-[14px] py-[8px] md:px-[20px]"
            >
              <span>{hourLabel(hour)}</span>
              <span className="text-end tabular-nums">
                {roas === null ? none : formatAdRoas(roas).text}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`px-[10px] py-[12px] md:px-[20px] md:py-[16px] ${
            mobile ? 'h-[180px]' : 'h-[260px]'
          }`}
        >
          <canvas
            ref={ref}
            role="img"
            aria-label={t('ads_roas_chart', 'ROAS, all variants')}
            className="h-full w-full"
          />
        </div>
      )}
    </div>
  );
};
