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
const tableRows = mcpActionsPage.body
  .split('\n')
  .filter((line) => line.startsWith('|'))
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .filter((cells) => cells[3] !== 'Ferramenta' && !/^-+$/.test(cells[3]))
  .map((cells) => ({
    tool: cells[3].replace(/`/g, ''),
    status: cells[4],
  }));
const rows = tableRows.filter((row) => row.tool !== '—');
const rowsWithoutTool = tableRows.filter((row) => row.tool === '—');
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
  it('has a single tool name in every row that has a tool', () => {
    rows.forEach((r) => expect(r.tool).toMatch(/^[A-Za-z]+$/));
  });
  it('uses only the known statuses', () => {
    tableRows.forEach((r) =>
      expect(['Disponível', 'Em breve']).toContain(r.status)
    );
  });
  it('marks every tool registered in code as Disponível', () => {
    codeTools
      .filter((n) => !INTERNAL.includes(n))
      .forEach((n) => expect(rowsByTool.get(n)?.status, n).toBe('Disponível'));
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
