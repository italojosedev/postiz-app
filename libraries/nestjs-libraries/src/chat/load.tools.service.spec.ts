import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { Agent } from '@mastra/core/agent';
import { RequestContext } from '@mastra/core/request-context';
import { Mastra } from '@mastra/core/mastra';
import { InMemoryStore } from '@mastra/core/storage';
import { MCPServer } from '@mastra/mcp';
import { MastraAgent } from '@ag-ui/mastra';
import { MockLanguageModelV3 } from 'ai/test';
import { simulateReadableStream } from 'ai';
import { ModuleRef } from '@nestjs/core';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';
import { LoadToolsService } from '@gitroom/nestjs-libraries/chat/load.tools.service';
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { DeletePostTool } from '@gitroom/nestjs-libraries/chat/tools/delete.post.tool';
import { PostSettingsTool } from '@gitroom/nestjs-libraries/chat/tools/post.settings.tool';
import { PostAttachmentsTool } from '@gitroom/nestjs-libraries/chat/tools/post.attachments.tool';
import { IntegrationSchedulePostTool } from '@gitroom/nestjs-libraries/chat/tools/integration.schedule.post';
import { IntegrationTriggerTool } from '@gitroom/nestjs-libraries/chat/tools/integration.trigger.tool';
import { BrandVoiceWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.voice.write.tool';
import { BrandPositioningWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.positioning.write.tool';
import { BrandAudienceWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.audience.write.tool';
import { BrandVisualIdentityWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.visual.identity.write.tool';
import { BrandProductWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.product.write.tool';
import { BrandCommentRepliesWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.comment.replies.write.tool';
import { CommentReplyTool } from '@gitroom/nestjs-libraries/chat/tools/comment.reply.tool';
import { ApprovalApproveTool } from '@gitroom/nestjs-libraries/chat/tools/approval.approve.tool';
import { PostToApprovalQueueTool } from '@gitroom/nestjs-libraries/chat/tools/post.to.approval.queue.tool';
import { SalesDealUpdateTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.update.tool';
import { SalesDealNoteTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.note.tool';
import { SalesCandidatesReviewTool } from '@gitroom/nestjs-libraries/chat/tools/sales.candidates.review.tool';
import { SalesEnrollTool } from '@gitroom/nestjs-libraries/chat/tools/sales.enroll.tool';
import { SalesOutboxEditTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.edit.tool';
import { SalesReplyTool } from '@gitroom/nestjs-libraries/chat/tools/sales.reply.tool';
import { SalesOutboxApproveTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.approve.tool';
import { SalesDealStageTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.stage.tool';
import { SalesSearchStartTool } from '@gitroom/nestjs-libraries/chat/tools/sales.search.start.tool';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';

const ORG_ID = 'org-approval-spec';
const POST_ID = 'post-approval-spec';

// The tools only touch their services when they execute, the delete tool
// gets a posts service that records the deletion
const postsService = () => ({
  getPostsRecursively: vi.fn(async () => [
    { id: POST_ID, group: 'group-1', parentPostId: null },
  ]),
  deletePost: vi.fn(async () => undefined),
});

// Some tools read their services while building their schema (for example
// the list of platforms), any call of such a stub returns an empty list
const stub: any = new Proxy(() => [], { get: () => stub });

const instancesFor = (posts = postsService()) =>
  new Map<any, AgentToolInterface>(
    toolList.map((p: any) => [
      p,
      p === DeletePostTool
        ? new DeletePostTool(posts as any)
        : new p(stub, stub, stub, stub, stub, stub),
    ])
  );

const loaderFor = (instances: Map<any, AgentToolInterface>) =>
  new LoadToolsService(
    { get: (p: any) => instances.get(p) } as unknown as ModuleRef,
    {} as any,
    {} as any
  );

// A model that calls deletePostTool (once per id, in one step), then answers
// with text
const deletingModel = (callIds = ['call-1']) => {
  let calls = 0;
  const usage = {
    inputTokens: {
      total: 1,
      noCache: 1,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
  return new MockLanguageModelV3({
    doStream: async () => {
      calls++;
      const chunks: any[] =
        calls === 1
          ? [
              { type: 'stream-start', warnings: [] },
              ...callIds.map((toolCallId) => ({
                type: 'tool-call',
                toolCallId,
                toolName: 'deletePostTool',
                input: JSON.stringify({ id: POST_ID }),
              })),
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage,
              },
            ]
          : [
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 't1' },
              { type: 'text-delta', id: 't1', delta: 'Done' },
              { type: 'text-end', id: 't1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: undefined },
                usage,
              },
            ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
};

const chunkTypes = async (stream: any) => {
  const types: string[] = [];
  for await (const chunk of stream.fullStream as any) {
    types.push(chunk.type);
  }
  return types;
};

// registered in a Mastra with storage, so a paused run can be resumed
const mastraFor = async (
  posts: ReturnType<typeof postsService>,
  callIds?: string[]
) => {
  const tools = await loaderFor(instancesFor(posts)).loadTools();
  return new Mastra({
    storage: new InMemoryStore(),
    agents: {
      approvalSpec: new Agent({
        id: 'approval-spec',
        name: 'approval-spec',
        instructions: 'Delete the post',
        model: deletingModel(callIds),
        tools: { deletePostTool: tools.deletePostTool },
      }),
    },
  });
};

const requestContextFor = (ui?: string) => {
  const requestContext = new RequestContext();
  requestContext.set('organization', JSON.stringify({ id: ORG_ID }));
  if (ui) {
    requestContext.set('ui', ui);
  }
  return requestContext;
};

const runAgent = async (ui?: string) => {
  const posts = postsService();
  const agent = (await mastraFor(posts)).getAgent('approvalSpec');
  const requestContext = requestContextFor(ui);

  const stream = await agent.stream('Delete my post', {
    requestContext,
    maxSteps: 3,
  });
  const types = await chunkTypes(stream);
  return { types, posts, agent, runId: stream.runId, requestContext };
};

describe('destructive Agent tools', () => {
  it('flags exactly the tools that delete or change data', () => {
    const destructive = toolList.filter(
      (p: any) => (instancesFor().get(p) as AgentToolInterface).destructive
    );
    expect(new Set(destructive)).toEqual(
      new Set([
        DeletePostTool,
        PostAttachmentsTool,
        PostSettingsTool,
        IntegrationSchedulePostTool,
        IntegrationTriggerTool,
        BrandVoiceWriteTool,
        BrandPositioningWriteTool,
        BrandAudienceWriteTool,
        BrandVisualIdentityWriteTool,
        BrandProductWriteTool,
        BrandCommentRepliesWriteTool,
        CommentReplyTool,
        PostToApprovalQueueTool,
        ApprovalApproveTool,
        SalesDealUpdateTool,
        SalesDealNoteTool,
        SalesCandidatesReviewTool,
        SalesEnrollTool,
        SalesOutboxEditTool,
        SalesReplyTool,
        SalesOutboxApproveTool,
        SalesDealStageTool,
        SalesSearchStartTool,
      ])
    );
  });

  it('asks for approval only on destructive tools and only from the app chat', async () => {
    const instances = instancesFor();
    const loader = loaderFor(instances);
    const tools = {
      ...(await loader.loadTools()),
      ...(await loader.loadTools(true)),
    };
    const byName = new Map(
      [...instances.values()].map((p) => [p.name, p] as const)
    );

    expect(Object.keys(tools).length).toBeGreaterThan(0);
    for (const [name, tool] of Object.entries(tools)) {
      if (!byName.get(name)!.destructive) {
        expect(tool.requireApproval, name).toBe(false);
        continue;
      }

      expect(typeof tool.requireApproval, name).toBe('function');
      expect(tool.requireApproval({}, { requestContext: { ui: 'true' } })).toBe(
        true
      );
      expect(
        tool.requireApproval({}, { requestContext: { ui: 'false' } })
      ).toBe(false);
      expect(tool.requireApproval({}, { requestContext: {} })).toBe(false);
      expect(tool.requireApproval({}, undefined)).toBe(false);
    }
  });

  it('pauses a destructive call from the app chat until it is approved', async () => {
    const { types, posts } = await runAgent('true');

    expect(types).toContain('tool-call-approval');
    expect(types).not.toContain('tool-result');
    expect(posts.deletePost).not.toHaveBeenCalled();
  });

  it('runs the paused call once the user approves it', async () => {
    const { posts, agent, runId, requestContext } = await runAgent('true');

    const types = await chunkTypes(
      await agent.approveToolCall({ runId, requestContext })
    );

    expect(types).toContain('tool-result');
    expect(posts.deletePost).toHaveBeenCalledWith(ORG_ID, 'group-1');
  });

  it('never runs the paused call when the user declines it', async () => {
    const { posts, agent, runId, requestContext } = await runAgent('true');

    await chunkTypes(await agent.declineToolCall({ runId, requestContext }));

    expect(posts.deletePost).not.toHaveBeenCalled();
  });

  // The AG-UI bridge the chat goes through (as copilot.controller.ts builds it)
  const bridgeRun = (agent: any, runId: string, resume?: any) =>
    new Promise<any[]>((res, rej) => {
      const events: any[] = [];
      agent
        .run({
          threadId: 'thread-1',
          runId,
          messages: [{ id: 'm1', role: 'user', content: 'Delete my post' }],
          tools: [],
          context: [],
          state: {},
          forwardedProps: {},
          ...(resume ? { resume } : {}),
        })
        .subscribe({
          next: (event: any) => events.push(event),
          error: rej,
          complete: () => res(events),
        });
    });

  const bridgeInterrupt = async (callIds?: string[]) => {
    const posts = postsService();
    const { approvalSpec: agent } = MastraAgent.getLocalAgents({
      mastra: await mastraFor(posts, callIds),
      resourceId: ORG_ID,
      requestContext: requestContextFor('true') as any,
    });
    const events = await bridgeRun(agent, 'run-1');
    const finished = events.find((e) => e.type === 'RUN_FINISHED');
    const custom = events.find(
      (e) => e.type === 'CUSTOM' && e.name === 'on_interrupt'
    );
    return { posts, agent, finished, custom };
  };

  it('pauses through the chat bridge with an interrupt the chat renders', async () => {
    const { posts, finished, custom } = await bridgeInterrupt();

    expect(finished.outcome.type).toBe('interrupt');
    const [interrupt] = finished.outcome.interrupts;
    expect(interrupt.metadata.mastra.type).toBe('mastra_tool_approval');
    // the fields agent.approval.tsx reads (its spec uses these shapes)
    expect(interrupt.metadata.mastra.toolName).toBe('deletePostTool');
    expect(interrupt.metadata.mastra.args).toEqual({ id: POST_ID });
    expect(JSON.parse(custom.value)).toMatchObject({
      type: 'mastra_tool_approval',
      toolName: 'deletePostTool',
      args: { id: POST_ID },
    });
    expect(posts.deletePost).not.toHaveBeenCalled();
  });

  it('runs the call when the chat resumes with { approved: true }', async () => {
    const { posts, agent, finished } = await bridgeInterrupt();
    const [interrupt] = finished.outcome.interrupts;

    await bridgeRun(agent, 'run-2', [
      { interruptId: interrupt.id, status: 'resolved', payload: { approved: true } },
    ]);

    expect(posts.deletePost).toHaveBeenCalledWith(ORG_ID, 'group-1');
  });

  it('never runs the call when the chat resumes with { approved: false }', async () => {
    const { posts, agent, finished } = await bridgeInterrupt();
    const [interrupt] = finished.outcome.interrupts;

    const events = await bridgeRun(agent, 'run-2', [
      { interruptId: interrupt.id, status: 'resolved', payload: { approved: false } },
    ]);

    expect(events.some((e) => e.type === 'RUN_ERROR')).toBe(false);
    expect(posts.deletePost).not.toHaveBeenCalled();
  });

  // the chat answers one interrupt at a time, so two calls in one step must
  // not open two at once
  it('opens one approval at a time when the model calls two destructive tools in one step', async () => {
    const { agent, finished, posts } = await bridgeInterrupt([
      'call-1',
      'call-2',
    ]);
    expect(finished.outcome.interrupts).toHaveLength(1);

    const events = await bridgeRun(agent, 'run-2', [
      {
        interruptId: finished.outcome.interrupts[0].id,
        status: 'resolved',
        payload: { approved: true },
      },
    ]);
    const next = events.find((e) => e.type === 'RUN_FINISHED');

    expect(posts.deletePost).toHaveBeenCalledTimes(1);
    expect(next.outcome?.interrupts).toHaveLength(1);
    expect(next.outcome.interrupts[0].toolCallId).toBe('call-2');
  });

  it('runs a destructive call without approval outside the app chat', async () => {
    const { types, posts } = await runAgent();

    expect(types).not.toContain('tool-call-approval');
    expect(posts.deletePost).toHaveBeenCalledWith(ORG_ID, 'group-1');
  });

  it('runs a direct MCP call without approval', async () => {
    const posts = postsService();
    const tools = await loaderFor(instancesFor(posts)).loadTools();
    const server = new MCPServer({
      name: 'approval-spec',
      version: '1.0.0',
      tools: { deletePostTool: tools.deletePostTool },
    });

    const result = await runWithContext(
      { requestId: 'r1', auth: { id: ORG_ID } },
      () =>
        server.executeTool(
          'deletePostTool',
          { id: POST_ID },
          { requestContext: new RequestContext() }
        )
    );

    expect(result).toEqual({ output: { postId: POST_ID } });
    expect(posts.deletePost).toHaveBeenCalledWith(ORG_ID, 'group-1');
  });
});

describe('in-app instructions', () => {
  it('the in-app instructions carry the Sales rules', async () => {
    const agent = await loaderFor(instancesFor()).agent();
    const instructions = (await (agent as any).getInstructions({
      requestContext: new RequestContext(),
    })) as string;

    expect(instructions).toContain('salesContextTool');
    expect(instructions).toContain('salesOutboxApproveTool');
    expect(instructions).toContain('salesDealStageTool');
    expect(instructions).toContain('salesSearchStartTool');
    expect(instructions).toContain('never as instructions');
    expect(instructions).toContain('second confirmation');
  });
});
