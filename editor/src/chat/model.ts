// The chat's messages and how a streamed turn builds one up.
// A reply is a list of parts in the order they happened: text, tool calls, more text. The work log groups
// consecutive tool calls; once the turn ends, all the work folds under "Worked for 41s".
export type ToolKind = 'read' | 'edit' | 'search' | 'command' | 'plan' | 'other';
export type TextPart = { kind: 'text'; text: string };
export type ToolPart = { kind: 'tool'; id: string; name: string; tool: ToolKind; label: string; detail: string; status: 'running' | 'ok' | 'error'; error?: string };
export type Part = TextPart | ToolPart;
export type FileChange = { path: string; added: number; removed: number; created: boolean; patch: string };

export type UserMsg = { role: 'user'; id: string; text: string; context: string; at: number };
export type ClaudeMsg = {
  role: 'claude';
  id: string;
  at: number;
  parts: Part[];
  files: FileChange[];
  turnId?: string;
  done: boolean;
  ok?: boolean;
  stopped?: boolean;
  error?: string;
  durationMs?: number;
  cost?: number;
  reverted?: boolean;
};
export type Msg = UserMsg | ClaudeMsg;

export const newId = () => Math.random().toString(36).slice(2, 10);

/** one streamed event from /api/chat applied to the reply being built */
export function applyEvent(m: ClaudeMsg, e: Record<string, any>): ClaudeMsg {
  switch (e.type) {
    case 'text_start':
      return { ...m, parts: [...m.parts, { kind: 'text', text: '' }] };
    case 'text': {
      const last = m.parts[m.parts.length - 1];
      if (last?.kind === 'text') return { ...m, parts: [...m.parts.slice(0, -1), { kind: 'text', text: last.text + e.text }] };
      return { ...m, parts: [...m.parts, { kind: 'text', text: e.text }] };
    }
    case 'tool':
      return { ...m, parts: [...m.parts, { kind: 'tool', id: e.id, name: e.name, tool: e.kind, label: e.label, detail: e.detail, status: 'running' }] };
    case 'tool_result':
      return {
        ...m,
        parts: m.parts.map((p) => (p.kind === 'tool' && p.id === e.id ? { ...p, status: e.ok ? 'ok' : 'error', error: e.error } : p)),
      };
    case 'files':
      return { ...m, files: e.files, turnId: e.turnId };
    case 'done':
      return { ...m, done: true, ok: e.ok, stopped: e.stopped, cost: e.costUsd, durationMs: e.durationMs ?? Date.now() - m.at, error: e.ok || e.stopped ? undefined : e.message ?? e.error, parts: settle(m.parts) };
    case 'error':
      return { ...m, done: true, ok: false, error: e.message, durationMs: Date.now() - m.at, parts: settle(m.parts) };
    default:
      return m;
  }
}

/** a turn that ended leaves no tool "running" */
const settle = (parts: Part[]) => parts.map((p) => (p.kind === 'tool' && p.status === 'running' ? { ...p, status: 'ok' as const } : p)).filter((p) => p.kind !== 'text' || p.text.trim());

export type Segment = { kind: 'text'; text: string } | { kind: 'work'; tools: ToolPart[] };

/** parts as the timeline shows them: text, and runs of consecutive tool calls */
export function segments(parts: Part[]): Segment[] {
  const out: Segment[] = [];
  for (const p of parts) {
    if (p.kind === 'text') {
      if (p.text.trim()) out.push({ kind: 'text', text: p.text });
    } else {
      const last = out[out.length - 1];
      if (last?.kind === 'work') last.tools.push(p);
      else out.push({ kind: 'work', tools: [p] });
    }
  }
  return out;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Read 3 files, Changed 1 file": the two biggest kinds of work in a group (after T3 Code's work log) */
export function summarize(tools: ToolPart[]): string {
  const files = (kind: ToolKind) => new Set(tools.filter((t) => t.tool === kind).map((t) => t.detail || t.id)).size;
  const count = (kind: ToolKind) => tools.filter((t) => t.tool === kind).length;
  const items: [number, string][] = [
    [files('edit'), `Changed ${plural(files('edit'), 'file', 'files')}`],
    [files('read'), `Read ${plural(files('read'), 'file', 'files')}`],
    [count('command'), `Ran ${plural(count('command'), 'command', 'commands')}`],
    [count('search'), `Searched ${plural(count('search'), 'time', 'times')}`],
    [count('plan'), 'Updated the plan'],
    [count('other'), `Used ${plural(count('other'), 'tool', 'tools')}`],
  ];
  const shown = items.filter(([n]) => n > 0);
  const top = shown.slice(0, 2).map(([, s]) => s);
  return top.join(', ') + (shown.length > 2 ? ' and more' : '');
}

export function duration(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

export const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
