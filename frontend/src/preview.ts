import { parseMarkdown, type BlockNode, type InlineNode } from "@astryxdesign/core/Markdown/parser";

/**
 * The most of a markdown body that is parsed. Astryx parses a body in time
 * linear in its length (about 6-35ms a megabyte), so the list reads the whole
 * body, as the reading pane does, short of one far past any message's text.
 */
const maxParsed = 256 * 1024;

/**
 * A run with no space or markdown punctuation this long is no text to read:
 * an image's data, say. Above `maxParsed`, such runs go before the cut.
 */
const unreadableRun = /[A-Za-z0-9+/=%:;,.-]{1000,}/g;

/**
 * The blocks of a markdown body. A body above `maxParsed` loses its unreadable
 * runs, then is cut at a line break (a link's or image's destination never spans
 * one), else at a space.
 */
function bodyBlocks(body: string): BlockNode[] {
  if (body.length <= maxParsed) return parseMarkdown(body);
  const src = body.replace(unreadableRun, "");
  if (src.length <= maxParsed) return parseMarkdown(src);
  let cut = src.lastIndexOf("\n", maxParsed);
  if (cut <= 0) cut = src.lastIndexOf(" ", maxParsed);
  return parseMarkdown(src.slice(0, cut > 0 ? cut : maxParsed));
}

function inlineText(nodes: InlineNode[], out: string[]) {
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        // Escapes and character references come decoded.
        out.push(node.content);
        break;
      case "code":
        out.push(node.content);
        break;
      case "bold":
      case "italic":
      case "strikethrough":
      case "link":
        inlineText(node.children, out);
        break;
      case "break":
        out.push(" ");
        break;
      // Images and citations have no text in the line.
    }
  }
}

function blockText(blocks: BlockNode[], out: string[]) {
  for (const block of blocks) {
    switch (block.type) {
      case "heading":
      case "paragraph":
        inlineText(block.children, out);
        break;
      case "blockquote":
        blockText(block.children, out);
        break;
      case "list":
        for (const item of block.items) blockText(item.children, out);
        break;
      case "table":
        for (const cell of [...block.headers, ...block.rows.flat()]) {
          inlineText(cell.children, out);
          out.push(" ");
        }
        break;
      // Code blocks, rules and images have no text in the line.
    }
    out.push(" ");
  }
}

/**
 * One line of a body for the list. Markdown shows the text it renders, without
 * its markers and escapes (`snake\_case` reads snake_case); a plain body shows as it is.
 */
export function previewText(body: string, markdown: boolean): string {
  let text = body;
  if (markdown) {
    const out: string[] = [];
    blockText(bodyBlocks(body), out);
    text = out.join("");
  }
  return text.replace(/\s+/g, " ").trim();
}
