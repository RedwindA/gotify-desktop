// Browser regression test for the resizable message list: with the list at its widest,
// the reading pane keeps room for a message's actions (clear of the Windows caption
// buttons) and for the bulk actions, at the split breakpoint and on a wide page.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const temp = mkdtempSync(join(tmpdir(), "gotify-split-width-test-"));
const binary = join(temp, process.platform === "win32" ? "preview.exe" : "preview");
execFileSync("go", ["build", "-o", binary, "./cmd/preview"], { cwd: root });
const preview = spawn(binary, ["-addr", "127.0.0.1:0"], { cwd: root, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
const exited = new Promise<void>((resolve) => preview.once("exit", () => resolve()));
// mygo's three Windows caption buttons over the right of the title-bar row.
const captionInset = 138;
let browser;
try {
  const url = await new Promise<string>((resolve, reject) => {
    createInterface({ input: preview.stdout! }).once("line", resolve);
    preview.once("exit", () => reject(new Error("preview exited before listening")));
  });
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "/usr/bin/google-chrome") });
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A message with every action: a click URL and an image, and two plain ones to select with it.
  const messages = [3, 2, 1].map((id) => ({
    serverId: 1, appId: 1, id, title: `Fixture ${id}`, body: "Split width regression message",
    date: new Date(Date.UTC(2026, 0, 1, 0, 0, id)).toISOString(), priority: 5, read: true, markdown: false,
    clickUrl: id === 3 ? "https://example.com/click" : "",
    imageUrl: id === 3 ? "https://example.com/image.png" : "",
    imageSrc: "",
  }));
  await page.route("**/__call", async (route) => {
    const { method } = route.request().postDataJSON();
    if (method === "Desktop.Messages") await route.fulfill({ json: { result: { messages, hasMore: false, next: null, hasNewer: false, msgGen: 1 } } });
    else if (method === "Desktop.MarkRead") await route.fulfill({ json: { result: null } });
    else await route.continue();
  });
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('[data-key="1/3"]').waitFor();
  await page.evaluate((inset) => document.documentElement.style.setProperty("--mygo-titlebar-inset-right", `${inset}px`), captionInset);

  const split = page.locator(".msg-split");
  const listPane = page.locator(".msg-list-pane");
  const readPane = page.locator(".msg-read-pane");
  const handle = page.locator(".astryx-resize-handle");
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;

  /** Every button in `bar` lies inside the reading pane, and left of `right` (default: the pane's edge). */
  async function assertInside(bar: ReturnType<typeof page.locator>, what: string, right?: number) {
    const pane = await box(readPane);
    const limit = right ?? pane.x + pane.width;
    const buttons = bar.getByRole("button");
    const n = await buttons.count();
    assert.ok(n > 0, `${what}: no buttons`);
    for (let i = 0; i < n; i++) {
      const b = await box(buttons.nth(i));
      const name = (await buttons.nth(i).getAttribute("aria-label")) ?? (await buttons.nth(i).innerText());
      assert.ok(b.x >= pane.x - 0.5, `${what}: "${name}" starts at x=${b.x}, left of the reading pane at x=${pane.x}`);
      assert.ok(b.x + b.width <= limit + 0.5, `${what}: "${name}" ends at x=${b.x + b.width}, past x=${limit}`);
    }
  }

  async function checkWidest(label: string) {
    // The page measures its new width (a resize observer), then renders with it.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await handle.focus();
    await page.keyboard.press("End");
    const pageWidth = (await box(split)).width;
    const list = (await box(listPane)).width;
    const reader = (await box(readPane)).width;
    assert.ok(list <= pageWidth * 0.6 + 0.5, `${label}: the list (${list}px) must stay within 60% of the page (${pageWidth}px)`);
    assert.ok(reader + 1 >= 420 - 0.5, `${label}: the reading pane (${reader}px) must keep 420px with its divider`);

    // One message: its actions stay clear of the caption buttons.
    await page.locator('[data-key="1/3"]').click();
    const bar = readPane.locator(".msg-view-bar");
    await bar.getByRole("button").first().waitFor();
    const pane = await box(readPane);
    await assertInside(bar, `${label}, message actions`, pane.x + pane.width - captionInset);

    // Several: the bulk actions fit the pane.
    await page.locator('[data-key="1/2"]').click({ modifiers: ["Shift"] });
    const bulk = readPane.getByRole("button", { name: /^(Mark as read|标为已读)$/ });
    await bulk.waitFor();
    // The pane then shows the bulk actions only.
    await assertInside(readPane, `${label}, bulk actions`);
    await page.keyboard.press("Escape");
  }

  // The split breakpoint: the page is just wide enough for the list beside the reading pane.
  const sidebar = 1400 - (await box(split)).width;
  await page.setViewportSize({ width: 720 + sidebar, height: 800 });
  await page.waitForFunction(() => document.querySelector(".msg-split")?.classList.contains("is-wide"));
  assert.equal((await box(split)).width, 720, "the page must sit at the split breakpoint");
  await checkWidest("at the breakpoint");

  // A wide page: the list stops at 60% of it.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForFunction(() => (document.querySelector(".msg-split") as HTMLElement).clientWidth > 1200);
  await checkWidest("on a wide page");
  const pageWidth = (await box(split)).width;
  assert.ok(Math.abs((await box(listPane)).width - pageWidth * 0.6) <= 1, "on a wide page the list must reach 60% of it");

  assert.deepEqual(errors, []);
  console.log("split width: ok");
} finally {
  await browser?.close();
  preview.kill();
  await exited;
  try {
    unlinkSync(binary);
    rmdirSync(temp);
  } catch {}
}
