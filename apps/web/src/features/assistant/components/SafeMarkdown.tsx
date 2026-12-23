import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

interface SafeMarkdownProps {
  content: string;
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-[var(--tp-text-primary)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-[var(--tp-bg-muted)] px-1.5 py-0.5 font-mono text-[0.82em] text-[var(--tp-text-primary)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)]">
      <div className="flex select-none items-center justify-between border-b border-[var(--tp-border)] bg-[var(--tp-bg-muted)] px-3 py-1.5 text-[11px] font-medium text-[var(--tp-text-secondary)]">
        <span className="uppercase tracking-wider">{language || 'text'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-[var(--tp-bg-surface)] hover:text-[var(--tp-text-primary)]"
          aria-label="Copy code block"
        >
          {copied ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Copy className="h-3 w-3" aria-hidden="true" />
          )}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-[var(--tp-text-primary)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders untrusted Markdown strictly as React elements (no dangerouslySetInnerHTML).
 */
export function SafeMarkdown({ content }: SafeMarkdownProps) {
  const blocks: ReactNode[] = [];
  const fenceSplit = content.split(/(```[\w-]*\n[\s\S]*?```)/g);

  fenceSplit.forEach((segment, segIdx) => {
    if (segment.startsWith('```') && segment.endsWith('```')) {
      const inner = segment.slice(3, -3);
      const newlineIdx = inner.indexOf('\n');
      const language = newlineIdx >= 0 ? inner.slice(0, newlineIdx).trim() : '';
      const code = newlineIdx >= 0 ? inner.slice(newlineIdx + 1) : inner;
      blocks.push(<CodeBlock key={`code-${segIdx}`} language={language} code={code} />);
      return;
    }

    const lines = segment.split(/\r?\n/);
    let listItems: string[] = [];
    let listOrdered = false;
    let listStart = 1;
    let blockKey = 0;

    const flushList = () => {
      if (listItems.length === 0) return;
      const items = listItems.map((item, idx) => (
        <li key={idx} className="leading-relaxed">
          {renderInline(item)}
        </li>
      ));
      blocks.push(
        listOrdered ? (
          <ol
            key={`ol-${segIdx}-${blockKey++}`}
            start={listStart !== 1 ? listStart : undefined}
            className="my-1.5 list-decimal space-y-1 pl-5 text-sm"
          >
            {items}
          </ol>
        ) : (
          <ul
            key={`ul-${segIdx}-${blockKey++}`}
            className="my-1.5 list-disc space-y-1 pl-5 text-sm"
          >
            {items}
          </ul>
        ),
      );
      listItems = [];
      listStart = 1;
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }
      if (line.startsWith('### ')) {
        flushList();
        blocks.push(
          <h4
            key={`h4-${segIdx}-${blockKey++}`}
            className="mt-3 mb-1 text-sm font-semibold text-[var(--tp-text-primary)]"
          >
            {renderInline(line.slice(4))}
          </h4>,
        );
      } else if (line.startsWith('## ')) {
        flushList();
        blocks.push(
          <h3
            key={`h3-${segIdx}-${blockKey++}`}
            className="mt-3 mb-1 text-sm font-semibold text-[var(--tp-text-primary)]"
          >
            {renderInline(line.slice(3))}
          </h3>,
        );
      } else if (line.startsWith('# ')) {
        flushList();
        blocks.push(
          <h2
            key={`h2-${segIdx}-${blockKey++}`}
            className="mt-3 mb-1 text-base font-semibold text-[var(--tp-text-primary)]"
          >
            {renderInline(line.slice(2))}
          </h2>,
        );
      } else if (/^[-*]\s+/.test(line)) {
        if (listOrdered) flushList();
        listOrdered = false;
        listItems.push(line.replace(/^[-*]\s+/, ''));
      } else if (/^\d+\.\s+/.test(line)) {
        const numMatch = line.match(/^(\d+)\.\s+/);
        if (!listOrdered && listItems.length > 0) flushList();
        if (listItems.length === 0 && numMatch) {
          listStart = Number.parseInt(numMatch[1] ?? '1', 10) || 1;
        }
        listOrdered = true;
        listItems.push(line.replace(/^\d+\.\s+/, ''));
      } else {
        flushList();
        blocks.push(
          <p
            key={`p-${segIdx}-${blockKey++}`}
            className="my-1.5 text-sm leading-relaxed text-[var(--tp-text-primary)]"
          >
            {renderInline(line)}
          </p>,
        );
      }
    }
    flushList();
  });

  return <div className="space-y-0.5">{blocks}</div>;
}
