// The chat panel: talk to Claude about the film without leaving the editor.
// Each message carries the editor's context (selection + playhead). Replies stream in; tool calls show as
// small lines; the files a reply changed are listed with a Revert button. The transcript and the Claude
// session survive a page reload (localStorage), so a long conversation keeps its memory.
import React, { useEffect, useRef, useState } from 'react';

type Tool = { name: string; detail: string };
type Msg =
  | { role: 'user'; text: string; context: string }
  | { role: 'claude'; text: string; tools: Tool[]; files: string[]; turnId?: string; done: boolean; ok?: boolean; error?: string; cost?: number; reverted?: boolean };

const LS = (k: string) => `film-editor:chat:${k}`;

type Props = {
  context: unknown; // what is selected + playhead, sent with every message
  contextLabel: string; // the same in a few words, shown above the box
};

export const Chat: React.FC<Props> = ({ context, contextLabel }) => {
  const [msgs, setMsgs] = useState<Msg[]>(() => JSON.parse(localStorage.getItem(LS('msgs')) || '[]'));
  const [sessionId, setSessionId] = useState<string | undefined>(() => localStorage.getItem(LS('session')) || undefined);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ready: boolean; auth?: 'api-key' | 'subscription' | 'none'; model?: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/chat/status').then((r) => r.json()).then(setStatus).catch(() => setStatus({ ready: false }));
  }, []);
  useEffect(() => {
    localStorage.setItem(LS('msgs'), JSON.stringify(msgs.slice(-200)));
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [msgs]);
  useEffect(() => {
    if (sessionId) localStorage.setItem(LS('session'), sessionId);
    else localStorage.removeItem(LS('session'));
  }, [sessionId]);

  /** change the reply being streamed (always the last message) */
  const patchLast = (f: (m: Extract<Msg, { role: 'claude' }>) => Partial<Extract<Msg, { role: 'claude' }>>) =>
    setMsgs((all) => {
      const last = all[all.length - 1];
      if (!last || last.role !== 'claude') return all;
      return [...all.slice(0, -1), { ...last, ...f(last) }];
    });

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    setBusy(true);
    setMsgs((m) => [...m, { role: 'user', text, context: contextLabel }, { role: 'claude', text: '', tools: [], files: [], done: false }]);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: text, context, sessionId }),
      });
      if (!res.ok || !res.body) throw new Error(`The editor server answered ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === 'session') setSessionId(e.sessionId);
          if (e.type === 'text') patchLast((m) => ({ text: (m.text + e.text).replace(/^\s+/, '') }));
          if (e.type === 'tool') patchLast((m) => ({ tools: [...m.tools, { name: e.name, detail: e.detail }] }));
          if (e.type === 'files') patchLast(() => ({ files: e.files, turnId: e.turnId }));
          if (e.type === 'done') {
            if (e.sessionId) setSessionId(e.sessionId);
            patchLast(() => ({ done: true, ok: e.ok, cost: e.costUsd, error: e.ok ? undefined : e.message ?? e.error }));
          }
          if (e.type === 'error') {
            patchLast(() => ({ done: true, ok: false, error: e.message }));
            if (e.code === 'no_auth') setStatus({ ready: false, auth: 'none' });
          }
        }
      }
    } catch (e) {
      patchLast(() => ({ done: true, ok: false, error: String((e as Error).message ?? e) }));
    } finally {
      patchLast((m) => (m.done ? {} : { done: true }));
      setBusy(false);
    }
  };

  const revertTurn = async (i: number) => {
    const m = msgs[i];
    if (m.role !== 'claude' || !m.turnId) return;
    const r = await fetch('/api/chat/revert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turnId: m.turnId }) }).then((x) => x.json());
    setMsgs((all) => all.map((x, k) => (k === i && x.role === 'claude' ? { ...x, reverted: !r.error, error: r.error ?? x.error } : x)));
  };

  const newChat = () => {
    setMsgs([]);
    setSessionId(undefined);
  };

  return (
    <div className="chat">
      <div className="chat-head">
        <span className="dim">
          {status?.model ?? 'Claude'}
          {status?.auth === 'subscription' && ' · your Claude subscription'}
          {status?.auth === 'api-key' && ' · API key'}
        </span>
        <button className="link" onClick={newChat} disabled={busy}>New chat</button>
      </div>

      <div className="chat-list" ref={list}>
        {status && !status.ready && (
          <div className="chat-setup">
            <strong>Claude Code isn't set up on this computer</strong>
            <p>Install Claude Code and log in once by running <code>claude</code> in a terminal, then send a message here.</p>
          </div>
        )}
        {msgs.length === 0 && status?.ready && (
          <div className="chat-empty dim">
            Select something on the timeline and say what you want, e.g. "make this darker", "start the storm here", "add a scene after s01 where a planet spins".
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="msg user">
              <div className="ctx">{m.context}</div>
              <div className="body">{m.text}</div>
            </div>
          ) : (
            <div key={i} className="msg claude">
              {m.tools.length > 0 && (
                <div className="tool-calls">
                  {m.tools.map((t, k) => (
                    <div key={k} className="tool">
                      <b>{t.name}</b> {t.detail}
                    </div>
                  ))}
                </div>
              )}
              {m.text && <div className="body">{m.text}</div>}
              {!m.done && <div className="dim working">working…</div>}
              {m.error && <div className="err">{m.error}</div>}
              {m.done && m.files.length > 0 && (
                <div className="changed">
                  <span className="dim">{m.reverted ? 'reverted:' : 'changed:'}</span> {m.files.join(', ')}
                  {!m.reverted && m.turnId && (
                    <button className="link" onClick={() => revertTurn(i)}>Revert</button>
                  )}
                </div>
              )}
              {m.done && m.cost !== undefined && status?.auth === 'api-key' && <div className="dim cost">${m.cost.toFixed(3)}</div>}
            </div>
          ),
        )}
      </div>

      <div className="chat-input">
        <div className="ctx">about: {contextLabel}</div>
        <textarea
          value={input}
          placeholder={busy ? 'Claude is working…' : 'Direct the film…'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendMessage();
            }
          }}
          rows={3}
        />
        <div className="buttons">
          {busy ? (
            <button onClick={() => fetch('/api/chat/stop', { method: 'POST' })}>Stop</button>
          ) : (
            <button className="primary" onClick={sendMessage} disabled={!input.trim()}>Send</button>
          )}
          <span className="dim hint">Enter sends · Shift+Enter new line</span>
        </div>
      </div>
    </div>
  );
};
