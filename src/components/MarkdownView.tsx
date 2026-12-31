import React from 'react';
import { CopyButton } from '@monority/ui/copy-button';

interface MarkdownViewProps {
  content: string;
  compact?: boolean;
  onSelectPath?: (path: string) => void;
}

function sanitizeMarkdownHref(rawUrl: string): { href: string; external: boolean } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//')) return null;
  if (trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('#')) {
    return { href: trimmed, external: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return {
        href: parsed.href,
        external: parsed.protocol === 'http:' || parsed.protocol === 'https:',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeRelativeRepoPath(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed.startsWith('./') && !trimmed.startsWith('../')) return null;
  const clean = trimmed
    .split('#')[0]
    .replace(/^(\.\.\/)+/, '')
    .replace(/^\.\//, '');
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
          className="break-words rounded border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--mr-text-primary)]"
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
            className="my-0.5 mr-1.5 inline-block max-h-6 align-middle"
          />
        );
      } else if (imgMatch) {
        nodes.push(
          <span
            key={`img-alt-${keyIdx++}`}
            className="inline-block font-mono text-xs text-[var(--mr-text-tertiary)]"
          >
            [{imgMatch[1] || 'image'}]
          </span>
        );
      }
    } else if (token.startsWith('**[') && token.endsWith(')**')) {
      const inner = token.slice(2, -2);
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(inner);
      const safeLink = linkMatch ? sanitizeMarkdownHref(linkMatch[2]) : null;
      if (linkMatch && safeLink) {
        const relPath = normalizeRelativeRepoPath(safeLink.href);
        if (relPath && onSelectPath) {
          nodes.push(
            <button
              key={`slink-${keyIdx++}`}
              type="button"
              onClick={() => onSelectPath(relPath)}
              className="cursor-pointer font-semibold text-[var(--mr-accent-solid)] underline-offset-2 hover:underline"
            >
              {linkMatch[1]}
            </button>
          );
        } else {
          nodes.push(
            <a
              key={`slink-${keyIdx++}`}
              href={safeLink.href}
              target={safeLink.external ? '_blank' : undefined}
              rel={safeLink.external ? 'noopener noreferrer' : undefined}
              className="font-semibold text-[var(--mr-accent-solid)] underline-offset-2 hover:underline"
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
        <strong
          key={`strong-${keyIdx++}`}
          className="font-semibold text-[var(--mr-text-primary)]"
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      nodes.push(
        <em key={`em-${keyIdx++}`} className="italic text-[var(--mr-text-secondary)]">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const safeLink = linkMatch ? sanitizeMarkdownHref(linkMatch[2]) : null;
      if (linkMatch && safeLink) {
        const label = linkMatch[1];
        const isCodeLabel = label.startsWith('`') && label.endsWith('`');
        const labelNode = isCodeLabel ? (
          <code className="rounded bg-[var(--mr-bg-sunken)] px-1.5 py-0.5 font-mono text-[0.85em]">
            {label.slice(1, -1)}
          </code>
        ) : (
          label
        );
        const relPath = normalizeRelativeRepoPath(safeLink.href);
        if (relPath && onSelectPath) {
          nodes.push(
            <button
              key={`link-${keyIdx++}`}
              type="button"
              onClick={() => onSelectPath(relPath)}
              className="cursor-pointer text-[var(--mr-accent-solid)] underline-offset-2 hover:underline"
            >
              {labelNode}
            </button>
          );
        } else {
          nodes.push(
            <a
              key={`link-${keyIdx++}`}
              href={safeLink.href}
              target={safeLink.external ? '_blank' : undefined}
              rel={safeLink.external ? 'noopener noreferrer' : undefined}
              className="text-[var(--mr-accent-solid)] underline-offset-2 hover:underline"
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
  return (
    <div className="my-4 overflow-hidden rounded-lg border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]">
      <div className="flex items-center justify-between border-b border-[var(--mr-border-subtle)] px-3.5 py-1.5 text-xs text-[var(--mr-text-tertiary)]">
        <span className="font-mono">{lang || 'code'}</span>
        <CopyButton value={code} label="Copier" copiedLabel="Copié" size="sm" variant="ghost" />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[var(--mr-text-primary)]">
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
          className="my-4 overflow-x-auto rounded-lg border border-[var(--mr-border-subtle)]"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] text-xs font-semibold text-[var(--mr-text-secondary)]">
                {headerCells.map((cell, idx) => (
                  <th key={idx} className="whitespace-nowrap px-3.5 py-2.5">
                    {renderInline(cell, onSelectPath)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mr-border-subtle)]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--mr-bg-sunken)]">
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3.5 py-2.5 align-top text-[var(--mr-text-secondary)]"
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
      blocks.push(<hr key={`hr-${i}`} className="my-5 border-[var(--mr-border-subtle)]" />);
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
            className={`font-display font-bold tracking-tight text-[var(--mr-text-primary)] ${
              compact
                ? 'mt-4 mb-2 text-lg'
                : 'mt-1 mb-4 border-b border-[var(--mr-border-subtle)] pb-3 text-2xl'
            }`}
          >
            {renderInline(text, onSelectPath)}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={`h2-${i}`}
            className={`font-display font-semibold tracking-tight text-[var(--mr-text-primary)] ${
              compact
                ? 'mt-3 mb-1.5 text-base'
                : 'mt-6 mb-2.5 border-b border-[var(--mr-border-subtle)] pb-1.5 text-lg'
            }`}
          >
            {renderInline(text, onSelectPath)}
          </h2>
        );
      } else {
        blocks.push(
          <h3
            key={`h3-${i}`}
            className="mt-4 mb-1.5 font-display text-sm font-semibold text-[var(--mr-text-primary)]"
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
          className="my-4 rounded-lg border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] px-4 py-3 text-sm text-[var(--mr-text-secondary)]"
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
        <ul
          key={`ul-${i}`}
          className="my-3 list-disc space-y-1.5 pl-5 text-sm text-[var(--mr-text-secondary)]"
        >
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
        <ol
          key={`ol-${i}`}
          className="my-3 list-decimal space-y-1.5 pl-5 text-sm text-[var(--mr-text-secondary)]"
        >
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
        <p
          key={`p-${i}`}
          className="my-3 max-w-[74ch] text-sm leading-relaxed text-[var(--mr-text-secondary)]"
        >
          {renderInline(paraLines.join(' '), onSelectPath)}
        </p>
      );
    }
  }

  return <div className="min-w-0 break-words">{blocks}</div>;
}
