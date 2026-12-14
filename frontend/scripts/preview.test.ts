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

  test("leaves plain bodies as they are", () => {
    expect(previewText("file_name **not bold** \\_ C:\\path\n  next", false)).toBe("file_name **not bold** \\_ C:\\path next");
  });
});
