import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
  compact?: boolean;
  onSelectPath?: (path: string) => void;
}

function isSafeUrl(url: string): boolean {
  if (url.startsWith('./') || url.startsWith('../') || url.startsWith('#')) return true;
  try {
    const parsed = new URL(url, 'https://example.com');
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function normalizeRelativeRepoPath(url: string): string | null {
  if (!url.startsWith('./') && !url.startsWith('../')) return null;
  const clean = url.split('#')[0].replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
  return clean || null;
}

function renderInline(
  text: string,
  onSelectPath?: (path: string) => void
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(`[^`]+`|!\[[^\]]*\]\([^)]+\)|\*\*\[[^\]]+\]\([^)]+\)\*\*|\*\*[^*]+\*\*|_[^_]+_|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`code-${keyIdx++}`}
          className="px-1.5 py-0.5 text-[0.85em] font-mono bg-zinc-100 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100 rounded border border-zinc-200/80 dark:border-zinc-700/80"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('![')) {
      const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(token);
      if (imgMatch && /^https?:\/\//i.test(imgMatch[2])) {
        nodes.push(
          <img
            key={`img-${keyIdx++}`}
            src={imgMatch[2]}
            alt={imgMatch[1]}
            loading="lazy"
            className="inline-block align-middle max-h-6 mr-1.5 my-0.5"
          />
        );
      } else if (imgMatch) {
        nodes.push(
          <span
            key={`img-alt-${keyIdx++}`}
            className="inline-block text-xs font-mono text-zinc-500 dark:text-zinc-400"
          >
            [{imgMatch[1] || 'image'}]
          </span>
        );
      }
    } else if (token.startsWith('**[') && token.endsWith(')**')) {
      const inner = token.slice(2, -2);
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(inner);
      if (linkMatch && isSafeUrl(linkMatch[2])) {
        const relPath = normalizeRelativeRepoPath(linkMatch[2]);
        if (relPath && onSelectPath) {
          nodes.push(
            <button
              key={`slink-${keyIdx++}`}
              type="button"
              onClick={() => onSelectPath(relPath)}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline underline-offset-2 cursor-pointer"
            >
              {linkMatch[1]}
            </button>
          );
        } else {
          nodes.push(
            <a
              key={`slink-${keyIdx++}`}
              href={linkMatch[2]}
              target={linkMatch[2].startsWith('http') ? '_blank' : undefined}
              rel={linkMatch[2].startsWith('http') ? 'noopener noreferrer' : undefined}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline underline-offset-2"
            >
              {linkMatch[1]}
            </a>
          );
        }
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`strong-${keyIdx++}`} className="font-semibold text-zinc-950 dark:text-zinc-50">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      nodes.push(
        <em key={`em-${keyIdx++}`} className="italic text-zinc-600 dark:text-zinc-400">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeUrl(linkMatch[2])) {
        const label = linkMatch[1];
        const isCodeLabel = label.startsWith('`') && label.endsWith('`');
        const labelNode = isCodeLabel ? (
          <code className="px-1.5 py-0.5 text-[0.85em] font-mono bg-zinc-100 dark:bg-zinc-800/80 rounded">
            {label.slice(1, -1)}
          </code>
        ) : (
          label
        );
        const relPath = normalizeRelativeRepoPath(linkMatch[2]);
        if (relPath && onSelectPath) {
          nodes.push(
            <button
              key={`link-${keyIdx++}`}
              type="button"
              onClick={() => onSelectPath(relPath)}
              className="text-blue-600 dark:text-blue-400 hover:underline underline-offset-2 cursor-pointer"
            >
              {labelNode}
            </button>
          );
        } else {
          nodes.push(
            <a
              key={`link-${keyIdx++}`}
              href={linkMatch[2]}
              target={linkMatch[2].startsWith('http') ? '_blank' : undefined}
              rel={linkMatch[2].startsWith('http') ? 'noopener noreferrer' : undefined}
              className="text-blue-600 dark:text-blue-400 hover:underline underline-offset-2"
            >
              {labelNode}
            </a>
          );
        }
      } else {
        nodes.push(token);
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-zinc-800 text-xs text-zinc-400">
        <span className="font-mono">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copié' : 'Copier'}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-xs leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownView({ content, compact = false, onSelectPath }: MarkdownViewProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(<CodeBlock key={`cb-${i}`} code={codeLines.join('\n')} lang={lang} />);
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // GitHub-flavored Markdown table
    if (
      line.trim().startsWith('|') &&
      i + 1 < lines.length &&
      /^\|?\s*[-:]+\s*\|/.test(lines[i + 1].trim())
    ) {
      const headerCells = parseTableRow(line);
      i += 2; // skip separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                {headerCells.map((cell, idx) => (
                  <th key={idx} className="py-2.5 px-3.5 whitespace-nowrap">
                    {renderInline(cell, onSelectPath)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300 align-top"
                    >
                      {renderInline(cell, onSelectPath)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^(\*\*\*+|---+|___+)$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${i}`} className="my-5 border-zinc-200 dark:border-zinc-800" />);
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      if (level === 1) {
        blocks.push(
          <h1
            key={`h1-${i}`}
            className={`font-display font-bold tracking-tight text-zinc-950 dark:text-zinc-50 ${
              compact ? 'text-lg mt-4 mb-2' : 'text-2xl mt-1 mb-4 pb-3 border-b border-zinc-200 dark:border-zinc-800'
            }`}
          >
            {renderInline(text, onSelectPath)}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={`h2-${i}`}
            className={`font-display font-semibold tracking-tight text-zinc-950 dark:text-zinc-100 ${
              compact ? 'text-base mt-3 mb-1.5' : 'text-lg mt-6 mb-2.5 pb-1.5 border-b border-zinc-100 dark:border-zinc-800/80'
            }`}
          >
            {renderInline(text, onSelectPath)}
          </h2>
        );
      } else {
        blocks.push(
          <h3
            key={`h3-${i}`}
            className="font-display font-semibold text-sm text-zinc-900 dark:text-zinc-100 mt-4 mb-1.5"
          >
            {renderInline(text, onSelectPath)}
          </h3>
        );
      }
      i += 1;
      continue;
    }

    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-4 px-4 py-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-700 dark:text-zinc-300"
        >
          {renderInline(quoteLines.join(' '), onSelectPath)}
        </blockquote>
      );
      continue;
    }

    if (/^[-*+]\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-3 space-y-1.5 pl-5 list-disc text-sm text-zinc-700 dark:text-zinc-300">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item, onSelectPath)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-3 space-y-1.5 pl-5 list-decimal text-sm text-zinc-700 dark:text-zinc-300">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item, onSelectPath)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(\*\*\*+|---+|___+)$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${i}`} className="my-3 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300 max-w-[74ch]">
          {renderInline(paraLines.join(' '), onSelectPath)}
        </p>
      );
    }
  }

  return <div className="min-w-0">{blocks}</div>;
}
