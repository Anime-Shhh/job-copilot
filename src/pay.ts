/** What to ask for when a form wants a salary: the posting's own range when it lists one, otherwise the pay you set. */
import type { Details } from "./applicant.ts";
import type { Field } from "./forms.ts";

export interface Pay { low: number; high: number; hourly: boolean }
export interface PayJob { type: string; description: string; pay?: string | null; locations: string[] }

const N = String.raw`(\d[\d,]*(?:\.\d+)?)\s?(k\b)?`;
const PER = String.raw`(?:\s*(?:USD\b|\/\s?[a-z]+(?:-?[a-z]+)?|(?:per|an|a) (?:hour|year|month|week)))?`;
const AMOUNT = new RegExp(String.raw`(?:\$|\bUSD\s?\$?)\s?${N}${PER}(?:\s*(?:-|–|—|to|and|through)\s*(?:\$|USD\s?\$?)?\s?${N})?(?![\d,.]*\s?(?:m|mm|b|bn|million|billion|trillion)\b)`, "gi");
const PAYISH = /salary|\bpay\b|compensation|\bbase\b|\bhour|\/\s?h(?:ou)?r\b|annual|(?:per|a) year|\bUSD\b|\bwages?\b/i;
const EXTRA = /bonus|stipend|sign-?on|reimburs|insurance|funding|raised|gift|relocation|budget|credit|401|revenue|\bARR\b|assets/i;
/** Words right before an amount that make it pay, whatever comes after it ("a base salary of $87,600, a 10% bonus"). */
const LEADS = /(?:salary|\bpay\b|hourly rate|pay rate|compensation|wages?)\b[^.$]{0,35}$/i;

/** How often an amount too small for a year and too big for an hour is paid, in payments a year. */
function paidEvery(text: string): number | null {
  if (/bi-?weekly|every (?:two|2) weeks|semi-?monthly|twice a month/i.test(text)) return 26;
  if (/month/i.test(text)) return 12;
  if (/week/i.test(text)) return 52;
  return null;
}

/** The pay a text lists. Internships look for an hourly figure first, jobs for a yearly one. `converted` means it was worked out from monthly or weekly pay. */
export function listedPay(text: string, internship: boolean): (Pay & { converted?: boolean }) | null {
  const found: (Pay & { range: boolean; converted?: boolean })[] = [];
  const num = (s: string) => Number(s.replace(/,/g, ""));
  for (const m of text.matchAll(AMOUNT)) {
    const range = m[3] !== undefined;
    let low = num(m[1]!) * (m[2] ? 1000 : 1);
    let high = range ? num(m[3]!) * (m[4] ? 1000 : 1) : low;
    if (range && m[4] && !m[2] && low < 1000) low *= 1000;
    const start = m.index;
    const near = (n: number) => text.slice(Math.max(0, start - n), start + m[0].length + n);
    // A bonus mentioned in the sentence before says nothing about this amount.
    const before = text.slice(Math.max(0, start - 40), start).split(/[.;!?]\s|\n/).at(-1)!;
    if (EXTRA.test(before)) continue;
    const leads = LEADS.test(before);
    let hourly = low >= 10 && high <= 200;
    let converted = false;
    if (!hourly && low >= 600 && high < 25_000) {
      const times = paidEvery(near(45));
      if (!times || (!leads && !PAYISH.test(near(60))) || (!leads && EXTRA.test(near(40)))) continue;
      hourly = internship;
      const to = (n: number) => (internship ? Math.round((n * times) / 2080) : Math.round((n * times) / 1000) * 1000);
      [low, high, converted] = [to(low), to(high), true];
      if (internship ? low < 10 || high > 200 : low < 25_000) continue;
    }
    if (low > high || high > low * 3.5 || !(hourly || (low >= 25_000 && high <= 600_000))) continue;
    if (!converted && !leads && ((!range && EXTRA.test(near(40))) || !(PAYISH.test(near(range ? 150 : 40)) || (range && !hourly && /\b(?:level|grade|tier|zone)\b/i.test(near(60)))))) continue;
    found.push({ low, high, hourly, range, ...(converted ? { converted } : {}) });
  }
  found.sort((a, b) => Number(b.hourly === internship) - Number(a.hourly === internship) || Number(a.converted ?? false) - Number(b.converted ?? false) || Number(b.range) - Number(a.range));
  const best = found[0];
  return best ? { low: best.low, high: best.high, hourly: best.hourly, ...(best.converted ? { converted: true } : {}) } : null;
}

const COSTLY = /\bSF\b|San Francisco|Bay Area|San Jose|Palo Alto|Mountain View|Sunnyvale|Santa Clara|Cupertino|Menlo Park|Redwood City|San Mateo|Fremont|Berkeley|Oakland|\bNYC\b|New York City|New York, (?:NY|New York)|Manhattan|Brooklyn|Seattle|Bellevue, W|Redmond, W/i;

function wanted(job: PayJob, d: Details): { pay: Pay; posted: boolean } | string {
  const internship = job.type === "internship";
  const posted = listedPay(`${job.pay ?? ""}\n${job.description}`, internship);
  if (posted) return { pay: { low: posted.low, high: posted.high, hourly: posted.hourly }, posted: !posted.converted };
  const said = d[internship ? "hourly" : "salary"] ?? "";
  const own = listedPay(`pay ${said}`, internship);
  if (!own) return said;
  // The Bay Area, New York City and Seattle pay about a fifth more.
  const costly = job.locations.length > 0 && job.locations.every((l) => COSTLY.test(l));
  const step = own.hourly ? 5 : 5000;
  const raise = (n: number) => (costly ? Math.round((n * 1.2) / step) * step : n);
  return { pay: { ...own, low: raise(own.low), high: raise(own.high) }, posted: false };
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0 })}`;
const words = (p: Pay, posted: boolean) => {
  const amount = `${p.low === p.high ? money(p.low) : `${money(p.low)} to ${money(p.high)}`} ${p.hourly ? "an hour" : "a year"}`;
  return posted ? `In line with your posted ${p.low === p.high ? "pay" : "range"} of ${amount}` : amount;
};

/** Your details with the pay worked out for this job, for questions that take judgment. */
export function withPay(job: PayJob, d: Details): Details {
  const w = wanted(job, d);
  const text = typeof w === "string" ? w : words(w.pay, w.posted);
  return job.type === "internship" ? { ...d, salary: "", hourly: text } : { ...d, salary: text, hourly: "" };
}

const PAY = String.raw`\b(?:salary|compensation|pay|wages?|hourly rate|rate of pay)\b`;
const ASKS = new RegExp(String.raw`${PAY}[^.?]{0,60}\b(?:expect\w*|require\w*|desire\w*|range|target|goals?|looking for|seeking)\b|\b(?:desired|expected|target|minimum|preferred|expect\w*|require\w*)\b[^.?]{0,50}${PAY}|^\W*(?:salary|compensation|hourly rate)\W*$`, "i");
const THEIRS = /\b(?:current|previous|present|last)\b[^.?]{0,20}\b(?:salary|compensation|pay)\b|\b(?:align|acceptable|comfortable|does (?:this|that)|work for you)\b/i;
/** True for a box that wants your number, not a yes or no about theirs, or what you earn now. */
export const asksPay = (f: Field): boolean => (f.kind === "text" || f.kind === "longtext") && ASKS.test(f.label) && !THEIRS.test(f.label);

/** The answer for a pay box, in the unit it asks for, and as a single number when the box only takes digits. */
export function payAnswer(f: Field, job: PayJob, d: Details): string {
  const inLabel = listedPay(`${f.label} ${f.help ?? ""}`, job.type === "internship");
  const w = inLabel ? { pay: inLabel, posted: true } : wanted(job, d);
  if (typeof w === "string") return w;
  let { pay, posted } = w;
  const convert = (by: number, step: number, hourly: boolean): void => {
    const to = (n: number) => Math.round((n * by) / step) * step;
    pay = { low: to(pay.low), high: to(pay.high), hourly };
    posted = false;
  };
  if (!pay.hourly && /hourly|per hour/i.test(f.label)) convert(1 / 2080, 1, true);
  else if (pay.hourly && /annual|yearly|per year/i.test(f.label)) convert(2080, 1000, false);
  if (!f.digits && !/numbers? only|numeric|digits/i.test(`${f.label} ${f.help ?? ""}`)) return words(pay, posted);
  const step = pay.hourly ? 1 : 1000;
  return String(Math.round((pay.low + (pay.high - pay.low) / 4) / step) * step);
}
