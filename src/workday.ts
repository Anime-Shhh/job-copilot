/**
 * Workday applications. Each employer needs its own account, which you sign in to yourself. The form is
 * several pages long, and the button at the bottom turns into Submit on the last one, so it is only ever
 * clicked while it says to continue.
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { Frame, Locator, Page, Response } from "playwright-core";
import { pickOption, type Plan } from "./answers.ts";
import { enrolledIn, MONTHS, type Details } from "./applicant.ts";
import type { Field } from "./forms.ts";
import type { MasterResume } from "./resume.ts";
import { robotsAllow } from "./robots.ts";

export const isWorkday = (url: string): boolean => /^https:\/\/[\w-]+\.wd\d+\.myworkdayjobs\.com\//i.test(url);

/** Straight to the form, past the "autofill or apply manually" choice. */
export function workdayApplyUrl(url: string): string {
  const u = new URL(url);
  return `${u.origin}${u.pathname.replace(/\/+$/, "").replace(/\/apply(?:\/\w+)?$/i, "")}/apply/applyManually`;
}

/** Whether the employer lets programs use this part of its site. Workday ignores capitals in addresses, so this does too. */
export const workdayAllows = (robots: string, url: string): boolean => robotsAllow(robots.toLowerCase(), new URL(url).pathname.toLowerCase());

/**
 * The employer's rules for programs, read in the same window the form will use because Workday turns plain
 * downloads away. Null unless a real rules file came back, so a security check never counts as permission.
 */
export async function readRules(page: Page, origin: string): Promise<string | null> {
  try {
    const res = await page.goto(`${origin}/robots.txt`, { waitUntil: "domcontentloaded", timeout: 20_000 });
    const text = res?.status() === 200 ? await page.locator("body").innerText() : "";
    return /^\s*user-agent\s*:/im.test(text) ? text : null;
  } catch { return null; }
}

export interface Step { kind: "signin" | "form" | "assessment" | "review" | "sent" | "applied" | "loading"; name: string; /** Its place in the application, counted from 1. */ number: number }

const STEP = String.raw`(() => {
  const at = (id) => document.querySelector('[data-automation-id="' + id + '"]');
  const text = document.body ? document.body.innerText : "";
  const bar = at("progressBarActiveStep")?.innerText || "";
  const number = Number((/step\s+(\d+)\s+of/i.exec(bar) || [])[1] || 0);
  const name = bar.replace(/^[\s\S]*?step\s+\d+\s+of\s+\d+/i, "").replace(/\s+/g, " ").trim();
  if (/create account|sign in/i.test(name) || document.querySelector('input[type="password"]') || (!name && (at("signInContent") || at("SignInWithEmailButton") || /\/login\/?$/.test(location.pathname)))) return { kind: "signin", name: name || "Sign in", number };
  if (/you(?:'ve| have) already applied/i.test(text)) return { kind: "applied", name: "", number };
  if (/^review/i.test(name) || at("applyFlowReviewPage")) return { kind: "review", name: name || "Review", number };
  if (/\b(?:assessment|test|quiz)\b/i.test(name)) return { kind: "assessment", name, number };
  if (name) return { kind: at("applyFlowPage")?.querySelector('[data-automation-id^="formField"], input, button[aria-haspopup]') ? "form" : "loading", name, number };
  if (/application (?:has been |was )?submitted|thank you for applying|successfully submitted/i.test(text)) return { kind: "sent", name: "", number };
  return { kind: "loading", name: "", number };
})()`;
export const stepNow = (page: Page): Promise<Step> => page.evaluate(STEP) as Promise<Step>;

/** Waits until the page has finished loading and says where the application is. */
export async function stepOf(page: Page, waitMs = 25_000): Promise<Step> {
  let last: Step = { kind: "loading", name: "", number: 0 };
  for (let t = 0; t < waitMs; t += 300) {
    last = await stepNow(page).catch(() => last);
    if (last.kind !== "loading") {
      await sleep(700);
      last = await stepNow(page).catch(() => last);
      // A page can show for a moment and then go back to grey boxes while its questions load. That isn't a failed page, so the wait goes on.
      if (last.kind !== "loading") return last;
    }
    // Some employers show the choice of how to apply again after signing in.
    const manual = page.locator('a[data-automation-id="applyManually"]:visible');
    if (await manual.count().catch(() => 0)) await manual.first().click().catch(() => {});
    await sleep(300);
  }
  return last;
}

/** Waits until a page has stopped adding questions, since Workday shows the page's name before its contents. */
export async function settle(page: Page, waitMs = 12_000): Promise<void> {
  let last = "";
  for (let t = 0, same = 0; t < waitMs && same < 4; t += 250) {
    await sleep(250);
    const now = String(await page.evaluate(`[document.querySelectorAll('[data-automation-id^="formField"]').length, document.querySelectorAll("input, textarea, button").length, document.body.scrollHeight, document.querySelectorAll('[data-automation-id="loading"], [aria-busy="true"]').length].join()`).catch(() => ""));
    same = now && now === last ? same + 1 : 0;
    last = now;
  }
}

/** Runs inside a Workday page. Lists its questions in the same shape as the other services' forms. */
export const READ_WORKDAY = String.raw`(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const root = document.querySelector('[data-automation-id="applyFlowPage"]') || document.body;
  document.querySelectorAll("[data-jc]").forEach((e) => e.removeAttribute("data-jc"));
  const named = (g) => clean(g.getAttribute("aria-label") || (g.getAttribute("aria-labelledby") || "").split(" ").map((i) => document.getElementById(i)?.innerText).filter(Boolean).join(" "));
  const section = (e) => { for (let g = e.closest('[role="group"]'); g; g = g.parentElement?.closest('[role="group"]')) { const n = named(g); if (/^(?:work experience|education)\b/i.test(n)) return n; } return ""; };
  const own = (x) => clean((x.id && document.querySelector('label[for="' + CSS.escape(x.id) + '"]')?.innerText) || x.closest("label")?.innerText || x.getAttribute("aria-label") || x.value);
  const out = []; let n = 0;
  const add = (els, f) => { const id = "jc" + n++; els.forEach((e) => e.setAttribute("data-jc", id)); const s = section(els[0]); out.push({ id, options: [], value: "", ...f, label: f.label.slice(0, 900), ...(s ? { section: s } : {}) }); };
  for (const b of root.querySelectorAll('[data-automation-id^="formField"]')) {
    if (b.querySelector('[data-automation-id^="formField"]') || !shown(b)) continue;
    const all = (q) => [...b.querySelectorAll(q)].filter((e) => !e.disabled);
    const title = clean((b.querySelector("legend") || b.querySelector("label"))?.innerText);
    const required = /[*✱]/.test(title) || !!b.querySelector('[aria-required="true"], [required]');
    const dates = all('input[data-automation-id^="dateSection"]');
    const radios = all('input[type="radio"]'), boxes = all('input[type="checkbox"]');
    const menu = all('button[aria-haspopup="listbox"]')[0];
    const prompt = all('input[data-uxi-widget-type="selectinput"], input[data-automation-id="searchBox"]')[0];
    const plain = all('textarea, input:not([type="hidden"]):not([type="file"])')[0];
    if (dates.length) add(dates, { kind: "date", widget: "dates", label: title, required, value: dates.every((d) => d.value) ? dates.map((d) => d.value).join("/") : "" });
    else if (radios.length) add(radios, { kind: "radio", label: title, required, options: radios.map(own), value: radios.filter((x) => x.checked).map(own).join("") });
    else if (boxes.length) { const heading = clean(b.querySelector("legend")?.innerText); add(boxes, { kind: "checkboxes", label: heading || own(boxes[0]), required, options: boxes.map(own), value: boxes.filter((x) => x.checked).map(own).join("; ") }); }
    else if (menu) { const v = clean(menu.innerText); add([menu], { kind: "combobox", widget: "menu", label: title, required, value: /^select one/i.test(v) ? "" : v }); }
    else if (prompt) add([prompt], { kind: "combobox", widget: "prompt", label: title, required, value: clean([...b.querySelectorAll('[data-automation-id="selectedItem"]')].map((e) => e.innerText).join("; ")) });
    else if (plain) add([plain], { kind: plain.tagName === "TEXTAREA" ? "longtext" : "text", label: title, required, value: plain.value });
  }
  for (const e of root.querySelectorAll('input[type="file"]')) {
    const g = e.closest('[role="group"]');
    // Among the employer's questions, the text above the box says what goes in it, and it is rarely the resume.
    const asked = /question/i.test(document.querySelector('[data-automation-id="progressBarActiveStep"]')?.innerText || "");
    const q = asked && e.closest('[data-automation-id^="formField"]'), up = q && e.closest("[aria-labelledby]");
    const label = asked ? (up && named(up)) || clean(q && (q.querySelector("legend") || q.querySelector("label"))?.innerText) || "Attachment" : (g && named(g)) || "Resume/CV";
    add([e], { kind: "file", label, required: /[*✱]/.test(asked ? label : g ? g.innerText.slice(0, 200) : ""), value: clean([...(q || g || root).querySelectorAll('[data-automation-id="file-upload-item"]')].map((x) => x.innerText).join(" ; ")) });
  }
  return out;
})()`;

/** An option in an open list. Workday marks answers you have already picked the same way, so those are left out. */
export const OPTION = '[role="option"]:visible:not([data-automation-id="selectedItem"])';

const spaces = (s: string) => s.replace(/\s+/g, " ").trim();

export const isSkills = (f: Field): boolean => f.widget === "prompt" && /^\W*(?:type to add |add |your )?skills\b/i.test(f.label);

/**
 * The skills from your resume that matter for one job, at most ten: first the ones the posting names, then the ones
 * your tailored bullets show, then the top of each list on the tailored resume. Nothing that isn't on your resume.
 */
export function relevantSkills(groups: string[][], posting: string, bullets: string[], most = 10): string[] {
  const all = groups.flatMap((g) => g.flatMap((s) => (s === "C/C++" ? ["C++", "C"] : [s])));
  const named = (text: string, s: string) => new RegExp(`(?<![\\w+#])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w+#])`, s.length < 3 ? "" : "i").test(text);
  const shown = bullets.join("\n");
  const asked = all.filter((s) => named(posting, s));
  const used = all.filter((s) => named(shown, s));
  const top = groups.flatMap((g) => g.slice(0, 3)).filter((s) => all.includes(s));
  const picked = [...new Set([...asked, ...used])];
  return (picked.length >= 5 ? picked : [...new Set([...picked, ...top])]).slice(0, most);
}

/** The same skill in Workday's catalog, which writes some as "Python (Programming Language)". Never a merely similar one. */
export function sameSkill(options: string[], skill: string): string | null {
  const s = skill.toLowerCase();
  const plain = (o: string) => spaces(o).toLowerCase();
  return options.find((o) => plain(o) === s) ?? options.find((o) => plain(o).startsWith(`${s} (`)) ?? null;
}

/** Adds skills one at a time. Any the employer's list doesn't have are left out. */
async function addSkills(frame: Frame, f: Field, skills: string[]): Promise<string | null> {
  const box = frame.locator(`[data-jc="${f.id}"]`);
  const chips = box.locator('xpath=ancestor::*[starts-with(@data-automation-id, "formField")][1]').locator('[data-automation-id="selectedItem"]');
  const choices = frame.locator(OPTION);
  const none = frame.getByText(/^\s*no (?:items|results|matches)\b/i).locator("visible=true");
  const have = async () => (await chips.allInnerTexts()).map(spaces);
  for (const skill of skills) {
    const before = await have();
    if (sameSkill(before, skill)) continue;
    // An answer already in the box lies on top of it, so it is reached by keyboard.
    await box.focus();
    const old = (await choices.allInnerTexts()).join("|");
    await box.fill("");
    await box.pressSequentially(skill, { delay: 20 });
    await box.press("Enter");
    for (let t = 0; t < 4000; t += 150) {
      await sleep(150);
      const now = (await choices.allInnerTexts()).join("|");
      if ((now && now !== old) || (await none.count()) || (await chips.count()) > before.length) break;
    }
    const added = (await have()).filter((c) => !before.includes(c));
    if (added.length) {
      // A single match is picked by itself. One that isn't this skill comes straight out again.
      if (!sameSkill(added, skill)) await chips.last().locator('[data-automation-id="DELETE_charm"]').click({ timeout: 1500 }).catch(() => {});
      continue;
    }
    const all = (await choices.allInnerTexts()).map(spaces);
    const o = sameSkill(all, skill);
    if (o) { await choices.nth(all.indexOf(o)).click(); await sleep(400); }
  }
  await box.fill("").catch(() => {});
  await frame.page().keyboard.press("Escape");
  return (await have()).join("; ") || null;
}

/** A list left open isn't the next question's, or is about to be closed by the click that should open it. */
export async function closeLists(frame: Frame): Promise<void> {
  const open = frame.locator(OPTION);
  if (!(await open.count())) return;
  await frame.page().keyboard.press("Escape");
  for (let t = 0; t < 1500 && (await open.count()); t += 100) await sleep(100);
}

/** Fills the controls only Workday has: its menus, search boxes and split-up dates. Null if nothing fitted. */
export async function fillWidget(frame: Frame, f: Field, use: string[], loose: boolean): Promise<string | null> {
  if (isSkills(f)) return addSkills(frame, f, use);
  const at = frame.locator(`[data-jc="${f.id}"]`);
  if (f.value && f.widget !== "dates" && pickOption([f.value], use, loose)) return f.value;
  if (f.widget === "dates") {
    const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(use[0] ?? "");
    if (!m) return null;
    const boxes = await at.all();
    for (const b of boxes) {
      const part = (await b.getAttribute("data-automation-id")) ?? "";
      const value = /year/i.test(part) ? m[1] : /month/i.test(part) ? m[2] : m[3];
      if (!value) return null;
      const now = await b.inputValue();
      if (now && Number(now) === Number(value)) continue;
      // Workday covers these boxes, so they're reached by keyboard and not by clicking.
      await b.focus();
      for (let i = 0; i < now.length; i++) await b.press("Backspace");
      await b.pressSequentially(value, { delay: 50 });
      await sleep(120);
    }
    return (await Promise.all(boxes.map((b) => b.inputValue()))).every(Boolean) ? use[0]! : null;
  }
  const page = frame.page();
  const anyOpen = frame.locator(OPTION);
  if (f.widget === "menu") await closeLists(frame);
  await frame.locator(OPTION).evaluateAll((es) => es.forEach((e) => (e as unknown as { setAttribute(n: string, v: string): void }).setAttribute("data-jc-old", "")));
  const choices = frame.locator(f.widget === "menu" ? `${OPTION}:not([data-jc-old])` : OPTION);
  const list = async (waitMs: number): Promise<string[]> => {
    for (let t = 0; t < waitMs && !(await choices.count()); t += 150) await sleep(150);
    return (await choices.allInnerTexts()).map(spaces);
  };
  const click = async (all: string[], o: string): Promise<void> => { await choices.nth(all.indexOf(o)).click(); await sleep(350); };
  if (f.widget === "menu") {
    await at.click();
    let all = await list(1500);
    // The click can close a list instead of opening one. With nothing open any more, whatever a second click opens is this question's.
    if (!all.length) {
      if (!(await anyOpen.count())) await frame.locator("[data-jc-old]").evaluateAll((es) => es.forEach((e) => (e as unknown as { removeAttribute(n: string): void }).removeAttribute("data-jc-old")));
      await at.click();
      all = await list(3000);
    }
    const o = pickOption(all.filter((x) => !/^select one/i.test(x)), use, loose);
    if (!o) { await page.keyboard.press("Escape"); return null; }
    await click(all, o);
    return spaces(await at.innerText()) === o ? o : null;
  }
  // A search box: some list everything at once, some only answer a search, and some open a second list.
  const block = at.locator('xpath=ancestor::*[starts-with(@data-automation-id, "formField")][1]');
  const picks = block.locator('[data-automation-id="selectedItem"]');
  const chosen = async () => spaces((await picks.allInnerTexts()).join("; "));
  const none = frame.getByText(/^\s*no (?:items|results|matches)\b/i).locator("visible=true");
  // Every version of a school's name shares its shortest one, so that finds them all in one search.
  const searches = /school|universit|college/i.test(f.label) ? [...use].sort((a, b) => a.length - b.length) : use.slice(0, 6);
  for (const search of ["", ...searches]) {
    if (search || (await picks.count())) await at.focus();
    else await at.click();
    if (search) {
      const before = (await choices.allInnerTexts()).join("|");
      await at.fill("");
      await at.pressSequentially(search, { delay: 20 });
      await at.press("Enter");
      // The old list can stay up for a moment, so this waits for it to change.
      for (let t = 0; t < 3000; t += 150) {
        await sleep(150);
        const now = (await choices.allInnerTexts()).join("|");
        if ((now && now !== before) || (await picks.count()) || (await none.count())) break;
      }
      // With a single match Workday picks it by itself. A wrong one is taken out again.
      const alone = await chosen();
      if (alone) {
        await page.keyboard.press("Escape");
        if (pickOption([alone], use, loose)) return alone;
        await picks.first().locator('[data-automation-id="DELETE_charm"]').click({ timeout: 1500 }).catch(() => {});
        if (await picks.count()) return null;
        continue;
      }
      if (await none.count()) continue;
    }
    let before = "";
    for (let depth = 0; depth < 3; depth++) {
      // A choice can open a second list. The first one goes away a moment before the next has loaded.
      for (let t = 0; depth && t < 6000; t += 150) {
        const now = (await choices.allInnerTexts()).map(spaces).join("|");
        if ((now && now !== before) || (await picks.count())) break;
        await sleep(150);
      }
      const all = await list(search ? 300 : 900);
      if (depth && all.join("|") === before) break;
      before = all.join("|");
      const o = pickOption(all, use, loose) ?? (depth ? pickOption(all, ["Other"], true) : null);
      if (!o) break;
      await click(all, o);
      const got = await chosen();
      if (got) { await page.keyboard.press("Escape"); return got; }
    }
  }
  await page.keyboard.press("Escape");
  return null;
}

/** "June 2026 – Aug. 2026" as year-month pairs. The end is null while it's still going on. */
export function datesOf(dates: string): { from: string | null; to: string | null } {
  const [from = null, to = null] = dates.split(/\s*[–—-]\s*/).map((s) => {
    const year = s.match(/\b20\d\d\b/)?.[0];
    const month = MONTHS.findIndex((m) => s.toLowerCase().startsWith(m)) + 1;
    return year && month ? `${year}-${String(month).padStart(2, "0")}` : null;
  });
  return { from, to };
}

/** The research positions on the resume. Clubs and projects stay on the resume itself, since they aren't jobs. */
export const positions = (r: MasterResume) => r.experience.filter((e) => !e.heading);

/** Takes the file out of an upload box, so the right one can go in. */
export async function emptyUpload(frame: Frame, f: Field): Promise<boolean> {
  const bin = frame.locator(`[data-jc="${f.id}"]`).locator('xpath=ancestor::*[starts-with(@data-automation-id,"formField")][1]').locator('[data-automation-id="delete-file"]');
  if ((await bin.count()) !== 1) return false;
  await bin.click();
  return bin.waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false);
}

/** Opens an empty entry for each position, and one for school. If your account already has entries, only a list this app began is finished. */
export async function addEntries(page: Page, r: MasterResume): Promise<void> {
  for (const [name, count] of [["Work Experience", positions(r).length], ["Education", 1]] as [string, number][]) {
    const entries = page.getByRole("group", { name: new RegExp(`^${name} \\d+$`, "i") });
    const have = await entries.count();
    const listed = await Promise.all(Array.from({ length: have }, (_, i) => entries.nth(i).locator("input").evaluateAll((all) => all.map((e) => (e as unknown as { value: string }).value))));
    if (have && (name === "Education" || !listed.every((values, i) => positions(r)[i] && values.includes(positions(r)[i]!.organization)))) continue;
    for (let i = have; i < count; i++) {
      const add = page.getByRole("group", { name: new RegExp(`^${name}$`, "i") }).getByRole("button", { name: /^Add(?: Another)?$/i }).last();
      // Workday takes the button away for a moment after each entry.
      if (!(await add.waitFor({ timeout: 4000 }).then(() => true, () => false))) break;
      await add.click();
      for (let t = 0; t < 3000 && (await entries.count()) <= i; t += 150) await sleep(150);
    }
  }
}

/** Where work at your own university was, from the school line of the resume ("Rutgers University – New Brunswick, NJ"). */
export function campus(r: MasterResume, organization: string): string | null {
  const m = /^(\w[\w'’]+).*?\s[–—-]\s*([^–—]+,\s*[A-Z]{2})\s*$/.exec(r.education.school);
  return m && new RegExp(`\\b${m[1]}\\b`, "i").test(organization) ? m[2]!.trim() : null;
}
/** Answers for the work and school entries, straight from the resume. Null for a question elsewhere on the form. */
export function entryAnswer(f: Field, r: MasterResume, d: Details, bullets: (i: number) => string[]): Plan {
  const m = /^(work experience|education)\s*(\d+)/i.exec(f.section ?? "");
  if (!m) return null;
  const l = f.label.replace(/[*✱]/g, "").trim();
  const skip: Plan = f.required ? { leave: "Your resume doesn't say" } : { use: [] };
  if (/^work/i.test(m[1]!)) {
    const e = positions(r)[Number(m[2]) - 1];
    if (!e) return { use: [] };
    const { from, to } = datesOf(e.dates ?? "");
    if (/title/i.test(l)) return { use: [e.role] };
    if (/company|employer|organi[sz]ation/i.test(l)) return { use: [e.organization] };
    if (/currently/i.test(l)) return { use: to ? [] : f.options.slice(0, 1) };
    if (/^current (?:role|position|job)/i.test(l)) return to ? { use: [], clear: true } : { use: f.options.slice(0, 1) };
    // Greenhouse has separate boxes for the month and the year.
    const part = /^(start|end)\b.*\b(month|year)$/i.exec(l);
    if (part) {
      const [year, month] = ((/^start/i.test(part[1]!) ? from : to) ?? "").split("-");
      if (/year/i.test(part[2]!)) return year ? { use: [year] } : skip;
      const name = month ? new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" }) : "";
      return name ? { use: [name, name.slice(0, 3), month!] } : skip;
    }
    if (/^(?:from|start)/i.test(l)) return from ? { use: [from] } : skip;
    if (/^(?:to|end)\b/i.test(l)) return to ? { use: [to] } : { use: [] };
    if (f.required && /^(?:job |work )?(?:location|city)\b/i.test(l)) { const at = campus(r, e.organization); return at ? { use: [/^city$/i.test(l) ? at.split(",")[0]! : at] } : skip; }
    if (/description|responsibilit/i.test(l)) return { use: [bullets(Number(m[2]) - 1).map((b) => `• ${b}`).join("\n")] };
    return skip;
  }
  if (Number(m[2]) > 1) return { use: [] };
  const end = r.education.graduation.match(/\b20\d\d\b/)?.[0];
  if (/^(?:from|start|first)/i.test(l)) { const y = enrolledIn(d, "year")?.[0]; return y ? { use: [y] } : { leave: "Add when you started at Rutgers under Your details" }; }
  if (/^(?:to|end|last)\b|graduat/i.test(l)) return end ? { use: [end] } : skip;
  if (/gpa|grade|overall result/i.test(l)) return { use: [r.education.gpa.split("/")[0]!.trim()] };
  if (/field of study|major|discipline/i.test(l)) return { use: ["Electrical and Computer Engineering", "Electrical Engineering", "Computer Engineering", "Electrical and Electronics Engineering", "Electrical", "Engineering"] };
  return /school|universit|college|degree/i.test(l) ? null : skip;
}

/** An application you'd started before can open at Review. This goes back to the employer's questions, so they get checked too. */
export async function backToQuestions(page: Page): Promise<boolean> {
  if (!(await page.locator('[data-automation-id^="progressBar"]').allInnerTexts()).some((s) => /question/i.test(s))) return false;
  for (let i = 0; i < 6; i++) {
    const before = await stepNow(page);
    if (/question/i.test(before.name)) return true;
    const back = page.getByRole("button", { name: /^Back$/ }).last();
    if (!(await back.count())) return false;
    await back.click();
    for (let t = 0; t < 15_000 && (await stepNow(page).catch(() => before)).name === before.name; t += 300) await sleep(300);
    await stepOf(page);
  }
  return false;
}

const CONTINUES = /^\s*(?:save and continue|save & continue|continue|next)\s*$/i;
/** Goes to the next page. Says what Workday objected to if it stays, and never touches a button that says anything else. */
export async function saveAndContinue(page: Page): Promise<{ moved: true } | { moved: false; why: string }> {
  const before = await stepNow(page);
  if (before.kind !== "form") return { moved: false, why: "This isn't a page I can continue from" };
  // The wording is part of what is looked up, so it is checked again at the moment of the click.
  const button = page.locator("button:visible").filter({ hasText: CONTINUES }).last();
  if (!(await button.count())) return { moved: false, why: "I couldn't find Save and Continue" };
  // Some refusals never show up on the page, so what the site answers is kept too.
  const refused: string[] = [];
  const host = new URL(page.url()).host;
  const hear = (r: Response): void => {
    if (r.request().method() === "GET" || r.status() < 400 || new URL(r.url()).host !== host) return;
    const at = refused.push(`${r.status()}`) - 1;
    r.text().then((body) => { const said = [...body.matchAll(/"(?:message|errorMessage|error|title)"\s*:\s*"([^"]{3,200})"/g)].map((m) => m[1]!); refused[at] = `${r.status()} ${[...new Set(said)].join("; ")}`.trim(); }).catch(() => {});
  };
  page.on("response", hear);
  try { return await turned(page, before, button, refused); } finally { page.off("response", hear); }
}

async function turned(page: Page, before: Step, button: Locator, refused: string[]): Promise<{ moved: true } | { moved: false; why: string }> {
  await button.click();
  for (let t = 0; t < 20_000; t += 300) {
    await sleep(300);
    const now = await stepNow(page).catch(() => before);
    if (now.kind !== "loading" && (now.name !== before.name || now.kind !== before.kind)) return { moved: true };
    if (t < 1500) continue;
    const errors = await page.locator('[data-automation-id="errorMessage"]:visible, [data-automation-id="inputAlert"]:visible, [data-automation-id="errorBanner"]:visible, [role="alert"]:visible').allInnerTexts().catch(() => []);
    const said = [...new Set(errors.map(spaces).filter(Boolean))].join("; ").slice(0, 300);
    if (said) return { moved: false, why: said };
  }
  return { moved: false, why: refused.length ? `Workday didn't move on. Their site answered ${[...new Set(refused)].join(", ").slice(0, 240)}` : "Workday didn't move on to the next page" };
}
