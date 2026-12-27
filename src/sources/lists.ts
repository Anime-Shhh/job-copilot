import type { Ats, Board, JobType, Posting } from "../types.ts";
import { decodeEntities, safeUrl } from "../text.ts";
import { workdayIdentity } from "./workday.ts";

export interface ListSource { id: string; label: string; url: string; kind: "simplify" | "jobright"; type: JobType }

const simplify = (repo: string) => `https://raw.githubusercontent.com/SimplifyJobs/${repo}/dev/.github/scripts/listings.json`;
const jobright = (repo: string) => `https://raw.githubusercontent.com/jobright-ai/${repo}/master/README.md`;

export const LISTS: ListSource[] = [
  { id: "simplify-newgrad", label: "Simplify new grad", url: simplify("New-Grad-Positions"), kind: "simplify", type: "new_grad" },
  { id: "simplify-intern", label: "Simplify internships", url: simplify("Summer2026-Internships"), kind: "simplify", type: "internship" },
  { id: "jobright-eng-newgrad", label: "Jobright engineering", url: jobright("2026-Engineering-New-Grad"), kind: "jobright", type: "new_grad" },
  { id: "jobright-data-newgrad", label: "Jobright data", url: jobright("2026-Data-Analysis-New-Grad"), kind: "jobright", type: "new_grad" },
  { id: "jobright-swe-newgrad", label: "Jobright software", url: jobright("2026-Software-Engineer-New-Grad"), kind: "jobright", type: "new_grad" },
  { id: "jobright-eng-intern", label: "Jobright engineering internships", url: jobright("2026-Engineer-Internship"), kind: "jobright", type: "internship" },
  { id: "jobright-data-intern", label: "Jobright data internships", url: jobright("2026-Data-Analysis-Internship"), kind: "jobright", type: "internship" },
  { id: "jobright-swe-intern", label: "Jobright software internships", url: jobright("2026-Software-Engineer-Internship"), kind: "jobright", type: "internship" },
];

export interface PostingRef { ats: Ats; id: string; token: string | null }

/** Recognizes which company board and posting a link points at. */
export function postingRef(url: string): PostingRef | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const path = u.pathname.split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  if (/(^|\.)greenhouse\.io$/.test(u.host)) {
    // The EU site is a separate service the US feed doesn't cover.
    if (u.host.includes(".eu.")) return null;
    if (path[0] === "embed") {
      const id = u.searchParams.get("token");
      return id ? { ats: "greenhouse", id, token: u.searchParams.get("for")?.toLowerCase() ?? null } : null;
    }
    const id = path[1] === "jobs" ? path[2] : undefined;
    return id && path[0] && /^\d+$/.test(id) ? { ats: "greenhouse", id, token: path[0].toLowerCase() } : null;
  }
  const embedded = u.searchParams.get("gh_jid");
  if (embedded && /^\d+$/.test(embedded)) return { ats: "greenhouse", id: embedded, token: null };
  if (u.host === "jobs.lever.co" && path[0] && path[1]) return { ats: "lever", id: path[1], token: path[0].toLowerCase() };
  if (u.host === "jobs.ashbyhq.com" && path[0] && path[1]) return { ats: "ashby", id: path[1], token: path[0].toLowerCase() };
  return null;
}

interface SimplifyRow {
  id: string; company_name: string; title: string; url: string; active: boolean; is_visible?: boolean;
  locations?: string[]; terms?: string[]; degrees?: string[]; date_posted?: number;
}

export interface ListResult { postings: Posting[]; boards: Board[]; workdaySites: { site: string; company: string }[] }

export function parseSimplify(source: ListSource, body: string): ListResult {
  const rows = JSON.parse(body) as SimplifyRow[];
  const postings: Posting[] = [];
  const boards = new Map<string, Board>();
  const workday = new Map<string, string>();
  for (const r of rows) {
    const url = safeUrl(r.url ?? "");
    if (!url || !r.title || !r.company_name) continue;
    const ref = postingRef(url);
    const board = ref?.token ? `${ref.ats}:${ref.token}` : null;
    // Closed listings still tell us which companies have a board.
    if (ref?.token) boards.set(board!, { ats: ref.ats, token: ref.token, company: r.company_name.trim() });
    if (!r.active || r.is_visible === false) continue;
    const site = workdaySite(url);
    if (site) workday.set(site, r.company_name.trim());
    postings.push({
      source: source.id, externalId: r.id, identity: ref ? `${ref.ats}:${ref.id}` : workdayIdentity(url), board,
      company: r.company_name.trim(), title: r.title.trim(), url, locations: r.locations ?? [],
      typeHint: source.type, terms: (r.terms ?? []).filter((t) => t !== "N/A"), degrees: r.degrees ?? [],
      description: null, postedAt: r.date_posted ? r.date_posted * 1000 : null,
    });
  }
  return { postings, boards: [...boards.values()], workdaySites: [...workday].map(([site, company]) => ({ site, company })) };
}

/** "https://host/Site" for a Workday job link. */
export function workdaySite(url: string): string | null {
  const m = /^https:\/\/([\w-]+\.wd\d+\.myworkdayjobs\.com)\/(?:[a-z]{2}-[A-Z]{2}\/)?([^/?#]+)\//.exec(url);
  return m ? `https://${m[1]!.toLowerCase()}/${m[2]}` : null;
}

const CELL_LINK = /\*\*\[(.+?)\]\((\S*?)\)\*\*/;

export function parseJobright(source: ListSource, body: string, now: Date): ListResult {
  const postings: Posting[] = [];
  let company = "";
  for (const line of body.split("\n")) {
    if (!line.startsWith("| ")) continue;
    const cells = line.replace(/^\|\s*/, "").replace(/\s*\|\s*$/, "").split(/\s+\|\s+/);
    if (cells.length < 5) continue;
    const link = CELL_LINK.exec(cells.slice(1, -3).join(" | "));
    const url = link && safeUrl(link[2]!);
    if (!link || !url) continue;
    // "↳" means the same company as the row above.
    if (!cells[0]!.startsWith("↳")) company = decodeEntities(CELL_LINK.exec(cells[0]!)?.[1] ?? cells[0]!.replace(/\*/g, ""));
    const id = /\/jobs\/info\/([0-9a-f]+)/.exec(url)?.[1];
    if (!id || !company) continue;
    postings.push({
      source: source.id, externalId: id, identity: null, board: null, company: company.trim(),
      title: decodeEntities(link[1]!).trim(), url: url.split("?")[0]!, locations: [cells.at(-3)!],
      typeHint: source.type, terms: [], degrees: [], description: null, postedAt: monthDay(cells.at(-1)!, now),
    });
  }
  return { postings, boards: [], workdaySites: [] };
}

/** "Dec 26" has no year: it is the most recent such date. */
function monthDay(text: string, now: Date): number | null {
  const t = Date.parse(`${text} ${now.getUTCFullYear()} UTC`);
  if (Number.isNaN(t)) return null;
  return t > Number(now) + 2 * 86_400_000 ? Date.parse(`${text} ${now.getUTCFullYear() - 1} UTC`) : t;
}
