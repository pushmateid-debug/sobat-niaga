import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, X } from 'lucide-react';
import { DEFAULT_GLOSSARY, findGlossaryEntry } from './trengdiGlossary';

const HTML_ENTITY_MAP = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'"
};

function decodeHtmlEntities(text) {
  return String(text || '').replace(/&(nbsp|amp|lt|gt|quot|#39);/gi, (match) => HTML_ENTITY_MAP[match.toLowerCase()] || match);
}

export function normalizeLegacyHtml(input) {
  const raw = String(input || '');
  if (!/<[a-z][\s\S]*>/i.test(raw)) return raw;

  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<img[^>]*src=["']([^"']+)["'][^>]*alt=["']([^"']*)["'][^>]*\/?>/gi, '\n[img: $1 | $2]\n')
    .replace(/<img[^>]*alt=["']([^"']*)["'][^>]*src=["']([^"']+)["'][^>]*\/?>/gi, '\n[img: $2 | $1]\n')
    .replace(/<img[^>]*src=["']([^"']+)["'][^>]*\/?>/gi, '\n[img: $1]\n')
    .replace(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi, (_, inner) => `\n## ${inner.replace(/<[^>]+>/g, '').trim()}\n`)
    .replace(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi, (_, inner) => `\n*${inner.replace(/<[^>]+>/g, '').trim()}*\n`)
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `*${inner.replace(/<[^>]+>/g, '').trim()}*`)
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `_${inner.replace(/<[^>]+>/g, '').trim()}_`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n• ${inner.replace(/<[^>]+>/g, '').trim()}`)
    .replace(/<\/(p|div|section|article|ul|ol|blockquote)>/gi, '\n\n')
    .replace(/<(p|div|section|article|ul|ol|blockquote)[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

export function slugifyHeading(text) {
  return 'sec-' + String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64);
}

function parseHeadingLine(line) {
  const trimmed = String(line || '').trim();
  const mdMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
  if (mdMatch) {
    return { text: mdMatch[2].trim(), level: mdMatch[1].length };
  }
  // Numbered section headings: e.g. "1. KETENTUAN UMUM", "2.1 Pengembalian Dana"
  const numMatch = trimmed.match(/^(\d+(?:\.\d+)?)\.\s+([A-Za-zÀ-ÿ0-9].{1,110})$/);
  if (numMatch) {
    const title = numMatch[2].trim();
    const isMostlyUpperOrShort = title === title.toUpperCase() || title.split(/\s+/).length <= 8;
    if (isMostlyUpperOrShort) {
      return { text: `${numMatch[1]}. ${title}`, level: numMatch[1].includes('.') ? 3 : 2 };
    }
  }
  return null;
}

export function extractRichTextHeadings(rawContent) {
  const normalized = normalizeLegacyHtml(rawContent);
  const lines = normalized.split('\n');
  const seen = new Map();
  const headings = [];

  lines.forEach((line) => {
    const parsed = parseHeadingLine(line);
    if (!parsed) return;
    const base = slugifyHeading(parsed.text);
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    const id = count === 1 ? base : `${base}-${count}`;
    headings.push({ id, text: parsed.text, level: parsed.level });
  });

  return headings;
}

function GlossaryPopoverLink({ keyword, label, entry, isDarkMode, isUserBubble, onNavigate }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const closeTimerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  const scheduleClose = () => {
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 160);
  };

  const cancelClose = () => {
    window.clearTimeout(closeTimerRef.current);
  };

  const linkClass = isUserBubble
    ? 'font-semibold text-white underline decoration-dotted underline-offset-4 hover:text-sky-100'
    : 'font-semibold text-sky-600 dark:text-sky-400 underline decoration-dotted underline-offset-4 hover:text-sky-500';

  const resolved = entry || {
    term: keyword,
    category: 'Istilah Trengdi',
    definition: `Informasi terkait ${keyword} pada ekosistem layanan Trengdi.`
  };

  return (
    <span
      ref={containerRef}
      className="relative inline-block"
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`${linkClass} inline cursor-pointer text-left`}
        aria-expanded={open}
      >
        {label || keyword}
      </button>

      {open && (
        <span
          role="dialog"
          aria-label={`Info ${resolved.term}`}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          className={`absolute left-0 top-full z-[140] mt-2 block w-72 max-w-[82vw] rounded-2xl border p-4 text-left shadow-2xl transition-all ${
            isDarkMode
              ? 'border-slate-700 bg-slate-900 text-slate-100 shadow-black/60'
              : 'border-slate-200 bg-white text-slate-800 shadow-slate-900/15'
          }`}
        >
          <span className="mb-2 flex items-start justify-between gap-2">
            <span className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                <BookOpen size={11} /> {resolved.category || 'Istilah'}
              </span>
              <span className="mt-1 block text-sm font-extrabold leading-snug">{resolved.term}</span>
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup info istilah"
              className="rounded-full p-1 text-slate-400 hover:bg-slate-500/10 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X size={14} />
            </button>
          </span>
          <span className={`block text-xs leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
            {resolved.definition}
          </span>
          {(resolved.actionView || resolved.actionUrl) && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                if (resolved.actionUrl) {
                  window.open(resolved.actionUrl, '_blank', 'noopener,noreferrer');
                } else if (resolved.actionView && onNavigate) {
                  onNavigate(resolved.actionView);
                }
              }}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-sky-700"
            >
              {resolved.actionLabel || `Buka ${resolved.term}`} <ExternalLink size={12} />
            </button>
          )}
        </span>
      )}
    </span>
  );
}

function renderInlineTokens(text, { glossary, isDarkMode, isUserBubble, onNavigate, keyPrefix }) {
  // Tokenize [[WikiLink]], *bold*, _italic_, and bare URLs without breaking underscores in URLs.
  const tokenRegex = /(\[\[[^[\]]+\]\]|https?:\/\/[^\s<>()]+|\*[^*\n]+\*|(?<![A-Za-z0-9/])_[^_\n]+_(?![A-Za-z0-9]))/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('[[') && token.endsWith(']]')) {
      const inner = token.slice(2, -2).trim();
      const [keywordPart, labelPart] = inner.split('|').map((s) => s.trim());
      const entry = findGlossaryEntry(glossary, keywordPart);
      parts.push(
        <GlossaryPopoverLink
          key={`${keyPrefix}-wiki-${idx++}`}
          keyword={keywordPart}
          label={labelPart || keywordPart}
          entry={entry}
          isDarkMode={isDarkMode}
          isUserBubble={isUserBubble}
          onNavigate={onNavigate}
        />
      );
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      parts.push(
        <a
          key={`${keyPrefix}-url-${idx++}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className={isUserBubble ? 'underline text-white hover:text-sky-100 break-all' : 'underline text-sky-600 dark:text-sky-400 hover:text-sky-500 break-all'}
        >
          {token}
        </a>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-bold">
          {renderInlineTokens(token.slice(1, -1), { glossary, isDarkMode, isUserBubble, onNavigate, keyPrefix: `${keyPrefix}-bi-${idx}` })}
        </strong>
      );
    } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic">
          {renderInlineTokens(token.slice(1, -1), { glossary, isDarkMode, isUserBubble, onNavigate, keyPrefix: `${keyPrefix}-ii-${idx}` })}
        </em>
      );
    } else {
      parts.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function parseImageEmbed(line) {
  const match = String(line || '').trim().match(/^\[img:\s*([^|\]]+?)(?:\s*\|\s*([^\]]+))?\s*\]$/i);
  if (!match) return null;
  const url = match[1].trim();
  if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) return null;
  return { url, caption: (match[2] || '').trim() };
}

export default function TrengdiRichText({
  content,
  glossary = DEFAULT_GLOSSARY,
  variant = 'article',
  isDarkMode = false,
  isUserMessage = false,
  onNavigate,
  className = ''
}) {
  const normalized = normalizeLegacyHtml(content).replace(/\r\n/g, '\n');
  if (!normalized.trim()) return null;

  const lines = normalized.split('\n');
  const blocks = [];
  const headingSeen = new Map();
  let paragraphLines = [];
  let listItems = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    blocks.push({ type: 'paragraph', lines: paragraphLines });
    paragraphLines = [];
  };

  const flushList = () => {
    if (!listItems.length) return;
    blocks.push({ type: 'list', items: listItems });
    listItems = [];
  };

  lines.forEach((line) => {
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      return;
    }

    if (/^[-─—]{3,}$/.test(trimmed)) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'hr' });
      return;
    }

    const imgEmbed = parseImageEmbed(trimmed);
    if (imgEmbed) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'image', ...imgEmbed });
      return;
    }

    const bulletMatch = trimmed.match(/^(?:•|-|\*)\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      listItems.push(bulletMatch[1]);
      return;
    }

    if (variant === 'article') {
      const heading = parseHeadingLine(trimmed);
      if (heading) {
        flushParagraph();
        flushList();
        const base = slugifyHeading(heading.text);
        const count = (headingSeen.get(base) || 0) + 1;
        headingSeen.set(base, count);
        const id = count === 1 ? base : `${base}-${count}`;
        blocks.push({ type: 'heading', id, text: heading.text, level: heading.level });
        return;
      }
    }

    flushList();
    paragraphLines.push(line);
  });

  flushParagraph();
  flushList();

  const isChat = variant === 'chat';
  const inlineOptions = { glossary, isDarkMode, isUserBubble: isChat && isUserMessage, onNavigate };

  return (
    <div className={`${isChat ? 'space-y-1.5 text-[13px] leading-relaxed' : 'space-y-4 text-[15px] leading-7'} ${className}`}>
      {blocks.map((block, index) => {
        if (block.type === 'hr') {
          return (
            <hr
              key={`hr-${index}`}
              className={isChat
                ? `my-2 border-t ${isUserMessage ? 'border-white/30' : isDarkMode ? 'border-slate-700' : 'border-slate-200'}`
                : `my-6 clear-both border-t ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`}
            />
          );
        }

        if (block.type === 'image') {
          return (
            <figure
              key={`img-${index}`}
              className={isChat
                ? `my-2 overflow-hidden rounded-xl border p-1.5 ${isDarkMode ? 'border-slate-700 bg-slate-900/60' : 'border-slate-200 bg-slate-50'}`
                : `my-4 overflow-hidden rounded-2xl border p-2.5 shadow-sm md:float-right md:mb-4 md:ml-6 md:w-72 ${isDarkMode ? 'border-slate-700 bg-slate-900/70' : 'border-slate-200 bg-slate-50'}`}
            >
              <img
                src={block.url}
                alt={block.caption || 'Gambar informasi Trengdi'}
                loading="lazy"
                className="w-full rounded-xl object-cover"
              />
              {block.caption && (
                <figcaption className={`mt-2 px-1 text-center text-xs leading-snug ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  {block.caption}
                </figcaption>
              )}
            </figure>
          );
        }

        if (block.type === 'heading') {
          const HeadingTag = block.level === 3 ? 'h3' : 'h2';
          return (
            <HeadingTag
              key={`h-${block.id}-${index}`}
              id={block.id}
              className={`clear-both scroll-mt-24 border-b pb-1.5 font-extrabold tracking-tight ${
                block.level === 3 ? 'mt-5 text-base md:text-lg' : 'mt-7 first:mt-0 text-lg md:text-xl'
              } ${isDarkMode ? 'border-slate-700 text-white' : 'border-slate-200 text-slate-900'}`}
            >
              {block.text}
            </HeadingTag>
          );
        }

        if (block.type === 'list') {
          return (
            <ul key={`ul-${index}`} className={`space-y-1.5 ${isChat ? 'pl-1' : 'pl-2'}`}>
              {block.items.map((item, itemIdx) => (
                <li key={`li-${index}-${itemIdx}`} className="flex items-start gap-2.5">
                  <span aria-hidden="true" className={`mt-0.5 select-none font-bold ${isChat && isUserMessage ? 'text-white/90' : 'text-sky-500'}`}>•</span>
                  <span className="min-w-0 flex-1 whitespace-pre-line break-words">
                    {renderInlineTokens(item, { ...inlineOptions, keyPrefix: `li-${index}-${itemIdx}` })}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={`p-${index}`} className="whitespace-pre-line break-words">
            {block.lines.map((line, lineIdx) => (
              <React.Fragment key={`pl-${index}-${lineIdx}`}>
                {renderInlineTokens(line, { ...inlineOptions, keyPrefix: `p-${index}-${lineIdx}` })}
                {lineIdx < block.lines.length - 1 && '\n'}
              </React.Fragment>
            ))}
          </p>
        );
      })}
      {variant === 'article' && <div className="clear-both" />}
    </div>
  );
}
