// The work log: what Claude did between its words, after T3 Code's.
//   one tool call       shown inline: icon + label ("Edited s02.ts")
//   several in a row    one summary line ("Changed 1 file, Read 3 files") that opens into the calls
//   running             the current call shimmers
//   failed or refused   red icon, and the reason when opened
import React, { useState } from 'react';
import { ChevronRight, CircleAlert, Eye, ListTodo, Search, SquarePen, Terminal, Wrench, X } from 'lucide-react';
import { ToolKind, ToolPart, summarize } from './model';

const ICON: Record<ToolKind, React.FC<{ size?: number }>> = {
  read: Eye,
  edit: SquarePen,
  search: Search,
  command: Terminal,
  plan: ListTodo,
  other: Wrench,
};

export const WorkGroup: React.FC<{ tools: ToolPart[]; live: boolean }> = ({ tools, live }) => {
  const [open, setOpen] = useState(false);
  const running = tools.find((t) => t.status === 'running');
  const failed = tools.filter((t) => t.status === 'error').length;
  if (tools.length === 1) return <WorkRow t={tools[0]} live={live} />;
  return (
    <div className="work">
      <button className={'work-row work-toggle' + (running && live ? ' shimmer' : '')} onClick={() => setOpen(!open)}>
        <span className="work-icon">
          <ChevronRight size={14} className={open ? 'rot' : ''} />
        </span>
        <span className="work-label">
          {running && live ? running.label : summarize(tools)}
          {failed > 0 && <span className="work-failed"> · {failed} refused or failed</span>}
        </span>
      </button>
      {open && (
        <div className="work-entries">
          {tools.map((t) => (
            <WorkRow key={t.id} t={t} live={live} />
          ))}
        </div>
      )}
    </div>
  );
};

export const WorkRow: React.FC<{ t: ToolPart; live: boolean }> = ({ t, live }) => {
  const [open, setOpen] = useState(false);
  const Icon = t.status === 'error' ? CircleAlert : ICON[t.tool] ?? Wrench;
  const hasMore = !!(t.detail || t.error);
  return (
    <div className="work">
      <button className={'work-row' + (t.status === 'running' && live ? ' shimmer' : '') + (t.status === 'error' ? ' failed' : '')} onClick={() => hasMore && setOpen(!open)} title={t.detail}>
        <span className="work-icon">
          <Icon size={14} />
        </span>
        <span className="work-label">{t.label}</span>
        {t.status === 'error' && <X size={12} className="work-x" />}
        {hasMore && <ChevronRight size={12} className={'work-chev' + (open ? ' rot' : '')} />}
      </button>
      {open && (
        <pre className="work-detail">
          {t.detail}
          {t.error ? `\n${t.error}` : ''}
        </pre>
      )}
    </div>
  );
};

/** after a turn: all its work behind one line, "Worked for 41s" */
export const WorkFold: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="work-fold">
      <button className="work-row work-toggle fold" onClick={() => setOpen(!open)}>
        <span className="work-label">{label}</span>
        <ChevronRight size={12} className={'work-chev show' + (open ? ' rot' : '')} />
      </button>
      {open && <div className="work-fold-body">{children}</div>}
    </div>
  );
};
