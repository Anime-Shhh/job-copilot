import { isUS } from "./location.ts";

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", hellip: "…", middot: "·", reg: "®", trade: "™",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return NAMED[code.toLowerCase()] ?? whole;
    const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });
}

/** Turns posting HTML (which some boards escape twice) into plain text with line breaks. */
export function htmlToText(html: string): string {
  let s = html;
  if (!/<[a-z]/i.test(s) && /&lt;[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/ul|\/ol|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return tidy(decodeEntities(s));
}

export function tidy(s: string): string {
  return s
    .replace(/[\u00a0\t ]+/g, " ")
    .replace(/ ?\r?\n ?/g, "\n")
    .replace(/•\s*\n+/g, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const COMPANY_SUFFIX = /\b(incorporated|inc|llc|ltd|limited|corporation|corp|company|co|plc|gmbh|holdings|group|technologies|technology|careers)\b/g;

export function companyKey(name: string): string {
  const base = name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ");
  const short = base.replace(COMPANY_SUFFIX, " ").replace(/\s+/g, "");
  return short || base.replace(/\s+/g, "");
}

export function titleKey(title: string): string {
  return title.toLowerCase().replace(/\+\+/g, "pp").replace(/[^a-z0-9]+/g, " ").trim();
}

export function jobKey(company: string, title: string): string {
  return `${companyKey(company)}|${titleKey(withoutPlace(title))}`;
}

/** Some companies post one job per city: "Engineer - Bend, OR" and "Engineer - Reston, VA" are the same job. */
export function withoutPlace(title: string): string {
  const m = /^(.{6,}?)(?:\s+[-–—|]\s+([^-–—|]+)|\s*\(([^()]+)\))$/.exec(title.trim());
  const tail = m?.[2] ?? m?.[3];
  // Only a tail that reads as a place is dropped, never a team or a season.
  return m && tail && tail.length <= 40 && isUS(tail) !== null ? m[1]!.trim() : title.trim();
}

/** Only http(s) links are ever stored or shown. */
export function safeUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}
