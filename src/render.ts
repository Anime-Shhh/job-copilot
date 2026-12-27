import { chromium } from "playwright-core";
import type { MasterResume } from "./resume.ts";
import type { LetterSettings } from "./documents.ts";

export interface ResumeContent {
  courses: string[];
  skills: { group: string; items: string[] }[];
  entries: { section: "experience" | "projects"; heading: string; group?: string; indent?: [number, number]; optional?: boolean; dates: string | null; bullets: string[] }[];
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Keeps words like "real-time" on one line; split at the hyphen, resume scanners read them as "realtime". */
const whole = (s: string) => esc(s).replace(/[^\s,;()]+[-–][^\s,;()]+/g, (w) => `<span class="w">${w}</span>`);
const page = (title: string, css: string, body: string) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: Letter; margin: 0.5in 0.6in; }
* { box-sizing: border-box; } body { margin: 0; font-family: Calibri, Carlito, Arial, sans-serif; color: #000; font-variant-ligatures: none; }
.w, .contact a { white-space: nowrap; } a { color: inherit; text-decoration: none; } h1 { text-align: center; margin: 0; line-height: 1.15; } .contact { text-align: center; margin: 2px 0 0; }
${css}</style></head><body>${body}</body></html>`;

function contactLine(c: Record<string, string>): string {
  const site = (label: string, v?: string) => (v ? `<b>${label}:</b> <a href="https://${esc(v)}">${esc(v)}</a>` : "");
  return [c.email && `<b>Email:</b> <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`, c.phone && `<b>Phone:</b> ${esc(c.phone)}`, site("LinkedIn", c.linkedin).replace("<a ", `<a class="link" `), site("GitHub", c.github)].filter(Boolean).join(" | ");
}

/** Space around the resume, in points: 0.4 inch. */
const MARGIN = 28.8;

/**
 * Your own resume's layout, measured from its PDF: Calibri with 1.15 spacing, 17 pt name, 14 pt section
 * headings over a 2 pt rule, 12 pt entry headings, 10.5 pt text, and dates in a column of their own. The one change
 * is wider margins: your file's text starts 4.5 pt from the page's edge, so its positions are shifted in by the rest.
 * Nothing is absolutely positioned: that would put the PDF's text in a different order than it reads, and scanners follow it.
 * `gap` is the space before each bullet and entry: 0 to 3 pt, the range your resume uses.
 */
export function resumeHtml(r: MasterResume, x: ResumeContent, gap: number): string {
  const e = r.education;
  const left = 4.5; // where text starts in your resume's PDF
  const row = (kind: string, text: string, side: string) => `<div class="row ${kind}"><span class="main">${text}</span> <span class="side">${side}</span></div>`;
  const section = (s: "experience" | "projects") => x.entries.filter((n) => n.section === s).map((n, i, all) => {
    const [dot, text] = n.indent ?? [13.5, 31.5];
    const group = n.group && all[i - 1]?.group !== n.group ? `<div class="row entry">${esc(n.group)}</div>` : "";
    return `${group}${row(n.group ? "sub" : "entry", esc(n.heading), esc(n.dates ?? ""))}${n.bullets.map((b) => `<p class="b" style="padding-left:${text - left}pt"><span class="dot" style="width:${text - dot}pt;margin-left:${dot - text}pt">● </span>${whole(b)}</p>`).join("")}`;
  }).join("");
  const block = (title: string, body: string) => (body ? `<h2>${title}</h2>${body}` : "");
  return page(`${r.contact.name} – Resume`, `
@page { margin: 0; } body { width: 612pt; font-size: 10.5pt; line-height: 1.404; } #page { padding: ${MARGIN - 10}pt ${MARGIN}pt 0; }
h1 { font-size: 17pt; line-height: 1.404; } .contact { font-size: 9.5pt; margin: 0; white-space: nowrap; } .contact .link { color: #1155cc; text-decoration: underline; }
h2 { font-size: 14pt; line-height: 1.36; text-align: center; margin: 2pt 0 0; border-bottom: 2pt solid #000; } p { margin: 0; }
.row { display: flex; align-items: baseline; font-size: 12pt; font-weight: bold; } .main { width: ${432 - left}pt; flex: none; } .side { white-space: nowrap; } .entry, .sub { margin-top: ${gap}pt; } h2 + .entry { margin-top: 0; } .sub .main { padding-left: ${27 - left}pt; }
.school { font-size: 11.5pt; } .degree { font-size: 10.5pt; font-weight: normal; } .school .main, .degree .main { width: ${396 - left}pt; } .school .side { font-size: 10.5pt; font-weight: normal; }
.b { margin: ${gap}pt 0 0; } .dot { display: inline-block; font-family: Arial, sans-serif; line-height: 1; white-space: pre; }`,
  `<div id="page"><h1>${esc(r.contact.name ?? "")}</h1><p class="contact">${contactLine(r.contact)}</p>
${block("EDUCATION", `${row("school", esc(e.school), `<b>Expected Graduation:</b> ${esc(e.graduation.replace(/^Expected\s*/i, ""))}`)}${row("degree", `<i>${esc(e.resumeDegree ?? e.degree)}</i>`, `<b>GPA:</b> ${esc(e.gpa.split("/")[0]!)}`)}<p><b>Relevant Coursework:</b> ${x.courses.map(esc).join(", ")}</p>`)}
${block("SKILLS", x.skills.map((g) => `<p><b>${esc(g.group)}:</b> ${g.items.map(esc).join(", ")}</p>`).join(""))}
${block("EXPERIENCE", section("experience"))}${block("PROJECTS", section("projects"))}</div>`);
}

export function letterHtml(contact: Record<string, string>, s: LetterSettings, paragraphs: string[], date: Date): string {
  return page(`${contact.name} – Cover Letter`, `@page { margin: 0.9in 1in; } body { font-size: 11pt; line-height: 1.4; } h1 { font-size: 1.5em; } .contact { font-size: 0.8em; margin-bottom: 2em; } p { margin: 0 0 0.9em; } .contact { margin-top: 2px; }`,
    `<h1>${esc(contact.name ?? "")}</h1><p class="contact">${contactLine(contact)}</p>
<p>${date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p><p>${esc(s.greeting)}</p>
${paragraphs.map((p) => `<p>${whole(p)}</p>`).join("\n")}<p>${esc(s.signOff)}</p><p>${esc(contact.name ?? "")}</p>`);
}

export const pageCount = (pdf: Buffer): number => pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)\b/g)?.length ?? 0;

interface Printer { print(html: string): Promise<Buffer>; height(html: string): Promise<number> }
async function withPrinter<T>(work: (p: Printer) => Promise<T>): Promise<T> {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const tab = await (await browser.newContext({ javaScriptEnabled: false, offline: true })).newPage();
    return await work({
      print: async (html) => { await tab.setContent(html); return tab.pdf({ preferCSSPageSize: true, printBackground: true }); },
      /** How far down the page the text reaches, in points. */
      height: async (html) => { await tab.setContent(html); return ((await tab.locator("#page").boundingBox())?.height ?? Infinity) * 0.75; },
    });
  } finally { await browser.close(); }
}
export const toPdf = (html: string): Promise<Buffer> => withPrinter((p) => p.print(html));

/** Where the last line may end, in points. The page is 792 tall. */
const BOTTOM = 792 - MARGIN + 4;

/**
 * Fills exactly one page. `order` lists the bullets from most to least useful for the job. The least useful are cut
 * until the rest fit, shorter ones go back in wherever there's still room, and the space left over is spread out.
 */
export function fitOnePage(r: MasterResume, content: ResumeContent, order: string[]): Promise<{ pdf: Buffer; content: ResumeContent; dropped: string[] }> {
  return withPrinter(async ({ print, height }) => {
    const rank = (b: string) => { const i = order.indexOf(b); return i < 0 ? order.length : i; };
    const out = new Set<string>();
    const shown = (): ResumeContent => ({ ...content, entries: content.entries.map((e) => ({ ...e, bullets: e.bullets.filter((b) => !out.has(b)) })).filter((e) => e.bullets.length) });
    const fits = async (gap: number) => (await height(resumeHtml(r, shown(), gap))) <= BOTTOM;
    // Every job and project from your resume keeps at least one line.
    const spare = () => shown().entries.flatMap((e) => (e.bullets.length > 1 || e.optional ? e.bullets : [])).sort((a, b) => rank(b) - rank(a));
    while (!(await fits(0.4))) {
      const worst = spare()[0];
      if (!worst) throw new Error("The resume couldn't be fitted on one page.");
      out.add(worst);
    }
    for (const b of [...out].sort((a, b) => rank(a) - rank(b))) {
      if (!shown().entries.some((e) => content.entries.find((c) => c.heading === e.heading)!.bullets.includes(b))) continue;
      out.delete(b);
      if (!(await fits(0.4))) out.add(b);
    }
    let gap = 3;
    while (gap > 0.4 && !(await fits(gap))) gap = Math.round((gap - 0.1) * 10) / 10;
    const pdf = await print(resumeHtml(r, shown(), gap));
    if (pageCount(pdf) !== 1) throw new Error("The resume couldn't be fitted on one page.");
    return { pdf, content: shown(), dropped: [...out] };
  });
}
