import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { Organization } from '@prisma/client';
import { CommentsController } from '@gitroom/backend/api/routes/comments.controller';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';

const orgWith = (role: string) =>
  ({ id: 'org-1', users: [{ role }] } as unknown as Organization);

describe('comments controller', () => {
  it('a non-admin cannot switch a monitor', async () => {
    const setMonitor = vi.fn();
    const controller = new CommentsController({
      setMonitor,
    } as unknown as CommentsService);

    const err = await controller
      .setMonitor(orgWith('USER'), 'channel-1', { enabled: true })
      .catch((e) => e);

    expect(err.getStatus()).toBe(403);
    expect(setMonitor).not.toHaveBeenCalled();
  });

  it('an admin switches a monitor', async () => {
    const setMonitor = vi.fn();
    const controller = new CommentsController({
      setMonitor,
    } as unknown as CommentsService);

    await controller.setMonitor(orgWith('ADMIN'), 'channel-1', {
      enabled: true,
    });

    expect(setMonitor).toHaveBeenCalledWith('org-1', 'channel-1', true);
  });
});
