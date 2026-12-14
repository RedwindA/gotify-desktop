import { parseMarkdown, type BlockNode, type InlineNode } from "@astryxdesign/core/Markdown/parser";

/**
 * The most of a markdown body that is parsed. Astryx parses a body in time
 * linear in its length (about 6-35ms a megabyte), so the list reads the whole
 * body, as the reading pane does, short of one far past any message's text.
 */
const maxParsed = 256 * 1024;

/** A destination at least this long is no address to read: an image's data, say. */
const longDestination = 1000;

/** What may follow a definition's destination on its line: a title. */
const definitionTail = /^(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?[ \t]*$/;

/**
 * Where the destination of a reference definition lies in a line that has the
 * shape of one, as Astryx reads it (`[id]: dest "title"`, no `^` label), else null.
 */
function definitionDestination(line: string): [number, number] | null {
  let i = 0;
  while (i < 3 && line[i] === " ") i++;
  if (line[i] !== "[" || line[i + 1] === "^") return null;
  // The label ends at its first unescaped "]", which ":" follows.
  let label = i + 1;
  while (label < line.length && line[label] !== "]") label += line[label] === "\\" ? 2 : 1;
  if (label === i + 1 || label - i > 1000 || line[label + 1] !== ":") return null;
  let from = label + 2;
  while (line[from] === " " || line[from] === "\t") from++;
  let to: number;
  if (line[from] === "<") {
    to = line.indexOf(">", from) + 1;
    if (to === 0) return null;
  } else {
    to = from;
    while (to < line.length && line[to] !== " " && line[to] !== "\t") to++;
  }
  return to > from && definitionTail.test(line.slice(to)) ? [from, to] : null;
}

const fenceLine = /^ {0,3}(`{3,}|~{3,})/;
const headingOrBreak = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;

/**
 * The lines with the destination of each long reference definition made `x`.
 * Like the parser, it takes a definition only where a block may start: first,
 * after a blank line, a definition, a heading, a rule or a closed fence (never
 * inside a paragraph, where `[request]: {…}` is text).
 */
function withoutLongDefinitions(lines: string[]): string[] {
  let atBoundary = true;
  let fence = "";
  return lines.map((line) => {
    if (fence) {
      const close = fenceLine.exec(line);
      if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length && line.trim() === close[0].trim()) {
        fence = "";
        atBoundary = true;
      }
      return line;
    }
    const open = fenceLine.exec(line);
    if (open) {
      fence = open[1]!;
      atBoundary = false;
      return line;
    }
    if (line.trim() === "") {
      atBoundary = true;
      return line;
    }
    const destination = atBoundary ? definitionDestination(line) : null;
    if (destination) {
      const [from, to] = destination;
      return to - from >= longDestination ? `${line.slice(0, from)}x${line.slice(to)}` : line;
    }
    atBoundary = headingOrBreak.test(line);
    return line;
  });
}

/** Whether a blank line starts just past the line break at `i`. */
function blankLineAfter(src: string, i: number): boolean {
  let j = i + 1;
  while (src[j] === " " || src[j] === "\t" || src[j] === "\r") j++;
  return j >= src.length || src[j] === "\n";
}

/**
 * The body with each long link or image destination made `x`, so that what is
 * left is the text (and short of `maxParsed`, or cut where no destination spans
 * the cut). An inline destination runs from its `](` to the `)` that closes it,
 * over spaces and line breaks (a data image may be wrapped), but not over a blank
 * line. One pass: each `(` is matched to its `)` with a stack.
 */
function withoutLongDestinations(body: string): string {
  const src = withoutLongDefinitions(body.replace(/\r\n?/g, "\n").split("\n")).join("\n");
  const cuts: [number, number][] = [];
  const open: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    // An escape escapes no line break: a line may end in a backslash (a hard break, a path).
    if (c === "\\" && src[i + 1] !== "\n") i++;
    else if (c === "(") open.push(i);
    else if (c === ")") {
      const from = open.pop();
      if (from !== undefined && src[from - 1] === "]" && i - from - 1 >= longDestination) cuts.push([from + 1, i]);
    } else if (c === "\n" && open.length > 0 && blankLineAfter(src, i)) open.length = 0;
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
