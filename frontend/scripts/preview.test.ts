import { describe, expect, test } from "bun:test";
import { previewText } from "../src/preview";

describe("previewText", () => {
  test("drops markdown escapes, keeping the escaped character (#16)", () => {
    expect(previewText("backup\\_daily\\_01 done", true)).toBe("backup_daily_01 done");
    expect(previewText("a \\*literal\\* star and \\# hash", true)).toBe("a *literal* star and # hash");
  });

  test("keeps underscores inside words and literal symbols", () => {
    expect(previewText("snake_case_name in C# for issue #42, a > b", true)).toBe("snake_case_name in C# for issue #42, a > b");
  });

  test("removes emphasis, headings, quotes and list markers", () => {
    expect(previewText("# Title\n\n**bold** and _em_ and __strong__\n\n> quoted\n\n- one\n- two", true)).toBe(
      "Title bold and em and strong quoted one two",
    );
  });

  test("keeps code text as written, and drops code blocks and images", () => {
    expect(previewText("run `a_b\\_c` now\n\n```\nskip me\n```\n\n![alt](https://example.com/x.png) end", true)).toBe("run a_b\\_c now end");
  });

  test("shows link text and table cells", () => {
    expect(previewText("see [the docs](https://example.com)\n\n| a | b |\n| --- | --- |\n| 1 | 2 |", true)).toBe("see the docs a b 1 2");
  });

  test("decodes character references once", () => {
    expect(previewText("Tom &amp; Jerry &lt;3, written &amp;lt;", true)).toBe("Tom & Jerry <3, written &lt;");
  });

  // A payload longer than the part parsed, as a photo or a chart sends.
  const image = `data:image/png;base64,iVBORw0KGgo${"AAAA".repeat(2000)}=`;

  test("keeps the data of an image out of the line, with the caption after it", () => {
    expect(previewText(`![plot](${image})\n\nBackup complete`, true)).toBe("Backup complete");
  });

  test("keeps the data of an image out of the line, with the caption before it", () => {
    expect(previewText(`Backup complete\n\n![plot](${image})`, true)).toBe("Backup complete");
    expect(previewText(`Backup ![plot](${image}) complete`, true)).toBe("Backup complete");
  });

  test("keeps the data of angle-bracket and reference images out of the line", () => {
    expect(previewText(`![plot](<${image}>)\n\nBackup complete`, true)).toBe("Backup complete");
    expect(previewText(`![plot][p]\n\nBackup complete\n\n[p]: ${image}`, true)).toBe("Backup complete");
  });

  test("keeps the data of images in any scheme case, with parentheses or spaces, out of the line", () => {
    expect(previewText(`![plot](Data:image/png;base64,${"AAAA".repeat(2000)})\n\nBackup complete`, true)).toBe("Backup complete");
    expect(previewText(`![plot](DATA:image/png;base64,${"AAAA".repeat(2000)})\n\nBackup complete`, true)).toBe("Backup complete");
    const fill = `%3Crect%20fill='rgb(0,0,0)'%20width='1'/%3E`.repeat(200);
    expect(previewText(`![x](data:image/svg+xml,%3Csvg%3E${fill}%3C/svg%3E)\n\nBackup complete`, true)).toBe("Backup complete");
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'>${"<rect x='1' y='2' width='3' height='4'/>".repeat(200)}</svg>`;
    expect(previewText(`![chart](data:image/svg+xml;utf8,${svg})\n\nCPU normal`, true)).toBe("CPU normal");
    expect(previewText(`CPU normal ![chart](data:image/svg+xml;utf8,${svg})`, true)).toBe("CPU normal");
  });

  test("keeps long link and image addresses out of the line", () => {
    const long = `https://ci.example.com/log?sig=${"x".repeat(4100)}`;
    expect(previewText(`[the build log](${long}) failed\n\nBackup complete`, true)).toBe("the build log failed Backup complete");
    expect(previewText(`Report: ![cpu chart](${long}) attached`, true)).toBe("Report: attached");
    expect(previewText(`see [the log](<${long}> "the (full) log") now`, true)).toBe("see the log now");
  });

  test("reads a long body whole, as the reading pane does", () => {
    const first = "word ".repeat(700).trim();
    expect(previewText(`${first} [the ${"long ".repeat(400)}log](https://example.com/x) tail`, true)).toBe(`${first} the ${"long ".repeat(400)}log tail`);
    expect(previewText(`Thresholds: [cpu](<80%) ok, [mem](>90%) alert`, true)).toBe("Thresholds: [cpu](<80%) ok, mem alert");
  });

  test("keeps the text of a body past the parsed size, without its image data", () => {
    const huge = `data:image/png;base64,${"AAAA".repeat(100000)}`;
    expect(previewText(`![plot](${huge})\n\nBackup complete`, true)).toBe("Backup complete");
    expect(previewText(`Backup complete\n\n![plot](${huge})`, true)).toBe("Backup complete");
    const log = `Backup complete\n\n${"log line [ok] (x)\n".repeat(20000)}`;
    expect(previewText(log, true).startsWith("Backup complete log line [ok] (x) log line")).toBe(true);
    const words = previewText(`${"word ".repeat(60000)}[the log](https://example.com/x) tail`, true);
    expect(words.startsWith("word word")).toBe(true);
    expect(words).not.toMatch(/[[\]()]/);
  });

  test("keeps any kind of image data out of a body past the parsed size", () => {
    const size = 300 * 1024;
    const svg = `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'>${"<rect x='1' y='2' fill='rgb(0,0,0)'/>".repeat(size / 36)}</svg>`;
    const encoded = `data:image/svg+xml,%3Csvg%3E${"%3Crect%20fill='rgb(0,0,0)'/%3E".repeat(size / 31)}%3C/svg%3E`;
    const base64url = `data:image/png;base64,${"AB_c-d".repeat(size / 6)}`;
    const wrapped = `data:image/png;base64,${"QUFB".repeat(19).concat("\n").repeat(size / 77)}`;
    for (const data of [svg, encoded, base64url, wrapped]) {
      const kind = data.slice(0, 30);
      expect(previewText(`![chart](${data})\n\nCPU normal`, true), kind).toBe("CPU normal");
      expect(previewText(`CPU normal\n\n![chart](${data})`, true), kind).toBe("CPU normal");
      expect(previewText(`![chart](<${data}>)\n\nCPU normal`, true), kind).toBe("CPU normal");
    }
    const png = `data:image/png;base64,${"AAAA".repeat(size / 4)}`;
    expect(previewText(`![plot][p]\n\nBackup complete\n\n[p]: ${png}`, true)).toBe("Backup complete");
    expect(previewText(`![plot][p]\n\nBackup complete\n\n[p]: ${png} "the plot"`, true)).toBe("Backup complete");
  });

  test("keeps readable long text in a body past the parsed size", () => {
    const url = `https://example.com/${"a".repeat(1200)}`;
    const preview = previewText(`See ${url} now\n\n${"log line\n".repeat(40000)}`, true);
    expect(preview.startsWith(`See ${url} now log line`)).toBe(true);
  });

  test("keeps long log lines and paragraphs past the parsed size as the reading pane does", () => {
    const tail = "log line\n".repeat(40000);
    const error = `[ERROR]: ${"word ".repeat(300).trim()}`;
    expect(previewText(`${error}\n${tail}`, true).startsWith(error)).toBe(true);
    const footnote = `[^1]: ${"word ".repeat(300).trim()}`;
    expect(previewText(`${footnote}\n${tail}`, true).startsWith(footnote)).toBe(true);
    // Windows line endings: a broken link does not reach past the blank line.
    const backup = "Backup complete for host web1. ".repeat(40).trim();
    const crlf = `Uploaded [report](https://x.example/r\r\n\r\n${backup}\r\n\r\n1) next step\r\n${"log line\r\n".repeat(30000)}`;
    expect(previewText(crlf, true)).toContain(backup);
    const spaces = `Uploaded [report](https://x.example/r\n${" ".repeat(100)}\n${backup}\n\n1) next step\n${tail}`;
    expect(previewText(spaces, true)).toContain(backup);
    const slash = `Uploaded [report](https://x.example/r\nSaved to D:\\backups\\\n\n${backup}\n1) next step\n${tail}`;
    expect(previewText(slash, true)).toContain(backup);
    const json = `{"event":"push","files":[${Array.from({ length: 80 }, (_, i) => `"src/file${i}.ts"`).join(",")}]}`;
    expect(previewText(`Webhook failed\n[request]: ${json}\n[status]: 500\n${tail}`, true)).toContain(`[request]: ${json} [status]: 500`);
    const png = `data:image/png;base64,${"AAAA".repeat(2000)}`;
    expect(previewText(`# Report\n[p]: ${png}\n\n![plot][p] Backup complete\n${tail}`, true).startsWith("Report Backup complete")).toBe(true);
    const token = `eyJ${"a".repeat(1500)}`;
    expect(previewText(`[2026-12-14 03:00] [api]: ${token}\n${tail}`, true)).toContain(token);
    const wrapped = `data:image/png;base64,${"QUFB".repeat(19).concat("\r\n").repeat(5000)}`;
    expect(previewText(`![plot](${wrapped})\r\n\r\nCPU normal`, true)).toBe("CPU normal");
  });

  test("stays fast on large bodies of long runs and unclosed parentheses", () => {
    const runs =
      `${"a".repeat(999)}\n`.repeat(1000) +
      "](x ( ".repeat(100000) +
      `${"/".repeat(500)} `.repeat(2000) +
      `[x]:${" ".repeat(994)}\n`.repeat(1000) +
      `[x]:${"\t".repeat(994)}x\n`.repeat(1000);
    expect(runs.length).toBeGreaterThan(256 * 1024);
    const start = performance.now();
    previewText(runs, true);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test("reads log-style lines as text, not as reference definitions", () => {
    expect(previewText("[INFO]: backup done", true)).toBe("[INFO]: backup done");
    expect(previewText("[ERROR]: disk full on /dev/sda1", true)).toBe("[ERROR]: disk full on /dev/sda1");
    expect(previewText("Backup report\n[INFO]: started\n[WARN]: disk low", true)).toBe("Backup report [INFO]: started [WARN]: disk low");
    expect(previewText("Host: web1\n[2026-12-14 03:00]: job ok", true)).toBe("Host: web1 [2026-12-14 03:00]: job ok");
    // A whole definition, as the parser reads one, renders nothing.
    expect(previewText(`Backup complete\n\n[p]: https://example.com/${"x".repeat(5000)} "the plot"`, true)).toBe("Backup complete");
  });

  test("keeps the text of a long block after one without text", () => {
    const long = `Backup complete: ${"word ".repeat(1000).trim()}`;
    const start = long.slice(0, 200);
    expect(previewText(`![plot](${image})\n\n${long}`, true).startsWith(start)).toBe(true);
    expect(previewText(`\`\`\`\ncmd\n\`\`\`\n\n${long}`, true).startsWith(start)).toBe(true);
    expect(previewText(`---\n\n${long}`, true).startsWith(start)).toBe(true);
    expect(previewText(`# Title\n\n${long}`, true).startsWith(`Title ${start}`)).toBe(true);
  });

  test("keeps a long line whose brackets open no link", () => {
    const json = `[${Array.from({ length: 400 }, (_, i) => `{"id":${i},"ok":true}`).join(",")}]`;
    const preview = previewText(json, true);
    expect(preview.startsWith('[{"id":0,"ok":true},{"id":1,')).toBe(true);
  });

  test("leaves code text alone and still drops destinations after it", () => {
    expect(previewText("run `x](data:abc)` and `a]: data:xyz` now", true)).toBe("run x](data:abc) and a]: data:xyz now");
    expect(previewText("`one` [two](https://example.com/2) `three`", true)).toBe("one two three");
    expect(previewText("an unclosed ` tick and [link](https://example.com)", true)).toBe("an unclosed ` tick and link");
  });

  test("stays fast on large bodies with unclosed markers", () => {
    const body = "[a](b ( ".repeat(20000) + "`` ` ".repeat(20000);
    const start = performance.now();
    previewText(body, true);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test("leaves plain bodies as they are", () => {
    expect(previewText("file_name **not bold** \\_ C:\\path\n  next", false)).toBe("file_name **not bold** \\_ C:\\path next");
  });
});
