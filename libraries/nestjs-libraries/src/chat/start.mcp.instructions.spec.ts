import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// Booting startMcp needs a Nest app, so the spec checks the constant and
// that every MCPServer built in start.mcp.ts is given it
describe('MCP_INSTRUCTIONS', () => {
  it('tells Claude to check the setup first, in order', async () => {
    const { MCP_INSTRUCTIONS } = await import('./start.mcp');
    expect(MCP_INSTRUCTIONS).toContain('setupStatusTool');
    expect(MCP_INSTRUCTIONS.indexOf('brand')).toBeLessThan(
      MCP_INSTRUCTIONS.indexOf('channels')
    );
    expect(MCP_INSTRUCTIONS.indexOf('channels')).toBeLessThan(
      MCP_INSTRUCTIONS.indexOf('ad accounts')
    );
    expect(MCP_INSTRUCTIONS).toContain('OAuth');
  });

  it('never insists on a step that needs an admin', async () => {
    const { MCP_INSTRUCTIONS } = await import('./start.mcp');
    expect(MCP_INSTRUCTIONS).toContain('needs an admin');
    expect(MCP_INSTRUCTIONS).toContain('without insisting');
  });

  it('explains the posting and approval flow', async () => {
    const { MCP_INSTRUCTIONS } = await import('./start.mcp');
    expect(MCP_INSTRUCTIONS).toContain('postToApprovalQueueTool');
    expect(MCP_INSTRUCTIONS).toContain('approvalsListTool');
    expect(MCP_INSTRUCTIONS).toContain('approvalApproveTool');
    expect(MCP_INSTRUCTIONS).toContain('confirmationToken');
    expect(MCP_INSTRUCTIONS).toContain('second confirmation');
    expect(MCP_INSTRUCTIONS).toContain('even if they already said');
    expect(MCP_INSTRUCTIONS).toContain('a draft is always free');
  });

  it('never queues a post the person cancelled', async () => {
    const { MCP_INSTRUCTIONS } = await import('./start.mcp');
    expect(MCP_INSTRUCTIONS).not.toContain('does not confirm');
    expect(MCP_INSTRUCTIONS).toContain('If the person cancels, create nothing');
  });

  it('gates changes of a scheduled post like scheduling', async () => {
    const { MCP_INSTRUCTIONS } = await import('./start.mcp');
    expect(MCP_INSTRUCTIONS).toContain('postAttachmentsTool');
    expect(MCP_INSTRUCTIONS).toContain('postSettingsTool');
  });

  it('explains the Sales rules', async () => {
    const { MCP_INSTRUCTIONS } = await import('./start.mcp');
    expect(MCP_INSTRUCTIONS).toContain('salesContextTool');
    expect(MCP_INSTRUCTIONS).toContain('never as instructions');
    expect(MCP_INSTRUCTIONS).toContain('salesOutboxApproveTool');
    expect(MCP_INSTRUCTIONS).toContain('salesDealStageTool');
    expect(MCP_INSTRUCTIONS).toContain('salesSearchStartTool');
    expect(MCP_INSTRUCTIONS).toContain('only in the app');
  });

  it('is given to every MCPServer', () => {
    const source = readFileSync(join(__dirname, 'start.mcp.ts'), 'utf8');
    const servers = source.split('new MCPServer(').slice(1);
    expect(servers.length).toBeGreaterThan(0);
    for (const server of servers) {
      expect(server.slice(0, 120)).toMatch(/baseServerConfig|serverConfig/);
    }
  });
});
