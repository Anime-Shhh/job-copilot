import { chromium, type Page } from "playwright-core";
import type { PageOpener, PageView } from "./pages.ts";

/** Runs inside each page: its text, preferring the main content, and any structured data. */
const LOOK = `(() => {
  const main = document.querySelector('[data-automation-id="jobPostingPage"], main, [role=main], article');
  const from = main && main.innerText.length > 600 ? main : document.body;
  return { title: document.title, text: (from ? from.innerText : "").slice(0, 60000),
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 10).map((s) => s.textContent.slice(0, 200000)) };
})()`;
const READY = `[...document.querySelectorAll('script[type="application/ld+json"]')].some((s) => s.textContent.includes("JobPosting")) || (document.body && document.body.innerText.length > 1500)`;

/**
 * An ordinary Chrome window with its own empty profile: no sign-ins, no saved
 * cookies, and nothing done to hide that a program is driving it.
 */
export async function openBrowser(tabs = 5): Promise<PageOpener> {
  const browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--window-size=1000,700"] });
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", locale: "en-US" });
  await context.route("**/*", (route) => (["image", "media", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue()));
  const ready = await Promise.all(Array.from({ length: tabs }, () => context.newPage()));
  const ours = new Set(ready);
  context.on("page", (p) => { if (!ours.has(p)) void p.close().catch(() => {}); });
  for (const p of ready) p.on("dialog", (d) => void d.dismiss().catch(() => {}));
  const idle: Page[] = [...ready];
  const waiting: ((p: Page) => void)[] = [];

  return {
    async open(url: string, plain = false): Promise<PageView> {
      const page = idle.pop() ?? (await new Promise<Page>((r) => waiting.push(r)));
      try {
        const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
        const status = res?.status() ?? 0;
        if (status < 400 && !plain) await page.waitForFunction(READY, undefined, { timeout: 9000 }).catch(() => {});
        const frames = [];
        for (const f of page.frames().slice(0, 8)) {
          const seen = await Promise.race([f.evaluate(LOOK), new Promise((r) => setTimeout(r, 4000))]).catch(() => null);
          if (seen) frames.push(seen as PageView["frames"][number]);
        }
        return { status, frames };
      } finally {
        const next = waiting.shift();
        if (next) next(page); else idle.push(page);
      }
    },
    close: () => browser.close(),
  };
}
