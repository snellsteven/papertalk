// The editor's chat: Claude Code (through the Claude Agent SDK) working on the open film.
//
// Each message runs one agent turn in this repo. What the editor has selected and where the playhead stands
// are put in front of the message, so "make this darker" means something. Claude edits film.json, cues.json
// and the scene code; the editor already follows those files, so the changes appear as they are saved.
//
// Guardrails (canUseTool): reading is open across the repo; writing only inside films/; the shell only for the
// typecheck and still renders; no web tools. Before Claude changes a file, its old content is kept, so every
// turn can be reverted from the chat.
//
// Credentials, in order:
//   1. ANTHROPIC_API_KEY, from the environment or the repo's .env (git-ignored): billed per use on the Console.
//   2. Otherwise the Claude Code installed on this computer, with its own login (your Claude subscription).
//      This runs your own Claude Code, for your own use on your own machine. It is NOT for the product you sell:
//      Anthropic's Agent SDK docs say third-party developers may not offer claude.ai login or its rate limits
//      in their products unless approved. Customers of a hosted editor must use API keys (option 1).
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { spawnSync } from 'node:child_process';
import { createTwoFilesPatch, diffLines } from 'diff';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MODEL = 'claude-opus-5-5';

type Send = (event: Record<string, unknown>) => void;
type Turn = { id: string; files: Map<string, string | null> }; // path -> content before the turn (null: did not exist)

const turns = new Map<string, Turn>();
let running: AbortController | null = null;

/** ANTHROPIC_API_KEY from the environment, else from <root>/.env (read on every call, so no restart is needed) */
export function apiKey(root: string): string | null {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*ANTHROPIC_API_KEY\s*=\s*"?([^"\s]+)"?\s*$/);
    if (m) return m[1];
  }
  return null;
}

/** the `claude` command installed on this computer, if any */
export function claudeBin(): string | null {
  const found = spawnSync('which', ['claude'], { encoding: 'utf8' }).stdout?.trim();
  if (found && fs.existsSync(found)) return found;
  const local = path.join(os.homedir(), '.local', 'bin', 'claude');
  return fs.existsSync(local) ? local : null;
}

/** how the chat will reach Claude: an API key, the local Claude Code login (subscription), or not at all */
export function auth(root: string): { mode: 'api-key' | 'subscription' | 'none'; bin: string | null } {
  if (apiKey(root)) return { mode: 'api-key', bin: claudeBin() };
  const bin = claudeBin();
  return { mode: bin ? 'subscription' : 'none', bin };
}

const inside = (root: string, p: string) => {
  const r = path.resolve(root, p);
  return r === root || r.startsWith(root + path.sep);
};

/** What the editor chat may do. Reading: anywhere in the repo. Writing: only inside films/. Shell: one plain
 *  typecheck or still render, nothing chained. .env files are never read. Every other tool is refused. */
export function guard(root: string, tool: string, input: Record<string, unknown>):
  | { behavior: 'allow'; remember?: string }
  | { behavior: 'deny'; message: string } {
  const file = (input.file_path ?? input.notebook_path ?? input.path) as string | undefined;
  if (['Read', 'Glob', 'Grep', 'LS', 'TodoWrite'].includes(tool)) {
    if (file && !inside(root, file)) return { behavior: 'deny', message: 'Only files in this repo can be read.' };
    if ((file && SECRET.test(file)) || SECRET.test(String(input.glob ?? input.pattern ?? ''))) return { behavior: 'deny', message: '.env files hold secrets and are not readable from the editor chat.' };
    return { behavior: 'allow' };
  }
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    if (!file || !inside(path.join(root, 'films'), path.resolve(root, file))) return { behavior: 'deny', message: 'From the editor chat you can only change files inside films/.' };
    return { behavior: 'allow', remember: file };
  }
  if (tool === 'Bash') {
    const cmd = String(input.command ?? '').trim();
    // one plain command: no chaining, pipes, redirects or substitutions
    if (!/[;&|`$<>\n]/.test(cmd) && !/\.\.\//.test(cmd) && !SECRET.test(cmd) && ALLOWED_COMMANDS.some((r) => r.test(cmd))) return { behavior: 'allow' };
    return { behavior: 'deny', message: 'From the editor chat the shell runs only `npx tsc ...` and `npx remotion still ...`. Use the Read, Glob and Grep tools to look at files.' };
  }
  return { behavior: 'deny', message: `The ${tool} tool is not available in the editor chat.` };
}

const ALLOWED_COMMANDS = [/^npx tsc\b/, /^npx remotion still\b/];
const SECRET = /(^|[\\/])\.env(\.|$)|\.env$/;

function director(film: string, filmDir: string) {
  return `
# You are the editor's built-in director assistant

The user is in the film editor (a timeline, a player and an inspector) for the film "${film}" at ${filmDir}/.
They speak as a director: "make this darker", "start the storm here", "add a scene after s01".
Every message starts with an [Editor] block: what is selected and where the playhead is. "This", "here" and
"now" refer to it.

- Order, lengths and per-scene settings live in ${filmDir}/film.json ("params"); beat times in
  ${filmDir}/voice/cues.json. Visual changes go in the scene code ${filmDir}/src/scenes/sNN.ts.
- A value the user is likely to tweak again goes into "params" and is read with param('sNN', 'key', fallback),
  so it appears in the inspector.
- Engine rules (docs/film.md): a frame is a pure function of its time; no Math.random, Date or state between
  frames; beats are cue names, never bare seconds.
- After changing code, run \`npx tsc --noEmit -p .\` and fix what it reports.
- You may only edit files inside films/. The only shell commands you may run are \`npx tsc ...\` and
  \`npx remotion still ...\`; read files with Read, Glob and Grep. Do not commit or push.
- The editor shows your changes as soon as you save them. Reply in a few short sentences: what you changed and
  what to look at. No long explanations, no code in the reply unless asked.`;
}

/** Run one turn. Streams events to `send`: text, tool, files, done, error. */
export async function chat(opts: {
  root: string;
  filmDir: string;
  film: string;
  message: string;
  context: unknown;
  sessionId?: string;
  send: Send;
}) {
  const { root, filmDir, film, message, context, sessionId, send } = opts;
  const key = apiKey(root);
  const how = auth(root);
  if (how.mode === 'none') {
    send({ type: 'error', code: 'no_auth', message: 'Claude Code is not installed here and no ANTHROPIC_API_KEY is set. Install Claude Code and log in with `claude`, or add a key to .env.' });
    return;
  }
  if (running) {
    send({ type: 'error', message: 'Claude is still working on the last message. Stop it first.' });
    return;
  }

  const turn: Turn = { id: `t${Date.now()}`, files: new Map() };
  turns.set(turn.id, turn);
  if (turns.size > 30) turns.delete(turns.keys().next().value!);
  const abort = new AbortController();
  running = abort;

  const relFilm = path.relative(root, filmDir);
  const remember = (file: string) => {
    const abs = path.resolve(root, file);
    if (!turn.files.has(abs)) turn.files.set(abs, fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null);
  };

  const options: Options = {
    cwd: root,
    model: MODEL,
    abortController: abort,
    includePartialMessages: true,
    settingSources: ['project'], // the repo's CLAUDE.md
    systemPrompt: { type: 'preset', preset: 'claude_code', append: director(film, relFilm) },
    disallowedTools: ['WebFetch', 'WebSearch'],
    permissionMode: 'default',
    // with a key: that key. Without one: no key at all, so Claude Code uses its own login (the subscription)
    env: (() => {
      const env = { ...(process.env as Record<string, string>) };
      delete env.ANTHROPIC_API_KEY;
      delete env.ANTHROPIC_AUTH_TOKEN;
      if (key) env.ANTHROPIC_API_KEY = key;
      return env;
    })(),
    ...(how.bin ? { pathToClaudeCodeExecutable: how.bin } : {}),
    ...(sessionId ? { resume: sessionId } : {}),
    // The guard runs twice on purpose. The hook sees every tool call, including the read-only ones Claude Code
    // approves without asking; canUseTool covers the calls that do ask. The hook also snapshots a file before
    // its first change in this turn, so the turn can be reverted.
    hooks: {
      PreToolUse: [
        {
          onFailure: 'block', // a hook that fails stops the call instead of letting it through
          hooks: [
            async (h) => {
              if (h.hook_event_name !== 'PreToolUse') return {};
              const verdict = guard(root, h.tool_name, (h.tool_input ?? {}) as Record<string, unknown>);
              if (verdict.behavior === 'deny') return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: verdict.message } };
              if (verdict.remember) remember(verdict.remember);
              return {};
            },
          ],
        },
      ],
    },
    canUseTool: async (tool, input) => {
      const verdict = guard(root, tool, input);
      return verdict.behavior === 'allow' ? { behavior: 'allow' } : verdict;
    },
  };

  const prompt = `[Editor]\n${JSON.stringify(context, null, 2)}\n\n[Director]\n${message}`;
  try {
    for await (const m of query({ prompt, options }) as AsyncIterable<SDKMessage>) {
      if (m.type === 'system' && m.subtype === 'init') send({ type: 'session', sessionId: m.session_id, auth: how.mode, apiKeySource: m.apiKeySource });
      else if (m.type === 'stream_event') {
        if (m.parent_tool_use_id !== null) continue;
        const e = m.event;
        if (e.type === 'content_block_start' && e.content_block.type === 'text') send({ type: 'text_start' });
        if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') send({ type: 'text', text: e.delta.text });
      } else if (m.type === 'assistant' && m.parent_tool_use_id === null) {
        for (const b of m.message.content) {
          if (b.type !== 'tool_use') continue;
          send({ type: 'tool', id: b.id, name: b.name, ...describeTool(root, b.name, b.input as Record<string, unknown>) });
        }
      } else if (m.type === 'user' && m.parent_tool_use_id === null && Array.isArray(m.message.content)) {
        // tool results: whether each call worked
        for (const b of m.message.content as Array<{ type: string; tool_use_id?: string; is_error?: boolean; content?: unknown }>) {
          if (b.type !== 'tool_result' || !b.tool_use_id) continue;
          const text = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((c: { text?: string }) => c.text ?? '').join('') : '';
          send({ type: 'tool_result', id: b.tool_use_id, ok: !b.is_error, error: b.is_error ? text.slice(0, 400) : undefined });
        }
      } else if (m.type === 'result') {
        send({ type: 'files', turnId: turn.id, files: fileChanges(root, turn) });
        send({
          type: 'done',
          sessionId: m.session_id,
          ok: m.subtype === 'success' && !m.is_error,
          costUsd: m.total_cost_usd,
          durationMs: m.duration_ms,
          error: m.subtype === 'success' ? undefined : m.subtype,
        });
      }
    }
  } catch (e) {
    const aborted = abort.signal.aborted;
    send({ type: 'files', turnId: turn.id, files: fileChanges(root, turn) });
    send({ type: aborted ? 'done' : 'error', ok: false, stopped: aborted, message: aborted ? undefined : String((e as Error).message ?? e) });
  } finally {
    running = null;
  }
}

/** What a tool call is, in the words the chat shows: a kind (for the icon and the group summary) and a label */
function describeTool(root: string, name: string, i: Record<string, unknown>) {
  const rel = (p: unknown) => (typeof p === 'string' ? path.relative(root, path.resolve(root, p)) || p : '');
  const short = (p: unknown) => (typeof p === 'string' ? path.basename(p) : '');
  switch (name) {
    case 'Read':
      return { kind: 'read', label: `Read ${short(i.file_path)}`, detail: rel(i.file_path) };
    case 'Edit':
    case 'MultiEdit':
      return { kind: 'edit', label: `Edited ${short(i.file_path)}`, detail: rel(i.file_path) };
    case 'Write':
      return { kind: 'edit', label: `Wrote ${short(i.file_path)}`, detail: rel(i.file_path) };
    case 'Glob':
      return { kind: 'search', label: `Found files ${String(i.pattern ?? '')}`, detail: String(i.pattern ?? '') };
    case 'Grep':
      return { kind: 'search', label: `Searched for "${String(i.pattern ?? '')}"`, detail: rel(i.path) || String(i.pattern ?? '') };
    case 'Bash': {
      const cmd = String(i.command ?? '');
      const label = /^npx tsc\b/.test(cmd) ? 'Typechecked the code' : /^npx remotion still\b/.test(cmd) ? 'Rendered a still' : `Ran ${cmd.slice(0, 60)}`;
      return { kind: 'command', label, detail: cmd };
    }
    case 'TodoWrite':
      return { kind: 'plan', label: 'Updated the plan', detail: '' };
    default:
      return { kind: 'other', label: name, detail: '' };
  }
}

/** each file the turn changed: lines added and removed, and a unified patch for the inline diff */
function fileChanges(root: string, turn: Turn) {
  return [...turn.files].map(([abs, before]) => {
    const after = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    let added = 0;
    let removed = 0;
    for (const part of diffLines(before ?? '', after)) {
      if (part.added) added += part.count ?? 0;
      if (part.removed) removed += part.count ?? 0;
    }
    const rel = path.relative(root, abs);
    const patch = createTwoFilesPatch(rel, rel, before ?? '', after, '', '', { context: 2 });
    return { path: rel, added, removed, created: before === null, patch: patch.length > 40000 ? patch.slice(0, 40000) + '\n… (diff cut)' : patch };
  });
}

export function stop() {
  running?.abort();
}

/** put back every file a turn changed, as it was before the turn */
export function revert(turnId: string): string[] {
  const turn = turns.get(turnId);
  if (!turn) throw new Error('That turn can no longer be reverted (the editor was restarted).');
  const done: string[] = [];
  for (const [file, before] of turn.files) {
    if (before === null) {
      if (fs.existsSync(file)) fs.rmSync(file);
    } else fs.writeFileSync(file, before);
    done.push(file);
  }
  turns.delete(turnId);
  return done;
}
