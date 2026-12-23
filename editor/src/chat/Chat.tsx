// The chat panel: talk to Claude about the film without leaving the editor. Its UX follows T3 Code's chat:
//   timeline    your messages as bubbles on the right; Claude's replies as plain markdown, streamed block by
//               block; copy and time on hover
//   work log    tool calls grouped and summarised, the running one shimmering; after the turn all of it
//               folds under "Worked for 41s"
//   files       what a reply changed, +added −removed, the diff inline, Revert
//   status      "Working for 12s" while it runs; Stop (or Esc); messages sent meanwhile wait in a queue
//   scrolling   follows the newest text unless you scroll up; then "Jump to latest"
// The transcript and Claude's session survive a reload (localStorage).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, CircleAlert, RotateCw, Sparkles } from 'lucide-react';
import { ClaudeMsg, Msg, applyEvent, clock, duration, newId, segments } from './model';
import { Markdown, CopyButton } from './Markdown';
import { WorkFold, WorkGroup } from './WorkLog';
import { ChangedFiles } from './ChangedFiles';
import { Composer, Mention, Queued } from './Composer';

const LS = (k: string) => `film-editor:chat2:${k}`;

const SUGGESTIONS = ['Make this scene darker and moodier', 'Start the storm at the playhead', 'Add a scene after s01 where a planet slowly spins', 'Tighten the pacing: no scene longer than 6 seconds'];

type Props = { context: unknown; contextLabel: string; mentions: Mention[] };

export const Chat: React.FC<Props> = ({ context, contextLabel, mentions }) => {
  const [msgs, setMsgs] = useState<Msg[]>(() => JSON.parse(localStorage.getItem(LS('msgs')) || '[]'));
  const [sessionId, setSessionId] = useState<string | undefined>(() => localStorage.getItem(LS('session')) || undefined);
  const [status, setStatus] = useState<{ ready: boolean; auth?: 'api-key' | 'subscription' | 'none'; model?: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [queue, setQueue] = useState<Queued[]>([]);
  const [busy, setBusy] = useState(false);
  const [attach, setAttach] = useState(true);
  const [following, setFollowing] = useState(true);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/chat/status').then((r) => r.json()).then(setStatus).catch(() => setStatus({ ready: false }));
  }, []);
  useEffect(() => {
    // a turn cut off by a reload is not still running
    const saved = msgs.map((m) => (m.role === 'claude' && !m.done ? { ...m, done: true, stopped: true } : m));
    localStorage.setItem(LS('msgs'), JSON.stringify(saved.slice(-200)));
  }, [msgs]);
  useEffect(() => {
    if (sessionId) localStorage.setItem(LS('session'), sessionId);
    else localStorage.removeItem(LS('session'));
  }, [sessionId]);
  // a new selection is attached again by default
  useEffect(() => setAttach(true), [contextLabel]);

  // follow the end unless the reader scrolled up
  useLayoutEffect(() => {
    if (following && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [msgs, following]);
  const onScroll = () => {
    const el = list.current!;
    setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };
  const jump = () => {
    setFollowing(true);
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  };

  const patch = (id: string, f: (m: ClaudeMsg) => ClaudeMsg) => setMsgs((all) => all.map((m) => (m.id === id && m.role === 'claude' ? f(m) : m)));

  const run = useCallback(
    async (text: string) => {
      setBusy(true);
      setFollowing(true);
      const reply: ClaudeMsg = { role: 'claude', id: newId(), at: Date.now(), parts: [], files: [], done: false };
      const label = attach ? contextLabel : 'no selection';
      setMsgs((m) => [...m, { role: 'user', id: newId(), text, context: label, at: Date.now() }, reply]);
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message: text, context: attach ? context : { note: 'The director sent this without a selection.' }, sessionId }),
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
            if (e.type === 'session' || e.type === 'done') e.sessionId && setSessionId(e.sessionId);
            if (e.type === 'error' && e.code === 'no_auth') setStatus({ ready: false, auth: 'none' });
            patch(reply.id, (m) => applyEvent(m, e));
          }
        }
      } catch (e) {
        patch(reply.id, (m) => applyEvent(m, { type: 'error', message: String((e as Error).message ?? e) }));
      } finally {
        patch(reply.id, (m) => (m.done ? m : applyEvent(m, { type: 'done', ok: false, stopped: true })));
        setBusy(false);
      }
    },
    [attach, context, contextLabel, sessionId],
  );

  // queued messages go out one by one as each reply finishes
  useEffect(() => {
    if (busy || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    run(next.text);
  }, [busy, queue, run]);

  const send = (text: string) => {
    if (busy) setQueue((q) => [...q, { id: newId(), text }]);
    else run(text);
  };
  const stop = useCallback(() => {
    fetch('/api/chat/stop', { method: 'POST' });
  }, []);
  const sendNow = (id: string) => {
    setQueue((q) => [...q.filter((x) => x.id === id), ...q.filter((x) => x.id !== id)]);
    stop();
  };

  const revert = async (m: ClaudeMsg) => {
    if (!m.turnId) return;
    const r = await fetch('/api/chat/revert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turnId: m.turnId }) }).then((x) => x.json());
    patch(m.id, (x) => ({ ...x, reverted: !r.error, error: r.error ?? x.error }));
  };

  const retry = (i: number) => {
    const before = msgs.slice(0, i).reverse().find((m) => m.role === 'user');
    if (before?.role === 'user') send(before.text);
  };

  const history = msgs.filter((m) => m.role === 'user').map((m) => m.text);

  return (
    <div className="chat">
      <div className="chat-head">
        <span className="dim">
          {status?.model ?? 'Claude'}
          {status?.auth === 'subscription' && ' · your Claude subscription'}
          {status?.auth === 'api-key' && ' · API key'}
        </span>
        <button
          className="link-btn"
          onClick={() => {
            setMsgs([]);
            setSessionId(undefined);
            setQueue([]);
          }}
          disabled={busy}
        >
          New chat
        </button>
      </div>

      <div className="chat-list" ref={list} onScroll={onScroll}>
        {status && !status.ready && (
          <div className="chat-setup">
            <strong>Claude Code isn't set up on this computer</strong>
            <p>
              Install Claude Code and log in once by running <code>claude</code> in a terminal, then send a message here.
            </p>
          </div>
        )}

        {msgs.length === 0 && status?.ready !== false && (
          <div className="chat-empty">
            <Sparkles size={18} />
            <div className="chat-empty-title">What should we change?</div>
            <div className="dim">Select something on the timeline, then say what you want.</div>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion" onClick={() => setDraft(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {msgs.map((m, i) =>
          m.role === 'user' ? (
            <div key={m.id} className="user-row">
              <div className="bubble">{m.text}</div>
              <div className="meta">
                <span>{m.context}</span>
                <span>·</span>
                <span>{clock(m.at)}</span>
              </div>
            </div>
          ) : (
            <Reply key={m.id} m={m} showCost={status?.auth === 'api-key'} onRevert={() => revert(m)} onRetry={() => retry(i)} />
          ),
        )}
      </div>

      {!following && (
        <button className="jump" onClick={jump}>
          <ArrowDown size={12} /> Jump to latest{queue.length ? ` · ${queue.length} queued` : ''}
        </button>
      )}

      <Composer
        busy={busy}
        contextLabel={contextLabel}
        attach={attach}
        onAttach={setAttach}
        mentions={mentions}
        history={history}
        queued={queue}
        draft={draft}
        onDraft={setDraft}
        onSend={send}
        onStop={stop}
        onSendNow={sendNow}
        onUnqueue={(id) => setQueue((q) => q.filter((x) => x.id !== id))}
      />
    </div>
  );
};

/** one reply from Claude */
const Reply: React.FC<{ m: ClaudeMsg; showCost: boolean; onRevert: () => void; onRetry: () => void }> = ({ m, showCost, onRevert, onRetry }) => {
  const segs = segments(m.parts);
  const hasWork = segs.some((s) => s.kind === 'work');
  // after the turn: the work (and the talk around it) folds away, leaving the final words
  const lastText = m.done ? [...segs].reverse().find((s) => s.kind === 'text') : undefined;
  const folded = m.done && hasWork ? segs.filter((s) => s !== lastText) : [];
  const shown = m.done && hasWork ? (lastText ? [lastText] : []) : segs;
  const finalText = segs.filter((s) => s.kind === 'text').map((s) => (s as { text: string }).text).join('\n\n');

  const render = (s: (typeof segs)[number], i: number, live: boolean) =>
    s.kind === 'text' ? <Markdown key={i} text={s.text} streaming={live && i === segs.length - 1} /> : <WorkGroup key={i} tools={s.tools} live={live} />;

  return (
    <div className="reply">
      {folded.length > 0 && (
        <WorkFold label={`${m.stopped ? 'Stopped after' : 'Worked for'} ${duration(m.durationMs ?? 0)}`}>{folded.map((s, i) => render(s, i, false))}</WorkFold>
      )}
      {shown.map((s) => render(s, segs.indexOf(s), !m.done))}
      {!m.done && <Working since={m.at} />}
      {m.done && m.stopped && !hasWork && !finalText && <div className="dim small">Stopped.</div>}
      {m.error && (
        <div className="error-row">
          <CircleAlert size={13} />
          <span>{m.error}</span>
          <button className="link-btn" onClick={onRetry}>
            <RotateCw size={12} /> Retry
          </button>
        </div>
      )}
      {m.done && m.files.length > 0 && <ChangedFiles files={m.files} reverted={m.reverted} onRevert={m.turnId ? onRevert : undefined} />}
      {m.done && (
        <div className="meta reply-meta">
          {finalText && <CopyButton text={finalText} />}
          <span>{clock(m.at)}</span>
          {showCost && m.cost !== undefined && <span>· ${m.cost.toFixed(3)}</span>}
        </div>
      )}
    </div>
  );
};

/** "Working for 12s": the clock is written straight into the DOM, so it does not re-render the timeline */
const Working: React.FC<{ since: number }> = ({ since }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tick = () => ref.current && (ref.current.textContent = duration(Date.now() - since));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return (
    <div className="working shimmer">
      Working for{' '}<span ref={ref} />
    </div>
  );
};
