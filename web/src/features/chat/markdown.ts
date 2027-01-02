// The safe markdown subset of chat replies, parsed into data so the view
// renders elements and never injects markup.

export type Inline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'strong' | 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'paragraph' | 'quote'; inline: Inline[] }
  | { type: 'heading'; level: number; inline: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; language: string; code: string };

const CODE_FENCE = /^```(\w*)\s*$/;
const HEADING = /^(#{1,3})\s+(.*)$/;
const UNORDERED = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const BLOCKQUOTE = /^\s*>\s?(.*)$/;
const INLINE = /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|(?<=^|[\s(])\*([^*\n]+)\*(?=$|[\s.,;:!?)])/g;
const SAFE_LINK = /^(https?|mailto):/i;

export function parseInline(source: string): Inline[] {
  const nodes: Inline[] = [];
  let plain = 0;
  for (const match of source.matchAll(INLINE)) {
    const [whole, code, label, href, strong, em] = match;
    // A link with any other scheme stays literal text.
    if (href !== undefined && !SAFE_LINK.test(href)) continue;
    if (match.index > plain) nodes.push({ type: 'text', text: source.slice(plain, match.index) });
    if (code !== undefined) nodes.push({ type: 'code', text: code });
    else if (href !== undefined) nodes.push({ type: 'link', href, children: parseInline(label) });
    else if (strong !== undefined) nodes.push({ type: 'strong', children: parseInline(strong) });
    else nodes.push({ type: 'em', children: parseInline(em) });
    plain = match.index + whole.length;
  }
  if (plain < source.length) nodes.push({ type: 'text', text: source.slice(plain) });
  return nodes;
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.split(/\r\n|\r|\n/);
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let quote: string[] = [];

  const flushParagraph = (): void => {
    if (paragraph.length) blocks.push({ type: 'paragraph', inline: parseInline(paragraph.join(' ')) });
    paragraph = [];
  };
  const flushList = (): void => {
    if (list) blocks.push({ type: 'list', ordered: list.ordered, items: list.items.map(parseInline) });
    list = null;
  };
  const flushQuote = (): void => {
    if (quote.length) blocks.push({ type: 'quote', inline: parseInline(quote.join(' ')) });
    quote = [];
  };
  const flushAll = (): void => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = CODE_FENCE.exec(line);
    if (fence) {
      flushAll();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !CODE_FENCE.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      blocks.push({ type: 'code', language: fence[1] ?? '', code: code.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flushAll();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flushAll();
      blocks.push({ type: 'heading', level: heading[1].length, inline: parseInline(heading[2]) });
      continue;
    }
    const unordered = UNORDERED.exec(line);
    const item = unordered ?? ORDERED.exec(line);
    if (item) {
      flushParagraph();
      flushQuote();
      const ordered = !unordered;
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push(item[1]);
      continue;
    }
    const quoteLine = BLOCKQUOTE.exec(line);
    if (quoteLine) {
      flushParagraph();
      flushList();
      quote.push(quoteLine[1]);
      continue;
    }
    flushList();
    flushQuote();
    paragraph.push(line.trim());
  }
  flushAll();
  return blocks;
}

export function markdownPreview(text: string, maxChars = 120): string {
  const flat = text
    .replace(/```[\w]*\n?/g, ' ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!?\[([^\]\n]+)\]\([^)\s]*\)/g, '$1')
    .replace(/[*_>#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= maxChars) return flat;
  return `${flat.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

export function countCodeBlocks(text: string): number {
  return Math.floor((text.match(/```/g)?.length ?? 0) / 2);
}
