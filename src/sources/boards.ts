import type { Board, Posting } from "../types.ts";
import { htmlToText, safeUrl, tidy } from "../text.ts";

export const boardId = (b: Board): string => `${b.ats}:${b.token}`;

export function boardUrl(b: Board): string {
  const t = encodeURIComponent(b.token);
  if (b.ats === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs`;
  if (b.ats === "lever") return `https://api.lever.co/v0/postings/${t}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${t}?includeCompensation=true`;
}

/** Greenhouse's list leaves out descriptions, so matching jobs are read one by one. */
export const greenhouseJobUrl = (token: string, id: string): string =>
  `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs/${encodeURIComponent(id)}`;

const time = (s: string | number | null | undefined): number | null => {
  const t = typeof s === "number" ? s : s ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? null : t;
};

interface GreenhouseJob { id: number; title: string; absolute_url: string; company_name?: string; first_published?: string; updated_at?: string; location?: { name?: string } }
interface LeverJob { id: string; text: string; hostedUrl: string; createdAt?: number; country?: string; categories?: { location?: string; allLocations?: string[]; commitment?: string }; salaryRange?: { min?: number; max?: number; currency?: string; interval?: string } | null; salaryDescriptionPlain?: string; descriptionPlain?: string; additionalPlain?: string; lists?: { text: string; content: string }[] }
interface AshbyPlace { location?: string; address?: { postalAddress?: { addressCountry?: string; addressRegion?: string; addressLocality?: string } } | null }
interface AshbyJob extends AshbyPlace { id: string; title: string; jobUrl: string; publishedAt?: string; isListed?: boolean; isRemote?: boolean; employmentType?: string; secondaryLocations?: AshbyPlace[]; descriptionPlain?: string; compensation?: { compensationTiers?: { components?: AshbyPay[] }[] } | null }

interface AshbyPay { compensationType?: string; interval?: string; currencyCode?: string | null; minValue?: number | null; maxValue?: number | null }

const payLine = (low: number | null | undefined, high: number | null | undefined, per: string | undefined): string | null => {
  const unit = /hour|month|week|year/i.exec(per ?? "")?.[0].toLowerCase();
  const [a, b] = [low ?? high, high ?? low];
  // Some employers type "50 to 90" a year and mean thousands, or mean an hour. Neither is safe to repeat.
  if (unit === "year" && a && a < 1000) return null;
  return unit && a && b ? `Pay range: $${a} to $${b} per ${unit}` : null;
};
/** Lever and Ashby list pay beside a posting's text instead of in it. */
const leverPay = ({ salaryRange: r, salaryDescriptionPlain: said }: LeverJob): string | null => (r?.currency === "USD" ? payLine(r.min, r.max, r.interval) : null) ?? (said?.trim() || null);
const ashbyPay = (j: AshbyJob): string | null => (j.compensation?.compensationTiers ?? []).flatMap((t) => t.components ?? [])
  .filter((c) => c.compensationType === "Salary" && c.currencyCode === "USD").map((c) => payLine(c.minValue, c.maxValue, c.interval)).filter(Boolean).join("\n") || null;

export function parseBoard(b: Board, body: string): Posting[] {
  const data = JSON.parse(body) as unknown;
  const base = { source: b.ats, board: boardId(b), terms: [], degrees: [] };
  const out: Posting[] = [];
  const add = (p: Omit<Posting, "source" | "board" | "terms" | "degrees" | "identity">) => {
    const url = safeUrl(p.url);
    if (url && p.title) out.push({ ...base, ...p, url, title: p.title.trim(), identity: `${b.ats}:${p.externalId}` });
  };

  if (b.ats === "greenhouse") {
    for (const j of (data as { jobs: GreenhouseJob[] }).jobs) {
      add({
        externalId: String(j.id), company: j.company_name?.trim() || b.company, title: j.title, url: j.absolute_url,
        locations: (j.location?.name ?? "").split(/\s*[;|]\s*/).filter(Boolean), typeHint: null, description: null,
        postedAt: time(j.first_published ?? j.updated_at),
      });
    }
  } else if (b.ats === "lever") {
    for (const j of data as LeverJob[]) {
      const places = j.categories?.allLocations?.length ? j.categories.allLocations : [j.categories?.location ?? ""];
      add({
        externalId: j.id, company: b.company, title: j.text, url: j.hostedUrl,
        // Lever's country covers the main location only.
        locations: places.filter(Boolean).map((p, i) => (i === 0 && j.country === "US" && !/united states/i.test(p) ? `${p}, United States` : p)),
        typeHint: /intern/i.test(j.categories?.commitment ?? "") ? "internship" : null, postedAt: time(j.createdAt),
        description: tidy([j.descriptionPlain ?? "", ...(j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`), j.additionalPlain ?? ""].join("\n\n")) || null,
        pay: leverPay(j),
      });
    }
  } else {
    for (const j of (data as { jobs: AshbyJob[] }).jobs) {
      if (j.isListed === false) continue;
      const place = (p: AshbyPlace) => {
        const a = p.address?.postalAddress;
        const named = p.location ?? a?.addressLocality ?? "";
        return a?.addressCountry && !named.includes(a.addressCountry) ? `${named}, ${a.addressCountry}` : named;
      };
      add({
        externalId: j.id, company: b.company, title: j.title, url: j.jobUrl,
        locations: [place(j), ...(j.secondaryLocations ?? []).map(place)].filter(Boolean),
        typeHint: j.employmentType === "Intern" ? "internship" : null, postedAt: time(j.publishedAt),
        description: j.descriptionPlain ? tidy(j.descriptionPlain) : null, pay: ashbyPay(j),
      });
    }
  }
  return out;
}

export function parseGreenhouseJob(body: string): string | null {
  const content = (JSON.parse(body) as { content?: string }).content;
  return content ? htmlToText(content) : null;
}
