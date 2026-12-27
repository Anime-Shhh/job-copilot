import { setTimeout as sleep } from "node:timers/promises";
import type { Fetcher } from "./http.ts";
import type { Preferences } from "./preferences.ts";
import type { Stage } from "./collect.ts";
import { newStage } from "./collect.ts";
import type { Store, UnreadJob } from "./db.ts";
import { evaluate } from "./evaluate.ts";
import { robotsAllow, robotsDelayMs } from "./robots.ts";
import { htmlToText, tidy, titleKey } from "./text.ts";
import type { Progress } from "./collect.ts";

/** What the browser saw: one entry for the page and one per embedded frame. */
export interface PageView { status: number; frames: { title: string; text: string; ld: string[] }[] }
export interface PageOpener {
  /** `plain` is for text files, which have nothing to wait for. */
  open(url: string, plain?: boolean): Promise<PageView>;
  close(): Promise<void>;
}

export type PageResult =
  | { kind: "ok"; text: string }
  | { kind: "closed" | "blocked" | "unreadable" | "error" };

const CHALLENGE = /verify (?:that )?you(?:'| a)re (?:a )?human|captcha|unusual traffic|access denied|are you a robot|checking your browser|enable javascript and cookies|pardon our interruption|request (?:was )?blocked|too many requests/i;
/** The site itself is down, which says nothing about the job. */
const DOWN = /temporarily unavailable|(?:planned|scheduled|unplanned) (?:maintenance|outage)|site disruption|down for maintenance/i;
const CLOSED = /no longer (?:available|accepting|open|active|posted)|(?:position|job|role|requisition|posting) (?:has been|is|was) (?:filled|closed|removed|expired|not found|unavailable)|(?:job|page|posting) (?:you (?:are|were|'re) looking for|not found|has expired)|isn'?t available|doesn'?t exist|couldn'?t find (?:that|this|the) (?:job|page)/i;
const POSTING_WORDS = /qualif|requirement|responsibilit|experience|you will|you'll|degree/i;

const words = (s: string) => new Set(titleKey(s).split(" ").filter((w) => w.length > 2));
/** Share of the title's words that appear, to tell the right page from a redirect to a search page. */
function overlap(title: string, text: string): number {
  const want = words(title);
  const have = words(text);
  return want.size ? [...want].filter((w) => have.has(w)).length / want.size : 0;
}

export function interpretPage(view: PageView, title: string): PageResult {
  if (view.status === 404 || view.status === 410) return { kind: "closed" };
  if ([401, 403, 429].includes(view.status)) return { kind: "blocked" };
  // Many sites include the posting as structured data for search engines, which is the cleanest copy.
  for (const ld of view.frames.flatMap((f) => f.ld)) {
    const posting = findPosting(ld);
    if (!posting || overlap(title, String(posting.title ?? "")) < 0.5) continue;
    const parts = ["description", "responsibilities", "qualifications", "skills", "experienceRequirements", "educationRequirements"].map((k) => posting[k]).filter((v) => typeof v === "string");
    const text = htmlToText(parts.join("\n\n"));
    if (text.length >= 300) return { kind: "ok", text: text.slice(0, 30_000) };
  }
  const best = view.frames.map((f) => ({ ...f, text: tidy(f.text) })).sort((a, b) => b.text.length - a.text.length);
  const all = best.map((f) => f.text).join("\n");
  if (all.length < 3000 && CHALLENGE.test(all)) return { kind: "blocked" };
  if (all.length < 3000 && DOWN.test(all)) return { kind: "error" };
  if (CLOSED.test(all.length < 3000 ? all : all.slice(0, 800))) return { kind: "closed" };
  const page = best.find((f) => f.text.length >= 600 && POSTING_WORDS.test(f.text) && overlap(title, `${f.title} ${f.text}`) >= 0.7);
  return page ? { kind: "ok", text: page.text.slice(0, 30_000) } : { kind: "unreadable" };
}

function findPosting(json: string): Record<string, unknown> | null {
  let data: unknown;
  try { data = JSON.parse(json); } catch { return null; }
  const queue: unknown[] = [data];
  for (let i = 0; i < queue.length && i < 200; i++) {
    const x = queue[i];
    if (Array.isArray(x)) queue.push(...x);
    else if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      if ([o["@type"]].flat().includes("JobPosting")) return o;
      if (o["@graph"]) queue.push(o["@graph"]);
    }
  }
  return null;
}

/** Some lists link to the application form; the posting itself is one level up. */
export function postingUrl(url: string): string {
  const u = new URL(url);
  if (/(?:^|\.)(?:lever\.co|breezy\.hr|ashbyhq\.com)$/.test(u.hostname)) u.pathname = u.pathname.replace(/\/(?:apply|application)\/?$/, "");
  return u.href;
}

/** "acme.wd1.myworkdayjobs.com" → "myworkdayjobs.com": sites run by one service share its pace. */
const service = (host: string) => host.split(".").slice(-2).join(".");
/** Never opens addresses on this PC or the home network. */
export function publicHost(host: string): boolean {
  return host.includes(".") && !/^[\d.]+$/.test(host) && !host.includes(":") && !/\.(local|internal|lan|home|localhost)$/i.test(host);
}

export interface ReadOptions { store: Store; prefs: Preferences; fetcher: Fetcher; progress: Progress; opener: PageOpener; stop: AbortSignal; tabs?: number; gapMs?: number; jobs?: UnreadJob[] }

/** Opens unread postings on employers' own sites and saves their descriptions. */
export async function readPages(o: ReadOptions): Promise<void> {
  const jobs = o.jobs ?? o.store.unreadJobs(Date.now());
  const s = newStage(o.progress, "Reading descriptions", jobs.length);
  const count = { ok: 0, closed: 0, blocked: 0, disallowed: 0, unreadable: 0, error: 0 };
  const gap = o.gapMs ?? 2000;
  const queues = new Map<string, UnreadJob[]>();
  for (const j of jobs) {
    const key = service(new URL(j.url).hostname);
    const q = queues.get(key);
    if (q) q.push(j); else queues.set(key, [j]);
  }
  const nextOpen = new Map<string, number>();
  /** Waits for this service's next slot, so its pages are opened one at a time with a gap. */
  const turn = async (key: string) => {
    const at = Math.max(Date.now(), nextOpen.get(key) ?? 0);
    nextOpen.set(key, at + gap);
    await sleep(at - Date.now());
  };
  const rules = new Map<string, Promise<string | null | undefined>>();
  const scriptsTurnedAway = new Set<string>();
  /**
   * The site's rules: empty when it has none, null when it won't show them,
   * undefined when it can't be reached. Workday answers "too many requests" to
   * anything but a browser, so there the rules are read in the browser as well.
   */
  const rulesFor = async (origin: string, key: string): Promise<string | null | undefined> => {
    const read = (status: number, text: string) => (status === 200 ? (/<html/i.test(text.slice(0, 500)) ? "" : text) : [404, 406, 410].includes(status) ? "" : null);
    const url = `${origin}/robots.txt`;
    try {
      if (!scriptsTurnedAway.has(key)) {
        const r = await o.fetcher(url);
        if (r.status !== 429) return read(r.status, r.text);
        scriptsTurnedAway.add(key);
      }
      const v = await o.opener.open(url, true);
      await turn(key);
      return read(v.status, v.frames.map((f) => f.text).join("\n"));
    } catch { return undefined; }
  };
  const refusedHosts = new Set<string>();
  const refusals = new Map<string, number>();

  const finish = (j: UnreadJob, kind: keyof typeof count) => {
    count[kind]++;
    s.done++;
    o.store.pageRead(j.id, j.url, kind, Date.now());
    s.note = `${count.ok} read · ${count.closed} closed · ${count.blocked + count.disallowed} not allowed · ${count.unreadable + count.error} couldn't be read`;
  };

  const readOne = async (j: UnreadJob): Promise<void> => {
    const u = new URL(postingUrl(j.url));
    const kind = service(u.hostname);
    if (!publicHost(u.hostname)) return finish(j, "disallowed");
    // A site that refuses is left alone, and so is a whole service once three of its sites refuse.
    if (refusedHosts.has(u.hostname) || (refusals.get(kind) ?? 0) >= 3) return finish(j, "blocked");
    if (!rules.has(u.origin)) rules.set(u.origin, rulesFor(u.origin, kind));
    const robots = await rules.get(u.origin)!;
    if (robots === undefined) return finish(j, "error");
    if (robots === null || !robotsAllow(robots, u.pathname + u.search)) return finish(j, "disallowed");
    const delay = robotsDelayMs(robots);
    if (delay > gap) nextOpen.set(kind, Math.max(nextOpen.get(kind) ?? 0, Date.now() + delay));
    let result: PageResult;
    try { result = interpretPage(await o.opener.open(u.href), j.title); } catch { return finish(j, "error"); }
    if (result.kind === "blocked") {
      refusedHosts.add(u.hostname);
      refusals.set(kind, (refusals.get(kind) ?? 0) + 1);
    } else if (result.kind === "ok") {
      refusals.delete(kind);
      o.store.setDescription(j.id, result.text);
      const facts = o.store.facts(j.id);
      if (facts) o.store.setEvaluation(j.id, evaluate(facts, o.prefs));
    } else if (result.kind === "closed") o.store.closeJob(j.id);
    finish(j, result.kind);
  };

  const worker = async () => {
    while (!o.stop.aborted) {
      const open = [...queues].filter(([, q]) => q.length);
      if (!open.length) return;
      // The longest line that's ready goes first, since the biggest service sets how long the whole run takes.
      const ready = open.filter(([k]) => (nextOpen.get(k) ?? 0) <= Date.now());
      if (!ready.length) { await sleep(Math.min(200, gap)); continue; }
      const [key, q] = ready.reduce((a, b) => (b[1].length > a[1].length ? b : a));
      nextOpen.set(key, Date.now() + gap);
      await readOne(q.shift()!);
    }
  };
  await Promise.all(Array.from({ length: o.tabs ?? 5 }, worker));
}
