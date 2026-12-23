// Markdown for Claude's replies. While a reply streams, finished blocks are rendered once and kept (memo);
// only the open tail re-renders, and each new block fades in (T3 Code's approach, with their block splitter).
import React, { memo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import { splitMarkdownStreamBlocks } from '../vendor/t3code/markdownStreamBlocks';

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
};

const plugins = [remarkGfm];

const Block = memo(({ text }: { text: string }) => (
  <ReactMarkdown remarkPlugins={plugins} components={components}>
    {text}
  </ReactMarkdown>
));

export const Markdown: React.FC<{ text: string; streaming: boolean }> = ({ text, streaming }) => {
  if (!streaming) {
    return (
      <div className="md">
        <Block text={text} />
      </div>
    );
  }
  const split = splitMarkdownStreamBlocks(text);
  if (!split) {
    return (
      <div className="md" data-streaming>
        <Block text={text} />
      </div>
    );
  }
  return (
    <div className="md" data-streaming>
      {split.finished.map((b, i) => (
        <Block key={i} text={b} />
      ))}
      {split.tail && <Block key="tail" text={split.tail} />}
    </div>
  );
};

/** a fenced code block with a copy button */
const CodeBlock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [copied, setCopied] = useState(false);
  const ref = React.useRef<HTMLPreElement>(null);
  return (
    <div className="code-block">
      <button
        className="icon-btn code-copy"
        title={copied ? 'Copied' : 'Copy'}
        onClick={() => {
          navigator.clipboard.writeText(ref.current?.innerText ?? '');
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
};

export const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="icon-btn"
      title={copied ? 'Copied' : 'Copy'}
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
};
