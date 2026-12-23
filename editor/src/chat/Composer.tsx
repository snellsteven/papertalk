// The composer, after T3 Code's:
//   Enter sends, Shift+Enter is a new line; ↑ / ↓ in an empty box (or at its start) walk earlier prompts
//   @ opens a menu of scenes and beats; ↑/↓ choose, Enter or Tab insert, Esc closes
//   the context chip says what the message is about (the selection, the playhead); × sends without it
//   while Claude works, the button is a red Stop (Esc too) and new messages wait in a queue
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, AtSign, Crosshair, Square, X } from 'lucide-react';

export type Mention = { insert: string; label: string; hint: string };
export type Queued = { id: string; text: string };

type Props = {
  busy: boolean;
  contextLabel: string;
  attach: boolean;
  onAttach: (on: boolean) => void;
  mentions: Mention[];
  history: string[]; // earlier prompts, oldest first
  queued: Queued[];
  draft: string;
  onDraft: (s: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onSendNow: (id: string) => void;
  onUnqueue: (id: string) => void;
};

export const Composer: React.FC<Props> = (p) => {
  const box = useRef<HTMLTextAreaElement>(null);
  const [hist, setHist] = useState(-1); // index into history while walking it, -1 = not walking
  const [menu, setMenu] = useState<{ query: string; at: number; index: number } | null>(null);

  // grow with the text, up to a limit
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(160, el.scrollHeight) + 'px';
  }, [p.draft]);

  const options = useMemo(() => {
    if (!menu) return [];
    const q = menu.query.toLowerCase();
    return p.mentions.filter((m) => !q || m.label.toLowerCase().includes(q) || m.insert.toLowerCase().includes(q)).slice(0, 8);
  }, [menu, p.mentions]);

  const findMention = (value: string, caret: number) => {
    const m = value.slice(0, caret).match(/(^|\s)@([^\s@]*)$/);
    return m ? { query: m[2], at: caret - m[2].length - 1 } : null;
  };

  const insertMention = (m: Mention) => {
    if (!menu || !box.current) return;
    const el = box.current;
    const caret = el.selectionStart;
    const next = p.draft.slice(0, menu.at) + m.insert + ' ' + p.draft.slice(caret);
    p.onDraft(next);
    setMenu(null);
    requestAnimationFrame(() => {
      const pos = menu.at + m.insert.length + 1;
      el.setSelectionRange(pos, pos);
      el.focus();
    });
  };

  const send = () => {
    const text = p.draft.trim();
    if (!text) return;
    p.onSend(text);
    p.onDraft('');
    setHist(-1);
    setMenu(null);
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (menu && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setMenu({ ...menu, index: (menu.index + d + options.length) % options.length });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(options[menu.index] ?? options[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenu(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
      return;
    }
    if (e.key === 'Escape' && p.busy && !p.draft) {
      e.preventDefault();
      p.onStop();
      return;
    }
    // prompt history: only from an empty box or the very start of the text
    const el = e.currentTarget;
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
    if (e.key === 'ArrowUp' && (atStart || !p.draft) && p.history.length) {
      e.preventDefault();
      const i = hist === -1 ? p.history.length - 1 : Math.max(0, hist - 1);
      setHist(i);
      p.onDraft(p.history[i]);
      return;
    }
    if (e.key === 'ArrowDown' && hist !== -1 && el.selectionStart === p.draft.length) {
      e.preventDefault();
      const i = hist + 1;
      if (i >= p.history.length) {
        setHist(-1);
        p.onDraft('');
      } else {
        setHist(i);
        p.onDraft(p.history[i]);
      }
    }
  };

  // Esc stops a running turn when the box is not in use
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !p.busy) return;
      if (document.activeElement === box.current) return; // handled in onKey
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest?.('input, textarea')) return;
      p.onStop();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [p.busy, p.onStop]);

  return (
    <div className="composer">
      {p.queued.length > 0 && (
        <div className="queue">
          {p.queued.map((q) => (
            <div key={q.id} className="queued">
              <span className="queued-text">{q.text}</span>
              <button className="link-btn" onClick={() => p.onSendNow(q.id)} title="Stop the current reply and send this now">
                Send now
              </button>
              <button className="icon-btn" onClick={() => p.onUnqueue(q.id)} title="Remove">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="composer-box">
        <div className="chips">
          {p.attach ? (
            <span className="chip" title="Sent with your message, so 'this' and 'here' mean something">
              <Crosshair size={11} />
              <span className="chip-label">{p.contextLabel}</span>
              <button className="chip-x" onClick={() => p.onAttach(false)} title="Send without the selection">
                <X size={11} />
              </button>
            </span>
          ) : (
            <button className="chip off" onClick={() => p.onAttach(true)}>
              <Crosshair size={11} /> attach selection
            </button>
          )}
        </div>

        {menu && options.length > 0 && (
          <div className="mention-menu">
            {options.map((o, i) => (
              <button key={o.insert + i} className={'mention' + (i === menu.index ? ' on' : '')} onMouseDown={(e) => (e.preventDefault(), insertMention(o))} onMouseEnter={() => setMenu({ ...menu, index: i })}>
                <AtSign size={12} />
                <span>{o.label}</span>
                <span className="dim">{o.hint}</span>
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={box}
          rows={1}
          value={p.draft}
          placeholder={p.busy ? 'Queue a follow-up… (Esc stops)' : 'Direct the film… (@ for scenes and beats)'}
          onChange={(e) => {
            p.onDraft(e.target.value);
            setHist(-1);
            const m = findMention(e.target.value, e.target.selectionStart);
            setMenu(m ? { ...m, index: 0 } : null);
          }}
          onKeyDown={onKey}
          onBlur={() => setTimeout(() => setMenu(null), 100)}
        />

        <div className="composer-foot">
          <span className="dim hint">Enter sends · Shift+Enter new line · ↑ earlier prompts</span>
          {p.busy && !p.draft.trim() ? (
            <button className="round-btn stop" onClick={p.onStop} title="Stop (Esc)">
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button className="round-btn send" onClick={send} disabled={!p.draft.trim()} title={p.busy ? 'Queue (sends when Claude finishes)' : 'Send (Enter)'}>
              <ArrowUp size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
