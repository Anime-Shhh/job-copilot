import type { Field } from "./forms.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** Facts that application forms ask for and a resume doesn't say. Anything empty is left for you to fill in. */
export interface Question { key: string; label: string; options?: string[]; personal?: boolean; fallback?: string }

const YES_NO = ["Yes", "No"];
const DECLINE = "Decline to answer";
export const QUESTIONS: Question[] = [
  { key: "city", label: "City and state you live in" },
  { key: "address", label: "Street address and ZIP code (city and state are added from above)" },
  { key: "over18", label: "Are you 18 or older?", options: YES_NO },
  { key: "workedBefore", label: "Have you ever worked for a company you're applying to?", options: YES_NO },
  { key: "interviewed", label: "Ever applied or interviewed before at a company you're applying to?", options: YES_NO },
  { key: "relatives", label: "Do you have relatives at a company you're applying to?", options: YES_NO },
  { key: "referred", label: "Were you referred by an employee, or do you know one?", options: YES_NO },
  { key: "clearance", label: "Security clearance", options: ["None", "Secret", "Top Secret", "TS/SCI"] },
  { key: "otherCountry", label: "Citizen, permanent resident or passport holder of any country besides the US?", options: YES_NO, fallback: "No" },
  { key: "restrictions", label: "Bound by a non-compete, NDA or other agreement that limits your work?", options: YES_NO, fallback: "No" },
  { key: "conflicts", label: "Any conflict of interest, such as an outside job, a company board seat or a stake in a competitor?", options: YES_NO, fallback: "No" },
  { key: "government", label: "Ever worked for a government agency or public institution?", options: YES_NO, fallback: "No" },
  { key: "record", label: "Any criminal record, discipline or lawsuits an employer might ask about?", options: YES_NO, fallback: "No" },
  { key: "checks", label: "Willing to take a background check and drug test?", options: YES_NO, fallback: "Yes" },
  { key: "relocate", label: "Willing to relocate and work on site?", options: YES_NO, fallback: "Yes" },
  { key: "start", label: "When can you start?", fallback: "Internships: summer 2027. Full-time: June 2027, after graduating" },
  { key: "salary", label: "Desired yearly pay for jobs (used when the posting doesn't list any)", fallback: "$90,000 to $100,000" },
  { key: "hourly", label: "Desired hourly pay for internships (used when the posting doesn't list any)", fallback: "$20 to $25" },
  { key: "heard", label: "How you heard about jobs", fallback: "Job board" },
  { key: "enrolled", label: "Month and year you started at Rutgers" },
  { key: "license", label: "Do you have a valid driver's license?", options: YES_NO },
  { key: "aiCoding", label: "Your experience with AI coding tools like Claude Code or Cursor, in a sentence or two" },
  { key: "employed", label: "Do you have a paid job right now?", options: ["No", "Part-time", "Full-time"] },
  { key: "fired", label: "Ever been fired or asked to resign?", options: YES_NO },
  { key: "essential", label: "Can you do a job's essential functions, with or without accommodation?", options: YES_NO },
  { key: "sat", label: "SAT score" }, { key: "act", label: "ACT score" },
  { key: "gender", label: "Gender", options: ["Male", "Female", "Non-binary", DECLINE], personal: true },
  { key: "pronouns", label: "Pronouns", options: ["He/Him", "She/Her", "They/Them", DECLINE], personal: true },
  { key: "hispanic", label: "Hispanic or Latino?", options: [...YES_NO, DECLINE], personal: true },
  { key: "race", label: "Race", options: ["Asian", "Black or African American", "White", "American Indian or Alaska Native", "Native Hawaiian or Other Pacific Islander", "Two or More Races", DECLINE], personal: true },
  { key: "veteran", label: "Protected veteran?", options: [...YES_NO, DECLINE], personal: true },
  { key: "disability", label: "Disability?", options: [...YES_NO, DECLINE], personal: true },
  { key: "other", label: "Anything else to use on forms" },
];
export type Details = Record<string, string>;

const STATES = new Map("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming".split("|").map((s) => [s.slice(0, 2), s.slice(3)]));

export interface Home { street: string; town: string; state: string; code: string; zip: string; full: string }
/** Your address in parts and in full, from the two places you typed it. */
export function home(d: Details): Home {
  const [town = "", region = ""] = (d.city ?? "").split(",").map((s) => s.trim());
  const code = STATES.has(region.toUpperCase()) ? region.toUpperCase() : ([...STATES].find(([, name]) => name.toLowerCase() === region.toLowerCase())?.[0] ?? "");
  const state = STATES.get(code) ?? region;
  const typed = (d.address ?? "").trim();
  const zip = typed.match(/\b\d{5}(?:-\d{4})?$/)?.[0] ?? "";
  const lines = (zip ? typed.slice(0, -zip.length) : typed).split(",").map((s) => s.trim()).filter(Boolean);
  // The town and state may already be part of the address you typed.
  const repeats = [town, state, code, `${town} ${state}`, `${town} ${code}`].map((s) => s.toLowerCase());
  const street = lines.filter((s, i) => i === 0 || !repeats.includes(s.toLowerCase())).join(", ");
  const full = street ? [street, town, [code || state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
  return { street, town, state, code, zip, full };
}

/** Fills a "start date" box about your degree from when you started at Rutgers. Null until you've said when. */
export function enrolledIn(d: Details, label: string): string[] | null {
  const said = d.enrolled ?? "";
  if (/year/i.test(label)) { const year = said.match(/\b20\d\d\b/)?.[0]; return year ? [year] : null; }
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const at = names.findIndex((m) => new RegExp(`\\b${m.slice(0, 3)}`, "i").test(said));
  return at < 0 ? null : [names[at]!, names[at]!.slice(0, 3), String(at + 1).padStart(2, "0")];
}

export function loadDetails(path: string): Details {
  const saved = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Details) : {};
  // "Open" was the first version's answer, and it doesn't tell an employer anything.
  if (/^open$/i.test(saved.salary ?? "")) delete saved.salary;
  return Object.fromEntries(QUESTIONS.map((q) => [q.key, saved[q.key] ?? q.fallback ?? ""]));
}

export function saveDetails(path: string, given: Record<string, unknown>): Details {
  const next = loadDetails(path);
  for (const q of QUESTIONS) {
    const v = given[q.key];
    if (typeof v === "string" && (!q.options || !v || q.options.includes(v))) next[q.key] = v.trim().slice(0, 500);
  }
  writeFileSync(path, JSON.stringify(next, null, 2));
  return next;
}

/** The most years of experience the resume's dates can add up to, counting overlapping work once. */
export function yearsShown(all: { dates: string | null }[], now = new Date()): number {
  const months = new Set<number>();
  for (const { dates } of all) {
    const [from, to] = (dates ?? "").split(/\s*[–—-]\s*/).map((s) => {
      const year = Number(s.match(/\b20\d\d\b/)?.[0]), month = MONTHS.findIndex((m) => s.toLowerCase().startsWith(m));
      return /present|current|now/i.test(s) ? now.getFullYear() * 12 + now.getMonth() : year && month >= 0 ? year * 12 + month : null;
    });
    if (from != null) for (let m = from; m <= (to ?? from); m++) months.add(m);
  }
  return months.size / 12;
}
export const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** When you can start, for a box that only takes a date: the first month and year in what you wrote, or June for "summer". */
export function startDate(said: string): string | null {
  const m = said.match(new RegExp(`\\b(${MONTHS.join("|")})[a-z]*\\.? (?:\\d{1,2},? )?(20\\d\\d)\\b`, "i"));
  if (m) return `${m[2]}-${String(MONTHS.indexOf(m[1]!.toLowerCase()) + 1).padStart(2, "0")}-01`;
  const summer = said.match(/\bsummer (?:of )?(20\d\d)\b/i);
  return summer ? `${summer[1]}-06-01` : null;
}

const STARTS = /\b(?:when|what date|how soon)\b[^?]{0,60}\b(?:start|begin|available)\b|^\W*(?:(?:your|earliest|available|preferred|desired|anticipated|expected|potential|possible|target) )*(?:start(?:ing)? date|date (?:available|of availability))\b|\bavailab\w* (?:to|for) (?:start|begin)/i;
const NOT_WORK_START = /\bdate (?:month|year)\b|\b(?:month|year)$|degree|school|universit|college|program|project|interview|\bcall\b|\bchat\b|end date|previous|recent|current(?:ly)? (?:role|job|position|employ)/i;
/** What to say when a form asks when you can start, for this kind of job. Null when the question is about something else, or the job is for another season. */
export function startAnswer(f: Field, job: { type: string; title: string }, d: Details): string | null {
  if (!d.start || f.section || !["text", "longtext", "date"].includes(f.kind) || !STARTS.test(f.label) || NOT_WORK_START.test(f.label) || /\b(?:spring|fall|autumn|winter)\b/i.test(`${job.title} ${f.label}`)) return null;
  const part = d.start.match(job.type === "internship" ? /internships?:\s*([^.;]+)/i : /full[- ]?time:\s*([^.;]+)/i)?.[1] ?? d.start;
  if (f.kind === "date" || /mm.?dd|dd.?mm|yyyy/i.test(`${f.label} ${f.help ?? ""}`)) {
    const day = startDate(part);
    if (!day) return null;
    const [y, m, dd] = day.split("-");
    return f.kind === "date" ? day : `${m}/${dd}/${y}`;
  }
  return part.trim().replace(/^[a-z]/, (c) => c.toUpperCase());
}
