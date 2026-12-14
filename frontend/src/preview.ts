import { parseMarkdown, type BlockNode, type InlineNode } from "@astryxdesign/core/Markdown/parser";
import { withoutLinkBrackets } from "./links";

/** The most text a preview holds, far past what its row shows. */
const maxPreview = 2000;

/** One line of text, its whitespace collapsed, that takes no more once it is full. */
class Line {
  text = "";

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
      // Images and citations have no text in the line.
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
      // Code blocks, rules and images have no text in the line.
    }
    out.add(" ");
  }
}

/** A body up to this long is parsed without a trial. */
const noTrial = 2048;

/** The milliseconds that trials may take before a body counts as slow. */
const trialTime = 200;

/**
 * Whether the parser is too slow on a body for a row of the list. Its time
 * mostly follows the length, but it reads some lists and quotes again for every
 * few lines (36KB can take seconds, 1MB all memory). Only lines without a blank
 * one between them add up so, and which do is up to the parser. So this parses
 * ever longer starts of each such run, and gives up once that took too long,
 * well before the rest could take much longer. The trials are only timed: what
 * a cut leaves of an image never shows.
 */
function isSlowToParse(body: string): boolean {
  if (body.length <= noTrial) return false;
  const start = performance.now();
  for (const run of body.split(/\n[ \t\r]*\n/)) {
    for (let size = noTrial, end = 0; end < run.length; size = end * 1.25) {
      end = run.indexOf("\n", size) + 1 || run.length;
      parseMarkdown(run.slice(0, end));
      if (performance.now() - start > trialTime) return true;
    }
  }
  return false;
}

/** The text of a body by patterns alone, for one the parser cannot take: roughly what it renders. */
function roughText(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, " ")
    .replace(/\s*\|\s*/g, " ")
    .replace(/[#*_>]+/g, "");
}

function markdownText(body: string, out: Line) {
  try {
    if (!isSlowToParse(body)) return blockText(parseMarkdown(body), out);
  } catch {
    // The parser runs out of stack on an item of some 125,000 lines. One
    // message must not take the list down with it.
  }
  out.add(roughText(body));
}

/**
 * One line of a body for the list. Markdown shows the text it renders, without
 * its markers and escapes (`snake\_case` reads snake_case); a plain body shows as it is.
 *
 * The body is parsed whole, as the reading pane does, and only the text taken
 * from it is limited: a cut or a rewrite of the markdown itself can leave half
 * an image's data as text.
 */
export function previewText(body: string, markdown: boolean): string {
  const line = new Line();
  if (markdown) markdownText(body, line);
  else line.add(body);
  return line.toString();
}
