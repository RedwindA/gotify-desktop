import { parseMarkdown, type BlockNode, type InlineNode } from "@astryxdesign/core/Markdown/parser";

/**
 * The most of a markdown body that is parsed. Astryx parses a body in time
 * linear in its length (about 6-35ms a megabyte), so the list reads the whole
 * body, as the reading pane does, short of one far past any message's text.
 */
const maxParsed = 256 * 1024;

/** A destination at least this long is no address to read: an image's data, say. */
const longDestination = 1000;

/** A reference definition's destination (and title) at least `longDestination` long. */
const longReference = new RegExp(`^( {0,3}\\[[^\\]\\n]+\\]:[ \\t]*)[^\\n]{${longDestination},}`, "gm");

/**
 * The body with each long link or image destination made `x`, so that what is
 * left is the text (and short of `maxParsed`, or cut where no destination spans
 * the cut). An inline destination runs from its `](` to the `)` that closes it,
 * over spaces and line breaks (a data image may be wrapped), but not over a blank
 * line. One pass: each `(` is matched to its `)` with a stack.
 */
function withoutLongDestinations(body: string): string {
  const src = body.replace(longReference, "$1x");
  const cuts: [number, number][] = [];
  const open: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") i++;
    else if (c === "(") open.push(i);
    else if (c === ")") {
      const from = open.pop();
      if (from !== undefined && src[from - 1] === "]" && i - from - 1 >= longDestination) cuts.push([from + 1, i]);
    } else if (c === "\n" && open.length > 0 && /^\n[ \t]*\n/.test(src.slice(i, i + 64))) open.length = 0;
  }
  if (cuts.length === 0) return src;
  // An inner destination closes before the one around it: keep the outer ones.
  cuts.sort((a, b) => a[0] - b[0]);
  const parts: string[] = [];
  let last = 0;
  for (const [from, to] of cuts) {
    if (from < last) continue;
    parts.push(src.slice(last, from), "x");
    last = to;
  }
  parts.push(src.slice(last));
  return parts.join("");
}

/**
 * The blocks of a markdown body. A body above `maxParsed` loses its long
 * destinations, then, still long, is cut at a line break, else at a space.
 */
function bodyBlocks(body: string): BlockNode[] {
  if (body.length <= maxParsed) return parseMarkdown(body);
  const src = withoutLongDestinations(body);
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
