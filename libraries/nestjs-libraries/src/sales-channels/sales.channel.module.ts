import { Module } from '@nestjs/common';
import { SmtpImapChannel } from '@gitroom/nestjs-libraries/sales-channels/smtp/smtp.imap.channel';
import { SalesChannelManager } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.manager';

@Module({
  providers: [SmtpImapChannel, SalesChannelManager],
  get exports() {
    return this.providers;
  },
})
export class SalesChannelModule {}
