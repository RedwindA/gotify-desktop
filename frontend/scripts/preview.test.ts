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
    const first = "word ".repeat(200).trim();
    expect(previewText(`${first} [the ${"long ".repeat(100)}log](https://example.com/${"x".repeat(5000)}) tail`, true)).toBe(`${first} the ${"long ".repeat(100)}log tail`);
    expect(previewText(`Thresholds: [cpu](<80%) ok, [mem](>90%) alert`, true)).toBe("Thresholds: [cpu](<80%) ok, mem alert");
  });

  test("keeps the text of a large body, without its image data", () => {
    const huge = `data:image/png;base64,${"AAAA".repeat(100000)}`;
    expect(previewText(`![plot](${huge})\n\nBackup complete`, true)).toBe("Backup complete");
    expect(previewText(`Backup complete\n\n![plot](${huge})`, true)).toBe("Backup complete");
    const log = `Backup complete\n\n${"log line [ok] (x)\n".repeat(20000)}`;
    expect(previewText(log, true).startsWith("Backup complete log line [ok] (x) log line")).toBe(true);
    const words = previewText(`${"word ".repeat(60000)}[the log](https://example.com/x) tail`, true);
    expect(words.startsWith("word word")).toBe(true);
    expect(words).not.toMatch(/[[\]()]/);
  });

  test("keeps any kind of image data out of a large body", () => {
    const size = 300 * 1024;
    const svg = `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'>${"<rect x='1' y='2' fill='rgb(0,0,0)'/>".repeat(size / 36)}</svg>`;
    const encoded = `data:image/svg+xml,%3Csvg%3E${"%3Crect%20fill='rgb(0,0,0)'/%3E".repeat(size / 31)}%3C/svg%3E`;
    const base64url = `data:image/png;base64,${"AB_c-d".repeat(size / 6)}`;
    const wrapped = `data:image/png;base64,${"QUFB".repeat(19).concat("\n").repeat(size / 77)}`;
    for (const data of [svg, encoded, base64url, wrapped]) {
      const kind = data.slice(0, 30);
      expect(previewText(`![chart](${data})\n\nCPU normal`, true), kind).toBe("CPU normal");
      expect(previewText(`CPU normal\n\n![chart](${data})`, true), kind).toBe("CPU normal");
      // Angle brackets hold no "<" or line break: the parser, and so the reading pane, takes that as text.
      if (!/[<\n]/.test(data)) expect(previewText(`![chart](<${data}>)\n\nCPU normal`, true), kind).toBe("CPU normal");
    }
    const png = `data:image/png;base64,${"AAAA".repeat(size / 4)}`;
    expect(previewText(`![plot][p]\n\nBackup complete\n\n[p]: ${png}`, true)).toBe("Backup complete");
    expect(previewText(`![plot][p]\n\nBackup complete\n\n[p]: ${png} "the plot"`, true)).toBe("Backup complete");
  });

  test("keeps readable long text in a large body", () => {
    const url = `https://example.com/${"a".repeat(1200)}`;
    const preview = previewText(`See ${url} now\n\n${"log line\n".repeat(40000)}`, true);
    expect(preview.startsWith(`See ${url} now log line`)).toBe(true);
  });

  test("keeps long log lines and paragraphs of a large body as the reading pane does", () => {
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

  describe("with an image of hundreds of kilobytes", () => {
    const png = `data:image/png;base64,${"AAAA".repeat(67000)}`;

    test("reads a title with an unbalanced parenthesis", () => {
      expect(previewText(`![chart](${png} "Distribution (0, 10]")\n\nCPU normal`, true)).toBe("CPU normal");
      expect(previewText(`CPU normal\n\n![chart](${png} "Distribution (0, 10]")`, true)).toBe("CPU normal");
    });

    test("keeps a log line that looks like a definition", () => {
      const line = `[ERROR]: Backup failed for ${"orders, ".repeat(150)}`;
      expect(previewText(`${line}\n\n![](${png})`, true)).toBe(line.trim());
    });

    test("reads definitions after one whose title is on the next line", () => {
      const body = `[doc]: https://example.org\n  "Full log"\n[p]: ${png}\n\n![chart][p] Backup complete`;
      expect(previewText(body, true)).toBe("Backup complete");
    });

    test("reads a definition after a long text", () => {
      expect(previewText(`![chart][p] Backup complete\n\n${"log line\n".repeat(40000)}\n[p]: ${png}`, true).startsWith("Backup complete log line")).toBe(true);
    });
  });

  test("keeps the start of a long line after an image or a rule", () => {
    const line = `Backup complete: ${"word ".repeat(60000)}`;
    expect(previewText(`---\n\n${line}`, true).startsWith("Backup complete: word word")).toBe(true);
    expect(previewText(`![](https://example.com/x.png)\n\n${line}`, true).startsWith("Backup complete: word word")).toBe(true);
  });

  test("limits the text it returns, not what it reads", () => {
    for (const markdown of [true, false]) {
      const preview = previewText("word ".repeat(60000), markdown);
      expect(preview.length).toBeLessThanOrEqual(2000);
      expect(preview.length).toBeGreaterThan(1900);
      // No half of an emoji at the end.
      expect(previewText(`a${"\u{1F600}".repeat(2000)}`, markdown)).toBe(`a${"\u{1F600}".repeat(999)}`);
    }
    // Blocks without text take no room.
    expect(previewText(`${"---\n\n".repeat(5000)}Backup complete`, true)).toBe("Backup complete");
  });

  test("shows links in angle brackets without them, as the reading pane does", () => {
    expect(previewText("Build failed: <https://ci.example.com/job/42>", true)).toBe("Build failed: https://ci.example.com/job/42");
    expect(previewText("Contact <ops@example.com> or **<mailto:a@b.co>** now", true)).toBe("Contact ops@example.com or mailto:a@b.co now");
    expect(previewText("run `curl <https://a.example>` if a <b and c> d", true)).toBe("run curl <https://a.example> if a <b and c> d");
    expect(previewText("Contact <mailto:root> for help", true)).toBe("Contact <mailto:root> for help");
  });

  // Where a line leaves out its item's or quote's markers, the parser reads that item or quote again.
  test("stays fast on lists and quotes that the parser reads over and over", () => {
    const stairs = Array.from({ length: 5000 }, (_, i) => `${">".repeat((i % 100) + 1)} a`).join("\n");
    const bodies: [string, string][] = [
      [`- Disk report\n${"web1\n  - disk 80%\n".repeat(4000)}`, "Disk report web1 disk 80% web1 disk 80% web1"],
      [`* Changes\n${"commit 1\n * file1.ts\n".repeat(4000)}`, "Changes commit 1 file1.ts commit 1 file1.ts"],
      [`- a\n  - b\n${"  lazy\n    - c\n".repeat(4000)}`, "a b lazy c lazy c"],
      [`> 1. job1\n${"failed\n> 1. job1\n".repeat(4000)}`, "job1 failed job1 failed"],
      ["> some log line here\n>> some log line here\n>>> some log line here\n".repeat(2000), "some log line here some log line here"],
      [`${"- ".repeat(99)}a\n${"b\n".repeat(60000)}`, "a b b b"],
      [`- a\n${"  - b\n\t- c\n".repeat(4000)}`, "a b - c b - c"],
      ["> - note\n2. step two\n".repeat(4000), "note step two note step two"],
      ["> one long line\r\nwrapped\r\n>\r\n".repeat(4000), "one long line wrapped one long line wrapped"],
      [`${"log line [ok]\n".repeat(8000)}\n- Disk report\n${"web1\n  - disk 80%\n".repeat(4000)}`, "log line [ok] log line [ok]"],
      [stairs, "a a a a"],
    ];
    for (const [body, start] of bodies) {
      const began = performance.now();
      const preview = previewText(body, true);
      // Some 10ms; seconds or minutes when the whole body is parsed.
      expect(performance.now() - began, start).toBeLessThan(500);
      expect(preview.slice(0, start.length)).toBe(start);
    }
    // Parsed whole, this runs V8 out of stack.
    expect(previewText(`- Backup log\n${"  ok\n".repeat(130000)}`, true)).toStartWith("Backup log ok ok");
  });

  test("renders the start of a body whatever follows it", () => {
    const slow = `\n\n- Disk report\n${"web1\n  - disk 80%\n".repeat(800)}`;
    expect(previewText(`backup\\_daily finished on web_1 for issue #42${slow}`, true)).toStartWith("backup_daily finished on web_1 for issue #42 Disk report web1 disk 80% web1");
    const png = `data:image/png;base64,${"AAAA".repeat(67000)}`;
    const reference = `[doc]: https://example.org\n  "Full log"\n[p]: ${png}\n\n![chart][p] Backup complete`;
    expect(previewText(reference + slow, true)).toStartWith("Backup complete Disk report web1 disk 80%");
    expect(previewText(`![chart](${png} "Distribution (0, 10]")\n\nCPU normal${slow}`, true)).toStartWith("CPU normal Disk report");
    // Image data over more lines than are parsed at first, and a definition far below, also past an open fence.
    const wrapped = `data:image/png;base64,\n${`${"QUFB".repeat(19)}\n`.repeat(3000)}`;
    expect(previewText(`Report\n\n![plot](${wrapped})\n\nCPU normal${slow}`, true)).toStartWith("Report CPU normal Disk report");
    for (const before of ["", "# Data\n", "---\n", "[x]: https://example.org\n"]) {
      const body = `![chart][p] Backup complete\n\n\`\`\`\n${"code\n\n".repeat(100)}\`\`\`\n\nDone${slow}\n\n${before}[p]: ${png}`;
      expect(previewText(body, true), before).toStartWith("Backup complete Done Disk report web1");
    }
    // Brackets in the alternative text, plain and escaped.
    for (const alt of ["chart [web1]", "chart \\[web1\\]", "a [b [c]] d"]) {
      expect(previewText(`![${alt}](data:image/png;base64,${`${"AAAA".repeat(19)}\n`.repeat(200)})\n\nBackup complete`, true), alt).toBe("Backup complete");
    }
    // What looks like a definition in a code block is none; one after it is.
    const log = `[INFO] Backup complete, see [doc]\n\n${"log line ok and done\n".repeat(80)}`;
    for (const code of ["```txt\n\n[INFO]: something\n```", "~~~\n\n[INFO]: something\n```\n\n[INFO]: more\n~~~", "1. step\n   ```\n   [INFO]: something\n   ```"]) {
      expect(previewText(`${log}\n${code}`, true), code).toStartWith("[INFO] Backup complete, see [doc] log line ok");
      expect(previewText(`${log}\n${code}\n\n[doc]: https://example.org`, true), code).toStartWith("[INFO] Backup complete, see doc log line ok");
      expect(previewText(`${log}\n${code}\n\n[info]: https://example.org`, true), code).toStartWith("INFO Backup complete, see [doc] log line ok");
    }
    // The first definition of a label counts, and one past the start leaves no text of its own.
    expect(previewText(`[a]: https://example.org\n\nsee [a]${slow}\n\n[a]: https://example.com`, true)).toStartWith("see a Disk report");
  });

  test("parses ordinary long lists and quotes in full", () => {
    const snapshot = `![snapshot](data:image/png;base64,${"AAAA".repeat(75000)})`;
    const log = Array.from({ length: 400 }, (_, i) => `> cmd ${i}\n>\noutput line of the command ${i} with text`).join("\n");
    expect(previewText(`Job my_app failed:\n\`\`\`\n${log}\n\`\`\`\nSee run_42`, true)).toBe("Job my_app failed: See run_42");
    expect(previewText(`* * * * * /usr/local/bin/check_disk\n${snapshot}`, true)).toBe("/usr/local/bin/check_disk");
    expect(previewText(`Report for my_app\n- - - - -\n${snapshot}\nBuild done`, true)).toBe("Report for my_app Build done");
    expect(previewText(`- Camera front_door ${snapshot}\n  - zone_a\nscore 0.9`, true)).toBe("Camera front_door zone_a score 0.9");
    const item = "- run snake\\_case on [web1](https://example.com/1)\n  - disk 80%\n  wrapped line\n";
    expect(previewText(item.repeat(3000), true).startsWith("run snake_case on web1 disk 80% wrapped line run snake_case")).toBe(true);
    expect(previewText("> quoted snake\\_case\nand on\n\n".repeat(3000), true).startsWith("quoted snake_case and on quoted snake_case")).toBe(true);
  });

  test("leaves plain bodies as they are", () => {
    expect(previewText("file_name **not bold** \\_ C:\\path\n  next", false)).toBe("file_name **not bold** \\_ C:\\path next");
  });
});
