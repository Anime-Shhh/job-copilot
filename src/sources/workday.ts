import type { Posting } from "../types.ts";
import { decodeEntities, safeUrl } from "../text.ts";

/**
 * Workday employers publish a job index (sitemap) and say in robots.txt whether
 * programs may read it. Only sites that clearly allow it are read, and only the
 * index: Workday turns programs away from the job pages themselves.
 */
export function sitemapIfAllowed(site: string, robots: string): string | null {
  const { origin, pathname } = new URL(site);
  const prefix = `${pathname}/`;
  let applies = false;
  let grouping = false;
  let allowed = false;
  let sitemap: string | null = null;
  for (const raw of robots.split(/\r?\n/)) {
    const m = /^\s*([\w-]+)\s*:\s*(.*?)\s*$/.exec(raw.replace(/#.*/, ""));
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!;
    if (key === "sitemap") {
      if (value.startsWith(`${origin}${prefix}`)) sitemap = value;
    } else if (key === "user-agent") {
      applies = value === "*" || (grouping && applies);
      grouping = true;
    } else {
      grouping = false;
      if (!applies || !value) continue;
      if (key === "allow" && value === prefix) allowed = true;
      if (key === "disallow" && prefix.startsWith(value.replace(/\*$/, ""))) return null;
    }
  }
  return allowed ? sitemap : null;
}

export function parseSitemap(site: string, company: string, xml: string): Posting[] {
  const out: Posting[] = [];
  for (const m of xml.matchAll(/<loc>\s*([^<]+\/job\/[^<]+?)\s*<\/loc>/g)) {
    const url = safeUrl(decodeEntities(m[1]!));
    if (!url || !url.startsWith(`${site}/`)) continue;
    const parts = new URL(url).pathname.split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    const slug = parts.at(-1)!;
    const at = slug.lastIndexOf("_");
    if (at < 1) continue;
    const words = (s: string) => s.replace(/-+/g, " ").trim();
    const place = parts.at(-3) === "job" ? words(parts.at(-2)!) : "";
    out.push({
      source: "workday", externalId: `${new URL(site).host}/${slug.slice(at + 1)}`, identity: `workday:${new URL(site).host}/${slug.slice(at + 1)}`,
      board: `workday:${site}`, company, title: words(slug.slice(0, at)), url, locations: place ? [place] : [],
      typeHint: null, terms: [], degrees: [], description: null, postedAt: null,
    });
  }
  return out;
}

/** Same id as parseSitemap gives, so a list's Workday link merges with the site's own entry. */
export function workdayIdentity(url: string): string | null {
  const m = /^https:\/\/([\w-]+\.wd\d+\.myworkdayjobs\.com)\/.*\/job\/.*_([\w-]+)(?:\/apply)?\/?(?:[?#].*)?$/i.exec(url);
  return m ? `workday:${m[1]!.toLowerCase()}/${m[2]}` : null;
}
