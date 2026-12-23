// The files a reply changed: one line each with +added −removed, opening into the diff; Revert puts them back.
import React, { useState } from 'react';
import { ChevronRight, FilePlus, FileText, RotateCcw } from 'lucide-react';
import { FileChange } from './model';

export const ChangedFiles: React.FC<{ files: FileChange[]; reverted?: boolean; onRevert?: () => void }> = ({ files, reverted, onRevert }) => {
  const added = files.reduce((n, f) => n + f.added, 0);
  const removed = files.reduce((n, f) => n + f.removed, 0);
  return (
    <div className={'changed-card' + (reverted ? ' reverted' : '')}>
      <div className="changed-head">
        <span>
          {reverted ? 'Reverted' : 'Changed'} {files.length} {files.length === 1 ? 'file' : 'files'} <Stat added={added} removed={removed} />
        </span>
        {!reverted && onRevert && (
          <button className="link-btn" onClick={onRevert} title="Put these files back as they were before this reply">
            <RotateCcw size={12} /> Revert
          </button>
        )}
      </div>
      {files.map((f) => (
        <FileRow key={f.path} f={f} />
      ))}
    </div>
  );
};

const FileRow: React.FC<{ f: FileChange }> = ({ f }) => {
  const [open, setOpen] = useState(false);
  const name = f.path.split('/').pop();
  const dir = f.path.slice(0, f.path.length - (name?.length ?? 0));
  const Icon = f.created ? FilePlus : FileText;
  return (
    <div className="file">
      <button className="file-row" onClick={() => setOpen(!open)}>
        <Icon size={13} className="dim" />
        <span className="file-path">
          <b>{name}</b> <span className="dim">{dir}</span>
        </span>
        <Stat added={f.added} removed={f.removed} />
        <ChevronRight size={12} className={'work-chev show' + (open ? ' rot' : '')} />
      </button>
      {open && <Patch patch={f.patch} />}
    </div>
  );
};

const Stat: React.FC<{ added: number; removed: number }> = ({ added, removed }) => (
  <span className="stat">
    <span className="add">+{added}</span> <span className="del">−{removed}</span>
  </span>
);

/** a unified diff, coloured line by line (file headers dropped) */
const Patch: React.FC<{ patch: string }> = ({ patch }) => {
  const lines = patch.split('\n').filter((l) => !/^(={3,}|Index:|--- |\+\+\+ |\\ No newline)/.test(l));
  return (
    <pre className="patch">
      {lines.map((l, i) => (
        <div key={i} className={l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : ''}>
          {l || ' '}
        </div>
      ))}
    </pre>
  );
};
