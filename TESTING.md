# Build your own tests

Good tests for this app are about you: the jobs you want, your school, your answers. So none are included, and git ignores the `test/` folder. This is a blank outline to fill in.

1. Create a `test` folder.
2. Copy each block below into the file named above it.
3. Fill in the empty lists. Turn each `test.todo` into a real test when you need it.
4. Run `npm test`.

Use a made-up person in tests, never your real details. If you want to commit your tests, remove `/test/` from `.gitignore`.

## `test/helpers.ts`

Shared pieces the other files use.

```ts
import { fileURLToPath } from "node:url";
import type { Field } from "../src/forms.ts";
import { loadPreferences } from "../src/preferences.ts";
import type { MasterResume } from "../src/resume.ts";
import type { JobFacts } from "../src/types.ts";

export const prefs = loadPreferences(fileURLToPath(new URL("../config/preferences.json", import.meta.url)));
/** A fixed "today", so tests give the same result every day. */
export const NOW = new Date("2027-01-15T12:00:00Z");

/** A job posting. Pass only what the test is about. */
export const facts = (over: Partial<JobFacts>): JobFacts => ({
  company: "Acme", title: "", locations: ["Austin, TX"], typeHint: null, terms: [], degrees: [], description: null, postedAt: Number(NOW) - 86_400_000, ...over,
});

/** A question on a form. */
export const field = (label: string, over: Partial<Field> = {}): Field => ({ id: "x", kind: "text", label, required: true, options: [], value: "", ...over });

/** A made-up applicant. */
export const resume: MasterResume = {
  contact: { name: "Sam Lee", email: "sam@example.com", phone: "555-010-0100", linkedin: "linkedin.com/in/sam", github: "github.com/sam" },
  education: { school: "", degree: "", graduation: "", gpa: "", engineeringCourses: [], mathCourses: [] },
  honors: [], presentations: [], interests: [], skills: {}, experience: [], projects: [],
};
```

## `test/rules.test.ts`

Which jobs are kept, and which are filtered out.

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, matchTitle } from "../src/evaluate.ts";
import { facts, NOW, prefs } from "./helpers.ts";

// The id of a track in config/preferences.json, and titles that belong in it.
const WANTED: Record<string, string[]> = {};
// Titles that should be dropped.
const UNWANTED: string[] = [];
// Descriptions, and the verdict each should get: "yes", "check" or "no".
const POSTINGS: { title: string; description: string; verdict: string }[] = [];

test("titles land in the right track", () => {
  for (const [id, titles] of Object.entries(WANTED)) for (const t of titles) assert.deepEqual(matchTitle(t, prefs), { track: id }, t);
});

test("unwanted titles are dropped", () => {
  for (const t of UNWANTED) assert.ok("rejected" in matchTitle(t, prefs), t);
});

test("postings get the right verdict", () => {
  for (const p of POSTINGS) assert.equal(evaluate(facts(p), prefs, NOW).verdict, p.verdict, p.title);
});

test.todo("a posting that asks for too many years is filtered out, with the reason");
test.todo("jobs outside the places you can work are filtered out");
test.todo("your favorite track ranks first");
```

## `test/answers.test.ts`

What goes on the form. This is the most important file, because a wrong answer here goes to an employer.

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickOption, ruleAnswer } from "../src/answers.ts";
import { field, resume } from "./helpers.ts";

// What you'd save under Your details. The keys are in src/applicant.ts.
const DETAILS: Record<string, string> = {};
// A question, its options, and the one that should be picked.
const CHOICES: { question: string; options: string[]; pick: string }[] = [];
// Questions that must always be left for you.
const YOURS: { question: string; options: string[] }[] = [];

test("questions get the right option", () => {
  for (const c of CHOICES) {
    const plan = ruleAnswer(field(c.question, { kind: "radio", options: c.options }), DETAILS, resume);
    assert.equal(plan && "use" in plan ? pickOption(c.options, plan.use, plan.loose) : null, c.pick, c.question);
  }
});

test("questions only you can answer are left alone", () => {
  for (const y of YOURS) {
    const plan = ruleAnswer(field(y.question, { kind: "radio", options: y.options }), DETAILS, resume);
    assert.ok(plan === null || "leave" in plan, y.question);
  }
});

test.todo("work authorization and sponsorship, asked both ways round");
test.todo("your school and major, as different forms word them");
test.todo("pay: the posted range first, then your own numbers");
test.todo("texts, newsletters and contact about future jobs are declined");
test.todo("personal questions are skipped unless required");
```

## `test/claims.test.ts`

Whether a reworded line still says only what's true.

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { unsupported } from "../src/claims.ts";

// Your original line, and a rewording that says nothing new.
const FINE: { original: string; reworded: string }[] = [];
// Your original line, and a rewording that adds a number, tool or claim.
const INVENTED: { original: string; reworded: string }[] = [];

test("honest rewording is accepted", () => {
  for (const x of FINE) assert.deepEqual(unsupported(x.reworded, x.original), [], x.reworded);
});

test("invented details are caught", () => {
  for (const x of INVENTED) assert.notDeepEqual(unsupported(x.reworded, x.original), [], x.reworded);
});
```

## `test/browser.test.ts`

Filling in forms in Chrome. Copy the parts of a real form that caused trouble into a small practice page, so you never test on an employer's site.

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// The HTML of your practice form.
const PAGE = "<form></form>";

test("the practice form opens", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(PAGE);
  assert.equal(await page.locator("form").count(), 1);
});

test.todo("each kind of box is filled in: text, menus, choices, dates and uploads");
test.todo("the right file goes in each upload box");
test.todo("nothing presses Submit");
test.todo("a page with a question only you can answer stops and waits");
```

For tests that need the LLM, pass a stand-in that returns a fixed answer, so they're free and give the same result each time:

```ts
const ask = async () => ({ data: {}, usage: { inputTokens: 0, cachedTokens: 0, outputTokens: 0, listPriceUsd: 0 } });
```
