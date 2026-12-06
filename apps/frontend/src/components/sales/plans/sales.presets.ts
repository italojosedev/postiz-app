import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  SalesPlanIcp,
  SalesPlanRates,
} from '@gitroom/frontend/components/sales/sales.hooks';

export const PRESET_NOTE =
  'Starting values — replace with your own after 30 days.';

export interface SalesPreset {
  // matches PLAN_PRESETS of the backend DTO
  id: string;
  name: string;
  description: string;
  tags: string[];
  icp: SalesPlanIcp;
  rates: SalesPlanRates;
  markdown: string;
}

const md = (...lines: string[]) => [PRESET_NOTE, ...lines].join('\n');

// The rates are the share that moves on to the next step (contacts -> replies
// -> meetings -> proposals -> won), taken from the research report "Prospecção
// e vendas por segmento", section "Os quatro quadrantes" and the SaaS and
// Postiz sections. The report has no verified rate per step, so the split
// between steps is a planning hypothesis, not a benchmark.
export const SALES_PRESETS: SalesPreset[] = [
  {
    id: 'digital_services',
    name: 'Digital services',
    description:
      'Agencies, freelancers, devs. Opens with a free audit or a preview site, then a fixed-scope pack.',
    tags: ['Audit first', 'Retainer'],
    icp: {
      categories: ['Small business without a website', 'Local business'],
      exclude: ['Closed permanently', 'Already a customer'],
    },
    // report: 100 qualified contacts -> 15 to 25 replies, 5 to 10 meetings,
    // 1 to 3 contracts (20 -> 7.6 -> 5.3 -> 2.1)
    rates: { reply: 20, meeting: 38, proposal: 70, won: 40 },
    markdown: md(
      '## Offers',
      '- Free diagnosis or preview site first',
      '- Fixed-scope pack, then a retainer with a minimum term',
      '## Cadence',
      '- D1 short e-mail with the audit',
      '- D3 call',
      '- D5 e-mail written as a reply',
      '- WhatsApp only after they reply',
      '## Objections',
      '- We already have someone: offer the audit anyway',
      '- No budget: the smallest fixed-scope pack',
      '## Recovery & LGPD',
      '- Exit interview and a check-in after 60 to 90 days',
      '- Origin sentence and one-click opt-out on every e-mail'
    ),
  },
  {
    id: 'digital_products',
    name: 'Digital products',
    description:
      'Courses, templates, memberships. Inbound and checkout recovery: expired Pix, declined card, boleto.',
    tags: ['Recovery', 'Order bump'],
    icp: {
      categories: ['Course creator', 'Template seller'],
      exclude: ['Already a customer'],
    },
    // report: fewer than 30% of those who reach checkout buy (won 30); a first
    // launch converts 2 to 5% (40 x 40 x 50 x 30 = 2.4%)
    rates: { reply: 40, meeting: 40, proposal: 50, won: 30 },
    markdown: md(
      '## Offers',
      '- Main offer, order bump, one-click upsell, downsell',
      '## Cadence',
      '- Expired Pix: resend within minutes',
      '- Declined card: contact within 30 minutes',
      '- Boleto: 24 hours after issue and the day before it expires',
      '- Abandoned cart: at 30 minutes, 24 hours and 48 hours',
      '## Objections',
      '- Not sure it fits me: show the free lesson',
      '## Recovery & LGPD',
      '- Opt-in for WhatsApp collected at checkout'
    ),
  },
  {
    id: 'physical_services',
    name: 'Physical services',
    description:
      'Clinics, salons, gyms, workshops. Local radius, Google rating, two-way reminders and "we miss you".',
    tags: ['Local radius', 'Win-back 60–90 d'],
    icp: {
      categories: ['Clinic', 'Salon', 'Gym', 'Workshop'],
      radiusKm: 10,
      exclude: ['Closed permanently', 'Franchise network'],
    },
    // report: no verified rate; the first contact is an answer in under 5
    // minutes on WhatsApp. Hypothesis for a local first-visit offer.
    rates: { reply: 25, meeting: 40, proposal: 60, won: 50 },
    markdown: md(
      '## Offers',
      '- First visit or trial class free',
      '- Quote by photo',
      '## Cadence',
      '- Answer on WhatsApp in under 5 minutes',
      '- Two-way reminder with Confirm and Reschedule buttons',
      '- We miss you at the natural interval: 30 to 60 days for a salon, 14 to 21 days without check-in for a gym',
      '## Objections',
      '- Reviews: reply to every Google review',
      '## Recovery & LGPD',
      '- Win-back after 60 to 90 days',
      '- One-click opt-out on every message'
    ),
  },
  {
    id: 'physical_products',
    name: 'Physical products',
    description:
      'Retail, D2C, wholesale. Abandoned cart at 1 h, 24 h and 48 h; RFM reactivation; cashback with expiry.',
    tags: ['RFM', 'Cart recovery'],
    icp: {
      categories: ['Retail store', 'D2C brand'],
      exclude: ['Already a customer'],
    },
    // report (Nuvemshop Radar D2C): 2.35% of chat conversations became an
    // order (40 x 50 x 30 x 40 = 2.4%)
    rates: { reply: 40, meeting: 50, proposal: 30, won: 40 },
    markdown: md(
      '## Offers',
      '- Free shipping, Pix discount, kit',
      '## Cadence',
      '- Abandoned cart at 1 hour, 24 hours and 48 to 72 hours',
      '- Ad or Instagram with click to WhatsApp',
      '## Recovery & LGPD',
      '- RFM segments for reactivation',
      '- Cashback with an expiry date'
    ),
  },
  {
    id: 'marketing_creative',
    name: 'Marketing / creative',
    description:
      'Selling posts and art to local businesses: a sample feed made in Postiz opens the conversation.',
    tags: ['Sample feed', 'Per brand'],
    icp: {
      categories: ['Local business with a dormant profile'],
      exclude: ['Closed permanently', 'Already a customer'],
    },
    // report: same funnel as digital services, with the mock-up as the first
    // "yes"; a hypothesis
    rates: { reply: 20, meeting: 40, proposal: 70, won: 40 },
    markdown: md(
      '## Offers',
      '- Free sample feed: 3 to 9 posts in their brand',
      '- Monthly pack per brand',
      '## Cadence',
      '- D1 e-mail with the feed mock-up and a WhatsApp link',
      '- D3 call',
      '- D5 e-mail written as a reply',
      '- WhatsApp only after they reply',
      '## Objections',
      '- We post ourselves: show the side-by-side with their current feed',
      '## Recovery & LGPD',
      '- Origin sentence and one-click opt-out on every e-mail'
    ),
  },
  {
    id: 'saas',
    name: 'SaaS',
    description:
      'Trial without card, usage signals for a human touch, dunning D-3 to D+7, win-back of cancelled plans.',
    tags: ['PLG', 'Dunning'],
    icp: {
      categories: ['Social media agency'],
      exclude: ['Already a customer'],
    },
    // report: a trial without card converts 18.2% (50 x 60 x 80 x 76 = 18.2%)
    rates: { reply: 50, meeting: 60, proposal: 80, won: 76 },
    markdown: md(
      '## Offers',
      '- Trial without card',
      '- Price per brand, discount from 5 brands',
      '## Cadence',
      '- Human touch on WhatsApp when they connect 3 or more channels or add 3 or more brands',
      '- Dunning from 3 days before to 7 days after a failed charge',
      '## Objections',
      '- Price: annual plan with a Pix discount',
      '## Recovery & LGPD',
      '- Win-back of cancelled plans',
      '- Explicit WhatsApp opt-in at sign-up'
    ),
  },
];

// The texts of the presets, translated; the keys are sales_preset_<id>_name,
// _description, _tag_<n> and _markdown
export const useSalesPresets = (): SalesPreset[] => {
  const t = useT();
  return SALES_PRESETS.map((preset) => ({
    ...preset,
    name: t(`sales_preset_${preset.id}_name`, preset.name),
    description: t(`sales_preset_${preset.id}_description`, preset.description),
    tags: preset.tags.map((tag, index) =>
      t(`sales_preset_${preset.id}_tag_${index}`, tag)
    ),
    markdown: t(`sales_preset_${preset.id}_markdown`, preset.markdown),
  }));
};
