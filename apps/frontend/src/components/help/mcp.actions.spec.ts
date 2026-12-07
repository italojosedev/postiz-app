import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { mcpActionsPage } from '@gitroom/frontend/components/help/content/mcp';

// used by the widgets, never called by Claude
const INTERNAL = ['uploadWidgetTicketTool', 'clippingWidgetTicketTool'];

const toolsDir = resolve(
  __dirname,
  '../../../../../libraries/nestjs-libraries/src/chat/tools'
);
const codeTools = readdirSync(toolsDir)
  .filter((file) => file.endsWith('.ts'))
  .flatMap((file) => {
    const match = readFileSync(resolve(toolsDir, file), 'utf8').match(
      /\bname = '([A-Za-z]+)'/
    );
    return match ? [match[1]] : [];
  });

// | Ação | Exemplo | `tool` | Status | Confirmação |
const rows = mcpActionsPage.body
  .split('\n')
  .filter((line) => line.startsWith('|'))
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .map((cells) => ({
    tool: cells[3]?.replace(/`/g, ''),
    status: cells[4],
  }))
  .filter((row) => row.tool && row.tool !== '—' && row.tool !== 'Ferramenta' && /^[A-Za-z]+$/.test(row.tool));
const rowsWithoutTool = mcpActionsPage.body
  .split('\n')
  .filter((line) => line.startsWith('|'))
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .filter((cells) => cells[3] === '—' && cells[4] !== 'Status')
  .map((cells) => ({ status: cells[4] }));
const rowsByTool = new Map(rows.map((row) => [row.tool, row]));

describe('mcp actions page', () => {
  it('finds the tools in code', () => {
    expect(codeTools.length).toBeGreaterThan(10);
  });
  it('lists every tool registered in code', () => {
    codeTools
      .filter((n) => !INTERNAL.includes(n))
      .forEach((n) => expect(rowsByTool.has(n), n).toBe(true));
  });
  it('marks as Disponível only tools that exist in code', () => {
    rows
      .filter((r) => r.status === 'Disponível')
      .forEach((r) => expect(codeTools).toContain(r.tool));
  });
  it('marks tools that are not in code as Em breve', () => {
    rows
      .filter((r) => !codeTools.includes(r.tool))
      .forEach((r) => expect(r.status).toBe('Em breve'));
  });
  it('marks rows without a tool as Em breve', () => {
    expect(rowsWithoutTool.length).toBeGreaterThan(0);
    rowsWithoutTool.forEach((r) => expect(r.status).toBe('Em breve'));
  });
});
