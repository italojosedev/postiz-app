import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { CommentsProcessorService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.processor.service';

// An activity on main can never change its parameters, so every one takes a
// single object of ids: the state lives on the monitor and its comments
@Injectable()
@Activity()
export class CommentsActivity {
  constructor(private _commentsProcessorService: CommentsProcessorService) {}

  // The channel's tick: fetch what is new, and say what to process and how
  // long to wait
  @ActivityMethod()
  async pollComments({ monitorId }: { monitorId: string }) {
    return this._commentsProcessorService.poll(monitorId);
  }

  @ActivityMethod()
  async processComment({ commentId }: { commentId: string }) {
    return this._commentsProcessorService.process(commentId);
  }
}
