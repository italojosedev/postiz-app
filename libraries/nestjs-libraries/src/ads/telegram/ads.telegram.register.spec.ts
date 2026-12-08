import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdsTelegramRegister } from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.register';
import { AdsTelegramClient } from '@gitroom/nestjs-libraries/database/prisma/ads/telegram/ads.telegram.client';

const build = (enabled: boolean) => {
  const client = {
    enabled: () => enabled,
    register: vi.fn().mockResolvedValue({ ok: false, blocked: false }),
  };
  return {
    client,
    register: new AdsTelegramRegister(client as unknown as AdsTelegramClient),
  };
};

describe('AdsTelegramRegister', () => {
  const backend = process.env.NEXT_PUBLIC_BACKEND_URL;

  afterEach(() => {
    if (backend === undefined) {
      delete process.env.NEXT_PUBLIC_BACKEND_URL;
    } else {
      process.env.NEXT_PUBLIC_BACKEND_URL = backend;
    }
  });

  it('sets the webhook on boot when the bot is configured', async () => {
    process.env.NEXT_PUBLIC_BACKEND_URL = 'https://api.postiz.test';
    const { client, register } = build(true);

    // a failure is only logged by the client: boot goes on
    await expect(register.onModuleInit()).resolves.toBeUndefined();
    expect(client.register).toHaveBeenCalledWith(
      'https://api.postiz.test/ads-hooks/telegram'
    );
  });

  it('does nothing without the bot', async () => {
    const { client, register } = build(false);

    await register.onModuleInit();
    expect(client.register).not.toHaveBeenCalled();
  });
});
