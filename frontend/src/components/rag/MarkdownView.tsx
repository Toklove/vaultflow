import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { Citation } from '../../types/api';

interface MarkdownViewProps {
  content: string;
  citations?: Citation[];
  onCitationClick?: (citationIndex: number) => void;
  className?: string;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-white/10 bg-[#080C14]">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider text-slate-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-400 transition hover:bg-white/10 hover:text-slate-200"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-400">已复制</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(
  text: string,
  citations?: Citation[],
  onCitationClick?: (index: number) => void,
  keyPrefix = 'in',
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: inline code, bold, italic, markdown link, or citation marker [1]
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\[(\d+)\])/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[12.5px] text-cyan-300"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {renderInline(token.slice(2, -2), citations, onCitationClick, `${key}-b`)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-slate-200">
          {renderInline(token.slice(1, -1), citations, onCitationClick, `${key}-i`)}
        </em>,
      );
    } else if (match[2] && match[3]) {
      nodes.push(
        <a
          key={key}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-cyan-400 underline decoration-cyan-400/40 underline-offset-2 transition hover:text-cyan-300"
        >
          {match[2]}
        </a>,
      );
    } else if (match[4]) {
      const citeNum = Number(match[4]);
      const matchedCitation = citations?.find((c) => c.index === citeNum);
      if (onCitationClick && matchedCitation) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onCitationClick(citeNum)}
            title={`来源：${matchedCitation.filename} (Chunk #${matchedCitation.chunk_index})`}
            className="mx-0.5 inline-flex -translate-y-[1px] items-center rounded border border-cyan-400/35 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none text-cyan-300 transition hover:border-cyan-300 hover:bg-cyan-500/25 hover:text-white"
          >
            [{citeNum}]
          </button>,
        );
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

export const MarkdownView: React.FC<MarkdownViewProps> = ({
  content,
  citations,
  onCitationClick,
  className = '',
}) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  const isTableStart = (idx: number): boolean =>
    idx + 1 < lines.length &&
    lines[idx].trim().includes('|') &&
    /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[idx + 1].trim());

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Empty line
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push(<CodeBlock key={`code-${i}`} language={lang} code={codeLines.join('\n')} />);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-3 border-white/10" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const headingClasses: Record<number, string> = {
        1: 'mt-4 mb-2 text-lg font-bold text-white border-b border-white/10 pb-1.5',
        2: 'mt-3.5 mb-1.5 text-base font-semibold text-white',
        3: 'mt-3 mb-1 text-sm font-semibold text-indigo-200',
        4: 'mt-2.5 mb-1 text-sm font-medium text-slate-200',
      };
      blocks.push(
        <div key={`h-${i}`} className={headingClasses[level]}>
          {renderInline(headingText, citations, onCitationClick, `h-${i}`)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-2.5 border-l-2 border-indigo-400/60 bg-indigo-500/[0.06] py-1.5 pl-3 pr-2 text-sm text-slate-300"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className={idx > 0 ? 'mt-1' : ''}>
              {renderInline(ql, citations, onCitationClick, `bq-${i}-${idx}`)}
            </p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Markdown table
    if (isTableStart(i)) {
      const parseRow = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      i += 2; // skip header & separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-3 overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-white/[0.04] text-slate-300">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="border-b border-white/10 px-3 py-2 font-semibold">
                    {renderInline(h, citations, onCitationClick, `th-${i}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-slate-300">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-white/[0.02]">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2">
                      {renderInline(cell, citations, onCitationClick, `td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Unordered list
    if (/^[-*+•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2 space-y-1.5 pl-4 text-sm text-slate-200">
          {items.map((item, idx) => (
            <li key={idx} className="relative pl-1.5 leading-relaxed before:absolute before:-left-3 before:top-2 before:h-1.5 before:w-1.5 before:rounded-full before:bg-cyan-400/70">
              {renderInline(item, citations, onCitationClick, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: { num: string; text: string }[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const m = lines[i].trim().match(/^(\d+)[.)]\s+(.+)$/);
        if (m) {
          items.push({ num: m[1], text: m[2] });
        }
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-2 space-y-1.5 text-sm text-slate-200">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 leading-relaxed">
              <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-indigo-500/15 font-mono text-[11px] font-semibold text-indigo-300">
                {item.num}
              </span>
              <span className="flex-1">
                {renderInline(item.text, citations, onCitationClick, `ol-${i}-${idx}`)}
              </span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Normal paragraph (consume consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !isTableStart(i)
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p key={`p-${i}`} className="my-2 text-sm leading-relaxed text-slate-200">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, citations, onCitationClick, `p-${i}-${idx}`)}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return <div className={`vaultflow-markdown first:[&>*]:mt-0 last:[&>*]:mb-0 ${className}`}>{blocks}</div>;
};

export default MarkdownView;
