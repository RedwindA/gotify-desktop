import { parseMarkdown, type BlockNode, type InlineNode } from "@astryxdesign/core/Markdown/parser";
import { withoutLinkBrackets } from "./links";

/** The most text a preview holds, far past what its row shows. */
const maxPreview = 2000;

/** One line of text, its whitespace collapsed, that takes no more once it is full. */
class Line {
  text = "";
  /** The images passed, which have no text but take the parser time. */
  images = 0;

  get full() {
    return this.text.length >= maxPreview;
  }

  add(text: string) {
    if (this.full) return;
    const piece = text.replace(/\s+/g, " ");
    // Spaces between blocks without text do not add up.
    this.text += this.text === "" || this.text.endsWith(" ") ? piece.trimStart() : piece;
  }

  toString() {
    let text = this.text;
    if (text.length > maxPreview) {
      // Not between the halves of a surrogate pair (an emoji).
      const last = text.charCodeAt(maxPreview - 1);
      text = text.slice(0, last >= 0xd800 && last <= 0xdbff ? maxPreview - 1 : maxPreview);
    }
    return text.trim();
  }
}

function inlineText(nodes: InlineNode[], out: Line, inLink = false) {
  for (const node of nodes) {
    if (out.full) return;
    switch (node.type) {
      case "text":
        // Escapes and character references come decoded.
        out.add(inLink ? node.content : withoutLinkBrackets(node.content));
        break;
      case "code":
        out.add(node.content);
        break;
      case "bold":
      case "italic":
      case "strikethrough":
        inlineText(node.children, out, inLink);
        break;
      case "link":
        inlineText(node.children, out, true);
        break;
      case "break":
        out.add(" ");
        break;
      case "image":
        out.images++;
        break;
      // Citations have no text in the line.
    }
  }
}

function blockText(blocks: BlockNode[], out: Line) {
  for (const block of blocks) {
    if (out.full) return;
    switch (block.type) {
      case "heading":
      case "paragraph":
        inlineText(block.children, out);
        break;
      case "blockquote":
        blockText(block.children, out);
        break;
      case "list":
        for (const item of block.items) {
          if (out.full) return;
          blockText(item.children, out);
        }
        break;
      case "table":
        for (const row of [block.headers, ...block.rows]) {
          if (out.full) return;
          for (const cell of row) {
            inlineText(cell.children, out);
            out.add(" ");
          }
        }
        break;
      case "image":
        out.images++;
        break;
      // Code blocks and rules have no text in the line.
    }
    out.add(" ");
  }
}

/** The lines of a body that are parsed first, and the most that are. */
const firstLines = 32;
const mostLines = 32 * 1024;

/** The characters that fill a row, however wide: with these, no more lines are parsed. */
const enoughText = 400;

/** Where a body's first `count` lines end: at a blank line if one follows soon, as no link or emphasis spans it. */
function startOf(body: string, count: number): number {
  let end = 0;
  let counted = 0;
  for (let line = 0; line < count * 2; line++) {
    const next = body.indexOf("\n", end);
    if (next < 0) return line < count ? body.length : counted;
    if (line >= count && body.slice(end, next).trim() === "") return end;
    end = next + 1;
    if (line < count) counted = end;
  }
  return counted;
}

const labelPattern = /\[((?:\\.|[^\\[\]])+)]/g;
const labelKey = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

// The lines that tell where a definition may be, as the parser reads them.
const definition = /^ {0,3}\[([^\]^](?:\\.|[^\]\\])*)]:[ \t]*(?:<[^<>]*>|\S+)([ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t\r]*$/;
const definitionTitle = /^ {0,3}(?:"[^"]*"|'[^']*'|\([^()]*\))[ \t\r]*$/;
const heading = /^ {0,3}#{1,6}(?:[ \t\r]|$)/;
const rule = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t\r]*$/;
const listItem = /^( {0,9})(?:[-*+]|\d+[.)])( +)/;
const fenceStart = /^ {0,3}(`{3,}|~{3,})/;
const fenceEnd = /^ {0,3}(`{3,}|~{3,})[ \t\r]*$/;

interface Definition {
  label: string;
  line: string;
  at: number;
}

/**
 * A body's reference definitions, the first for each label, which is the one
 * that counts. One starts a block (it follows a blank line, a heading, a rule, a
 * code block or another one), and none is in a code block.
 */
function definitionsOf(body: string): Definition[] {
  const found = new Map<string, Definition>();
  let atStart = true;
  let untitled = false; // the line before is a definition, whose title may follow
  let fence = "";
  let item: { indent: number; content: number; blank: boolean } | null = null;
  for (let at = 0, next: number; at < body.length; at = next + 1) {
    next = body.indexOf("\n", at);
    if (next < 0) next = body.length;
    const line = body.slice(at, next);
    const hadTitle = untitled && definitionTitle.test(line);
    untitled = false;
    if (fence) {
      const end = fenceEnd.exec(line)?.[1];
      atStart = end !== undefined && end[0] === fence[0] && end.length >= fence.length;
      if (atStart) fence = "";
      continue;
    }
    if (line.trim() === "") {
      atStart = true;
      if (item) item.blank = true;
      continue;
    }
    const isRule = rule.test(line);
    const indent = line.search(/[^ ]/);
    // A list item's own code block is no bound here.
    if (!item || (item.blank ? indent < item.content : indent <= item.indent)) {
      const opened = isRule ? null : listItem.exec(line);
      const opening = fenceStart.exec(line);
      if (opened) item = { indent: opened[1]!.length, content: opened[0].length, blank: false };
      else if (opening) {
        item = null;
        fence = opening[1]!;
        continue;
      } else if (item?.blank || isRule || heading.test(line)) item = null;
    }
    if (hadTitle) continue;
    const match: RegExpExecArray | null = atStart ? definition.exec(line) : null;
    if (match) {
      const label = labelKey(match[1]!);
      if (label && !found.has(label)) found.set(label, { label, line, at });
      untitled = match[2] === undefined;
    } else atStart = isRule || heading.test(line);
  }
  return [...found.values()];
}

/** A heading between the definitions put before a body's start, whose own text must not show, and that start. */
const startMark = "\uE000";

/** In the text, an image (or a link) whose data goes on past the lines parsed, after its alternative text. */
const openData = /]\(\s*<?(?:data:|$)/i;

/**
 * The text of a markdown body's start, as the reading pane renders it. The parser
 * reads some lists and quotes again for every few lines (36KB can take seconds),
 * so it gets only as many lines as it takes to fill a row. That is few, unless a
 * code block or an image's data comes before the text.
 */
function markdownText(body: string): Line {
  let best = new Line();
  let definitions: Definition[] | undefined;
  for (let count = firstLines; ; count *= 2) {
    const end = startOf(body, count);
    const cut = end < body.length;
    let source = body.slice(0, end);
    const labels = new Set(cut ? Array.from(source.matchAll(labelPattern), (m) => labelKey(m[1]!)) : []);
    if (labels.size > 0) {
      // The definitions past the cut that the start uses go before it: after it, an open fence would take them.
      definitions ??= definitionsOf(body);
      const later = definitions.filter(({ label, at }) => at >= end && labels.has(label));
      if (later.length > 0) source = [...later.map(({ line }) => line), `# ${startMark}`, source].join("\n\n");
    }
    let blocks: BlockNode[];
    try {
      blocks = parseMarkdown(source);
    } catch {
      // The parser runs out of stack on an item of some 125,000 lines. One
      // message must not take the list down with it.
      return best;
    }
    const mark = blocks.findIndex((block) => block.type === "heading" && block.children.some((node) => node.type === "text" && node.content === startMark));
    const line = new Line();
    blockText(blocks.slice(mark + 1), line);
    if (!cut) return line;
    const open = line.text.search(openData);
    if (open >= 0) line.text = line.text.slice(0, Math.max(0, line.text.lastIndexOf(line.text.includes("![") ? "![" : "[", open)));
    best = line;
    if (line.text.length >= enoughText || line.images >= enoughText || count >= mostLines) return line;
  }
}

/**
 * One line of a body for the list. Markdown shows the text it renders, without
 * its markers and escapes (`snake\_case` reads snake_case); a plain body shows as it is.
 */
export function previewText(body: string, markdown: boolean): string {
  if (markdown) return markdownText(body).toString();
  const line = new Line();
  line.add(body);
  return line.toString();
}
