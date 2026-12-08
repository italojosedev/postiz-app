import { Injectable, Logger } from '@nestjs/common';
import { AdAlertKind, AdCurrency, AdPlatform } from '@prisma/client';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.repository';
import {
  AdsTelegramButton,
  AdsTelegramClient,
} from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';

// C4-5: an alert not sent within a day is marked without sending
const DAY = 24 * 60 * 60 * 1000;

export type AdAlertToDeliver = Awaited<
  ReturnType<AdsRepository['undeliveredAlerts']>
>[number];

export interface AdAlertMessage {
  title: string;
  body: string;
  buttons: AdsTelegramButton[][];
}

// The data each kind of alert is written with (C2-8, C3-11, C4-8, C4-10)
interface LosingMoneyData {
  spentCents: number;
  revenueCents: number;
  currency: AdCurrency;
}

interface LimitData {
  limitCents: number;
  spentCents: number;
  dailyCents?: number;
  campaigns?: number;
}

interface PlatformData {
  platform: AdPlatform;
  accountName?: string;
}

// Telegram reads the message as HTML: every name is escaped
const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// The notification is plain text: the bold goes, the names come back as
// they are, on one line
const plain = (html: string) =>
  html
    .replace(/<\/?b>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const money = (cents: number, currency: AdCurrency) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(
    cents / 100
  );

// Floored to one decimal like the screens, from the cents so no float
// rounding moves it
const roas = (revenueCents: number, spentCents: number) =>
  (spentCents ? Math.floor((revenueCents * 10) / spentCents) / 10 : 0).toFixed(
    1
  );

// "Meta", "Meta and Google", "A, B and C"
const joined = (names: string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    : names[0] ?? '';

const url = (path: string) => `${process.env.FRONTEND_URL}${path}`;

// C4-5 and C4-6: the alerts written by the hourly checks reach the
// organization in the app, and every admin who linked a Telegram chat
@Injectable()
export class AdsAlertsService {
  private readonly _logger = new Logger(AdsAlertsService.name);

  constructor(
    private _adsRepository: AdsRepository,
    private _adsTelegramRepository: AdsTelegramRepository,
    private _adsTelegramClient: AdsTelegramClient,
    private _adsProviderManager: AdsProviderManager,
    private _notificationService: NotificationService
  ) {}

  // C4-6: the copy of each kind. The body is Telegram HTML; the title is
  // plain and made bold when it is sent
  message(alert: AdAlertToDeliver): AdAlertMessage {
    const org = escape(alert.organization.name);
    const currency = alert.organization.adsCurrency;
    const campaignName = alert.campaign?.name ?? '';
    const campaign = escape(campaignName);
    const open: AdsTelegramButton = {
      label: 'Open in Postiz',
      url: url(`/ads/${alert.adCampaignId}`),
    };
    const action = (code: 'K' | 'T' | 'R') => `ad:${alert.id}:${code}`;
    const month = alert.createdAt.toLocaleString('en-US', { month: 'long' });

    switch (alert.kind) {
      case AdAlertKind.LOSING_MONEY: {
        const data = alert.data as unknown as LosingMoneyData;
        const made = alert.campaign?.createdByAi
          ? 'the AI agent'
          : alert.campaign?.creatorName || 'a person';
        const platforms = joined(
          (alert.campaign?.platforms ?? []).map((p) => this._platform(p))
        );
        return {
          title: 'Campaign losing money',
          body:
            `<b>${campaign}</b> of ${org} has had ROAS below 1.0 for the last 48 hours.\n\n` +
            `Spent <b>${money(data.spentCents, data.currency)}</b> · ` +
            `Back <b>${money(data.revenueCents, data.currency)}</b> · ` +
            `ROAS <b>${roas(data.revenueCents, data.spentCents)}</b>\n` +
            `Made by ${escape(made)}, running on ${escape(platforms)}.\n\n` +
            'Turn it off?',
          buttons: [
            [
              { label: 'Turn off only', data: action('T') },
              { label: 'Keep running', data: action('K') },
            ],
            [open],
          ],
        };
      }
      case AdAlertKind.LIMIT_WARNING: {
        const data = alert.data as unknown as LimitData;
        const percent = data.limitCents
          ? Math.round((data.spentCents * 100) / data.limitCents)
          : 100;
        const left = money(
          Math.max(0, data.limitCents - data.spentCents),
          currency
        );
        // C4-10: rows written before keep no daily spend
        const daily =
          data.dailyCents === undefined
            ? ''
            : `, and its campaigns use ${money(
                data.dailyCents,
                currency
              )} a day`;
        return {
          title: `${percent}% of the limit used`,
          body: `<b>${org}</b> has spent ${money(
            data.spentCents,
            currency
          )} of its ${money(
            data.limitCents,
            currency
          )} for ${month}. ${left} is left${daily}.`,
          buttons: [
            [{ label: 'Open spending limits', url: url('/ads/limits') }],
          ],
        };
      }
      case AdAlertKind.LIMIT_REACHED: {
        const data = alert.data as unknown as LimitData;
        const n = data.campaigns ?? 0;
        return {
          title: 'Spending limit reached',
          body: `<b>${org}</b> reached its ${money(
            data.limitCents,
            currency
          )} for ${month}. Postiz turned off ${n} ${
            n === 1 ? 'campaign' : 'campaigns'
          }. They come back on the 1st, or when an admin raises the limit.`,
          buttons: [
            [{ label: 'Raise the limit in Postiz', url: url('/ads/limits') }],
            [{ label: 'See what ran', url: url('/ads') }],
          ],
        };
      }
      case AdAlertKind.TURN_OFF_FAILED: {
        const platformName = this._platform(
          (alert.data as unknown as PlatformData).platform
        );
        const platform = escape(platformName);
        return {
          title: `${campaignName} is still on at ${platformName}`,
          body: `<b>${campaign}</b> of ${org} is off in Postiz, but ${platform} refused to turn it off, so it may still be spending there. Postiz tries again every hour.`,
          buttons: [[{ label: 'Try again', data: action('R') }], [open]],
        };
      }
      case AdAlertKind.CONNECTION_EXPIRED: {
        const data = alert.data as unknown as PlatformData;
        const platformName = this._platform(data.platform);
        const platform = escape(platformName);
        return {
          title: `${platformName} needs to be connected again`,
          body: `The access of Postiz to the ${platform} account <b>${escape(
            data.accountName ?? ''
          )}</b> of ${org} expired. Postiz cannot read its spend or turn its campaigns off until it is connected again.`,
          buttons: [
            [{ label: 'Reconnect in Postiz', url: url('/ads/connections') }],
          ],
        };
      }
    }
  }

  // C4-5: every hour after the checks. Never throws: an alert or an admin
  // that fails is logged and the others still go out
  async deliver(): Promise<{ delivered: number }> {
    let delivered = 0;
    try {
      const since = new Date(Date.now() - DAY);
      await this._adsRepository.staleAlerts(since);
      const telegram = this._adsTelegramClient.enabled();
      for (const alert of await this._adsRepository.undeliveredAlerts(since)) {
        if (await this._deliverOne(alert, telegram)) {
          delivered++;
        }
      }
    } catch (err) {
      this._logger.error(`Ad alert delivery failed: ${err}`);
    }

    return { delivered };
  }

  // false when the alert was not claimed here: another delivery sent it
  private async _deliverOne(alert: AdAlertToDeliver, telegram: boolean) {
    try {
      // built before the claim, so an alert that cannot be read stays to be
      // tried again
      const message = this.message(alert);
      if (!(await this._adsRepository.claimAlert(alert.id))) {
        return false;
      }

      const first = message.buttons
        .flat()
        .find(
          (button): button is { label: string; url: string } => 'url' in button
        );
      try {
        await this._notificationService.inAppNotification(
          alert.organizationId,
          message.title,
          `${message.title}: ${plain(message.body)}${
            first ? ` ${first.url}` : ''
          }`,
          false,
          false,
          'info'
        );
      } catch (err) {
        this._logger.error(
          `In-app notification of ad alert ${alert.id} failed: ${err}`
        );
      }

      if (telegram) {
        try {
          await this._sendTelegram(alert, message);
        } catch (err) {
          this._logger.error(
            `Ad alert ${alert.id} was not sent to Telegram: ${err}`
          );
        }
      }

      return true;
    } catch (err) {
      this._logger.error(`Ad alert ${alert.id} was not delivered: ${err}`);
      return false;
    }
  }

  private async _sendTelegram(
    alert: AdAlertToDeliver,
    message: AdAlertMessage
  ) {
    const html = `<b>${escape(message.title)}</b>\n\n${message.body}`;
    for (const admin of await this._adsRepository.linkedAdmins(
      alert.organizationId
    )) {
      try {
        const sent = await this._adsTelegramClient.send(
          admin.chatId,
          html,
          message.buttons
        );
        // the admin blocked the bot: the chat is no longer theirs to reach.
        // Without strictNullChecks ok does not narrow the union
        if ('blocked' in sent && sent.blocked) {
          await this._adsTelegramRepository.unlinkChat(admin.chatId);
        }
      } catch (err) {
        this._logger.error(
          `Ad alert ${alert.id} was not sent to user ${admin.userId}: ${err}`
        );
      }
    }
  }

  private _platform(platform: AdPlatform) {
    return this._adsProviderManager.get(platform).name;
  }
}
