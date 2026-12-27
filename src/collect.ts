import type { Fetcher } from "./http.ts";
import type { Preferences } from "./preferences.ts";
import type { Board, Posting } from "./types.ts";
import { Store } from "./db.ts";
import { evaluate, matchTitle } from "./evaluate.ts";
import { jobInUS } from "./location.ts";
import { LISTS, parseJobright, parseSimplify, type ListSource } from "./sources/lists.ts";
import { boardId, boardUrl, greenhouseJobUrl, parseBoard, parseGreenhouseJob } from "./sources/boards.ts";
import { parseSitemap, sitemapIfAllowed } from "./sources/workday.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface Stage { label: string; done: number; total: number; read: number; kept: number; failed: number; problems: Record<string, number>; note?: string }
export type TaskKind = "check" | "read" | "score";
export interface Progress { running: boolean; kind: TaskKind; startedAt: number | null; finishedAt: number | null; added: number; closed: number; stages: Stage[]; error: string | null }
export const idleProgress = (): Progress => ({ running: false, kind: "check", startedAt: null, finishedAt: null, added: 0, closed: 0, stages: [], error: null });

export interface CollectOptions { store: Store; prefs: Preferences; fetcher: Fetcher; progress: Progress; /** Also read the Workday job indexes, which is worth doing about once a day. */ daily: boolean; now?: () => number }

/** One full check: public lists first, then company boards and Workday job indexes. */
export async function collect(o: CollectOptions): Promise<void> {
  const now = o.now ?? Date.now;
  const { store, prefs, progress } = o;
  Object.assign(progress, idleProgress(), { running: true, kind: "check", startedAt: now() });
  const runId = store.startRun(now(), o.daily);
  try {
    const workday = await readLists(o, now);
    const due = store.dueBoards(now());
    const by = (ats: Board["ats"]) => due.filter((b) => b.ats === ats);
    await Promise.all([
      readBoards(o, now, "Greenhouse companies", by("greenhouse"), 8),
      readBoards(o, now, "Lever companies", by("lever"), 4),
      readBoards(o, now, "Ashby companies", by("ashby"), 1),
      o.daily ? readWorkday(o, now, workday) : undefined,
    ]);
    store.ageOut("jobright", now() - 30 * DAY);
    store.ageOut("workday", now() - 21 * DAY);
    // Age and preferences affect ranking, so every saved job is ranked again.
    rankAll(store, prefs, now());
  } catch (err) {
    progress.error = message(err);
    throw err;
  } finally {
    progress.running = false;
    progress.finishedAt = now();
    store.finishRun(runId, now(), { added: progress.added, closed: progress.closed, stages: progress.stages, error: progress.error });
  }
}

/** Applies the current rules and preferences to every saved job, without reading anything from the web. */
export function rankAll(store: Store, prefs: Preferences, now: number): void {
  store.transaction(() => {
    store.mergeDuplicates();
    for (const { id, facts } of [...store.allFacts()]) store.setEvaluation(id, evaluate(facts, prefs, new Date(now)));
  });
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function newStage(p: Progress, label: string, total: number): Stage {
  const s: Stage = { label, done: 0, total, read: 0, kept: 0, failed: 0, problems: {} };
  p.stages.push(s);
  return s;
}

/** Runs work over items a few at a time; one failure doesn't stop the rest. */
async function each<T>(items: T[], workers: number, s: Stage, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(workers, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      try { await work(item); } catch (err) {
        s.failed++;
        const why = message(err).slice(0, 120);
        s.problems[why] = (s.problems[why] ?? 0) + 1;
      }
      s.done++;
    }
  }));
}

/** Saves the postings whose title and location fit; returns those still missing a description. */
function save(o: CollectOptions, s: Stage, postings: Posting[], now: number): { jobId: number; posting: Posting }[] {
  const missing: { jobId: number; posting: Posting }[] = [];
  s.read += postings.length;
  o.store.transaction(() => {
    for (const p of postings) {
      if ("rejected" in matchTitle(p.title, o.prefs) || jobInUS(p.locations) === false) continue;
      // Workday's index gives only a short place name, so an unclear one isn't worth keeping.
      if (p.source === "workday" && jobInUS(p.locations) !== true) continue;
      const r = o.store.upsert(p, now);
      s.kept++;
      if (r.added) o.progress.added++;
      if (r.needsDescription) missing.push({ jobId: r.jobId, posting: p });
      evaluateOne(o, r.jobId, now);
    }
  });
  return missing;
}

function evaluateOne(o: CollectOptions, jobId: number, now: number): void {
  const facts = o.store.facts(jobId);
  if (facts) o.store.setEvaluation(jobId, evaluate(facts, o.prefs, new Date(now)));
}

async function readLists(o: CollectOptions, now: () => number): Promise<{ site: string; company: string }[]> {
  const s = newStage(o.progress, "Public job lists", LISTS.length);
  const workday = new Map<string, string>();
  await each(LISTS, 3, s, async (source: ListSource) => {
    const cached = o.store.etag(source.url, o.prefs.hash);
    // The Workday step needs the employers in Simplify's lists, so those are read in full then.
    const res = await o.fetcher(source.url, { etag: o.daily && source.kind === "simplify" ? null : cached });
    if (res.status === 304) return;
    if (res.status !== 200) throw new Error(`${source.label}: the site answered ${res.status}`);
    const result = source.kind === "simplify" ? parseSimplify(source, res.text) : parseJobright(source, res.text, new Date(now()));
    if (result.postings.length === 0) throw new Error(`${source.label}: no jobs found; its format may have changed`);
    o.store.addBoards(result.boards);
    for (const w of result.workdaySites) workday.set(w.site, w.company);
    save(o, s, result.postings, now());
    if (source.kind === "simplify") o.progress.closed += o.store.transaction(() => o.store.closeMissing(source.id, new Set(result.postings.map((p) => p.externalId))));
    o.store.saveEtag(source.url, res.etag, o.prefs.hash);
  });
  return [...workday].map(([site, company]) => ({ site, company }));
}

class BoardGone extends Error {}

async function readBoards(o: CollectOptions, now: () => number, label: string, boards: Board[], workers: number): Promise<void> {
  if (!boards.length) return;
  const s = newStage(o.progress, label, boards.length);
  const every = o.prefs.schedule.boardsEveryHours * HOUR;
  const again: Board[] = [];
  const read = async (b: Board): Promise<void> => {
    const url = boardUrl(b);
    try {
      const res = await o.fetcher(url, { etag: o.store.etag(url, o.prefs.hash) });
      if (res.status === 304) return o.store.boardChecked(boardId(b), now(), true, every);
      if (res.status !== 200) throw res.status === 404 ? new BoardGone("no longer exist") : new Error(`the site answered ${res.status}`);
      const postings = parseBoard(b, res.text);
      const missing = save(o, s, postings, now());
      o.progress.closed += o.store.transaction(() => o.store.reconcileBoard(boardId(b), new Set(postings.map((p) => p.identity!))));
      let complete = true;
      if (b.ats === "greenhouse") {
        for (const { jobId, posting } of missing) {
          const detail = await o.fetcher(greenhouseJobUrl(b.token, posting.externalId));
          const text = detail.status === 200 ? parseGreenhouseJob(detail.text) : null;
          if (!text) { complete = false; continue; }
          o.store.setDescription(jobId, text);
          evaluateOne(o, jobId, now());
        }
      }
      // Without a saved tag the next check reads the board again and fills in what's missing.
      if (complete) o.store.saveEtag(url, res.etag, o.prefs.hash);
      o.store.boardChecked(boardId(b), now(), true, every);
    } catch (err) {
      o.store.boardChecked(boardId(b), now(), false, every);
      if (!(err instanceof BoardGone)) again.push(b);
      throw err;
    }
  };
  await each(boards, workers, s, read);
  // Most other failures are brief connection drops, so those boards get one more try.
  const retry = again.splice(0);
  if (!retry.length) return;
  s.failed -= retry.length;
  s.done -= retry.length;
  s.problems = s.failed ? { "no longer exist": s.failed } : {};
  await each(retry, 2, s, read);
}

async function readWorkday(o: CollectOptions, now: () => number, sites: { site: string; company: string }[]): Promise<void> {
  if (!sites.length) return;
  const s = newStage(o.progress, "Workday employers", sites.length);
  let readable = 0;
  await each(sites, 4, s, async ({ site, company }) => {
    const robots = await o.fetcher(`${new URL(site).origin}/robots.txt`);
    const sitemap = robots.status === 200 ? sitemapIfAllowed(site, robots.text) : null;
    if (!sitemap) return;
    const res = await o.fetcher(sitemap);
    if (res.status !== 200) return;
    readable++;
    // The index can be cut short, so a job missing from it isn't treated as closed.
    save(o, s, parseSitemap(site, company, res.text), now());
  });
  s.note = `${readable} of ${sites.length} sites clearly allow reading; the rest come from the lists`;
}
