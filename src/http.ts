import { setTimeout as sleep } from "node:timers/promises";

export interface Response { status: number; text: string; etag: string | null }
export type Fetcher = (url: string, opts?: { etag?: string | null }) => Promise<Response>;

interface Pace { concurrency: number; gapMs: number }

/** How gently each site is read. Ashby's robots.txt asks for one request per second. */
const PACE: Record<string, Pace> = {
  "api.ashbyhq.com": { concurrency: 1, gapMs: 1000 },
  "boards-api.greenhouse.io": { concurrency: 4, gapMs: 60 },
  "api.lever.co": { concurrency: 2, gapMs: 200 },
  "raw.githubusercontent.com": { concurrency: 2, gapMs: 100 },
};
const DEFAULT_PACE: Pace = { concurrency: 1, gapMs: 500 };
const USER_AGENT = "job-copilot/0.1 (personal job search)";
const TIMEOUT_MS = 45_000;

/** Lets a fixed number of requests to one site run at once, spaced apart. */
class Lane {
  private readonly pace: Pace;
  private active = 0;
  private nextStart = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(pace: Pace) { this.pace = pace; }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= this.pace.concurrency) await new Promise<void>((go) => this.waiting.push(go));
    else this.active++;
    try {
      const wait = Math.max(0, this.nextStart - Date.now());
      this.nextStart = Math.max(Date.now(), this.nextStart) + this.pace.gapMs;
      if (wait) await sleep(wait);
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }

  pause(ms: number): void { this.nextStart = Math.max(this.nextStart, Date.now() + ms); }
}

export function createFetcher(): Fetcher {
  const lanes = new Map<string, Lane>();
  return async (url, opts = {}) => {
    const host = new URL(url).host;
    let lane = lanes.get(host);
    if (!lane) lanes.set(host, (lane = new Lane(PACE[host] ?? DEFAULT_PACE)));

    for (let attempt = 0; ; attempt++) {
      try {
        const res = await lane.run(async () => {
          const headers: Record<string, string> = { "user-agent": USER_AGENT };
          if (opts.etag) headers["if-none-match"] = opts.etag;
          const r = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
          return { status: r.status, text: r.status === 304 ? "" : await r.text(), etag: r.headers.get("etag"), retryAfter: r.headers.get("retry-after") };
        });
        const busy = res.status === 429 || res.status >= 500;
        if (!busy || attempt >= 2) return res;
        const asked = Number(res.retryAfter);
        const wait = Math.min(60_000, asked > 0 ? asked * 1000 : 2000 * 2 ** attempt);
        // Being told to slow down applies to the whole site, not just this request.
        if (res.status === 429) lane.pause(wait);
        else await sleep(wait);
      } catch (err) {
        if (attempt >= 1) throw err;
        await sleep(1500);
      }
    }
  };
}
