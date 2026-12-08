import { Injectable } from '@nestjs/common';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class AdsTelegramRepository {
  constructor(
    private _link: PrismaRepository<'adTelegramLink'>,
    private _transaction: PrismaTransaction
  ) {}

  // A new request replaces the code of the user
  newCode(userId: string, code: string, expiresAt: Date) {
    return this._link.model.adTelegramLink.upsert({
      where: { userId },
      create: { userId, code, codeExpiresAt: expiresAt },
      update: { code, codeExpiresAt: expiresAt },
      select: { id: true },
    });
  }

  byCode(code: string) {
    return this._link.model.adTelegramLink.findFirst({
      where: { code, codeExpiresAt: { gt: new Date() } },
      select: { userId: true },
    });
  }

  // A chat belongs to one user: it moves from whoever had it. The code is
  // spent in the same write
  async link(userId: string, chatId: string, chatName: string) {
    await this._transaction.model.$transaction([
      this._link.model.adTelegramLink.updateMany({
        where: { chatId, userId: { not: userId } },
        data: { chatId: null, chatName: null, linkedAt: null },
      }),
      this._link.model.adTelegramLink.upsert({
        where: { userId },
        create: { userId, chatId, chatName, linkedAt: new Date() },
        update: {
          chatId,
          chatName,
          linkedAt: new Date(),
          code: null,
          codeExpiresAt: null,
        },
        select: { id: true },
      }),
    ]);
  }

  byChat(chatId: string) {
    return this._link.model.adTelegramLink.findUnique({
      where: { chatId },
      select: { userId: true, user: { select: { name: true } } },
    });
  }

  async status(userId: string) {
    const link = await this._link.model.adTelegramLink.findUnique({
      where: { userId },
      select: { chatId: true, chatName: true },
    });

    return {
      linked: !!link?.chatId,
      name: link?.chatId ? link.chatName : null,
    };
  }

  unlink(userId: string) {
    return this._link.model.adTelegramLink.updateMany({
      where: { userId },
      data: { chatId: null, chatName: null, linkedAt: null },
    });
  }

  unlinkChat(chatId: string) {
    return this._link.model.adTelegramLink.updateMany({
      where: { chatId },
      data: { chatId: null, chatName: null, linkedAt: null },
    });
  }
}
