import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Organization } from '@prisma/client';
import { CommentReplyDto } from '@gitroom/nestjs-libraries/dtos/comments/comments.dto';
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

  it('a whitespace-only reply is refused', async () => {
    const blank = await validate(
      plainToInstance(CommentReplyDto, { text: '   ' })
    );
    const padded = plainToInstance(CommentReplyDto, { text: ' Hi ' });

    expect(blank).toHaveLength(1);
    expect(await validate(padded)).toHaveLength(0);
    expect(padded.text).toBe('Hi');
  });
});
