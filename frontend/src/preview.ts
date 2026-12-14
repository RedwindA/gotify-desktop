import { parseMarkdown, type BlockNode, type InlineNode } from "@astryxdesign/core/Markdown/parser";

/**
 * A long body is cut before it is parsed: the list shows one line of it.
 * Text past the cut may show a marker whose closing half was cut off.
 */
const maxParsed = 4000;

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
    blockText(parseMarkdown(body.slice(0, maxParsed)), out);
    text = out.join("");
  }
  return text.replace(/\s+/g, " ").trim();
}
