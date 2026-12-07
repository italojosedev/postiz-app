import dayjs from 'dayjs';
import {
  formatAdMoney,
  serverMessage,
} from '@gitroom/frontend/components/ads/ads.format';
import type { AdCurrency } from '@gitroom/frontend/components/ads/ads.hooks';
import type {
  SalesActionResult,
  SalesPeriod,
  SalesPlanRates,
} from '@gitroom/frontend/components/sales/sales.hooks';

export type ScoreTone = 'high' | 'mid' | 'low' | 'off';

export const formatSalesMoney = (cents: number, currency: string) =>
  formatAdMoney(cents, currency as AdCurrency, { whole: true });

// Each step needs the next one divided by its rate: contacts -> replies ->
// meetings -> proposals -> won
export const reverseFunnel = (
  goalCents: number,
  ticketCents: number,
  rates: SalesPlanRates,
  period: SalesPeriod
) => {
  const back = (next: number, rate: number) => Math.ceil((next * 100) / rate);
  const won = Math.ceil(goalCents / ticketCents);
  const proposals = back(won, rates.won);
  const meetings = back(proposals, rates.proposal);
  const replies = back(meetings, rates.meeting);
  const contacts = back(replies, rates.reply);
  const weeks = period === 'QUARTER' ? 13 : 4;
  return {
    won,
    proposals,
    meetings,
    replies,
    contacts,
    perWeek: Math.ceil(contacts / weeks),
  };
};

export const fitTone = (score: number, disqualified: boolean): ScoreTone =>
  disqualified ? 'off' : score >= 70 ? 'high' : score >= 40 ? 'mid' : 'low';

export const daysIn = (date: string | Date) =>
  Math.max(0, dayjs().diff(dayjs(date), 'day'));

// Mirrors the stages SalesService.moveStage treats as closed: a deal in one of
// them can no longer be moved
const CLOSED_STAGES = ['WON', 'LOST', 'CLOSED', 'REOPENED'];
export const isClosedStage = (stage: string | null) =>
  !!stage && CLOSED_STAGES.includes(stage);

// The reason a refused call gave, if it gave one
export const failureReason = (result: SalesActionResult<unknown>) =>
  'body' in result ? serverMessage(result.body) : '';
