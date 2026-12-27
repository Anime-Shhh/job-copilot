import { $, ago, api, el, number } from "./ui.js";
import { showAnswers } from "./answers.js";

let timer;
let visible = false;
let built = false;
let lastList = "";
let wasBusy = false;
const percent = (n) => (n == null ? "not known yet" : `${Math.round(n * 100)}%`);
const fail = (err) => { $("#apply-note").textContent = err.message; };

export async function applyToJob(jobId) { await api("/api/apply/start", { jobId }); }

export function showApply(on) {
  visible = on;
  clearTimeout(timer);
  if (on) void tick();
}

function build(s) {
  const field = (q) => {
    const input = q.options ? el("select", { name: q.key }, el("option", { value: "", textContent: "Leave blank" }), ...q.options.map((o) => el("option", { value: o, textContent: o }))) : el("input", { name: q.key, type: "text", autocomplete: "off" });
    input.value = s.details[q.key];
    return el("label", {}, q.label, input);
  };
  const form = el("form", { onsubmit: async (e) => { e.preventDefault(); try { await api("/api/apply/details", Object.fromEntries(new FormData(form))); $("#details-saved").textContent = "Saved. The next form will use these."; } catch (err) { fail(err); } } },
    el("p", { className: "muted", textContent: "Forms ask for these and your resume doesn't say. They're saved on this PC. Your address and the personal questions (gender to disability) only go into forms, never to Claude. Personal questions are skipped unless a form requires them, and then it declines if you left yours blank." }),
    el("div", { className: "details-form" }, ...s.questions.map(field)),
    el("button", { type: "submit", className: "primary", textContent: "Save details" }), " ", el("span", { id: "details-saved", className: "muted", role: "status" }));
  const secret = el("input", { name: "password", type: "password", autocomplete: "new-password", required: true });
  const said = el("span", { className: "muted", role: "status", textContent: s.account.password ? "A password is saved." : "No password saved yet." });
  const tell = (text) => { said.textContent = text; };
  const savePassword = (password, text) => api("/api/apply/password", { password }).then(() => { secret.value = ""; tell(text); }, (err) => tell(err.message));
  const account = el("form", { onsubmit: (e) => { e.preventDefault(); void savePassword(secret.value, "Saved. New Workday accounts will use it."); } },
    el("p", { className: "muted", textContent: `Used to sign in to Workday employers, or create the account, as ${s.account.email}. Windows encrypts it for your login on this PC. It only goes into Workday sign-in forms, never to Claude.` }),
    el("div", { className: "details-form" }, el("label", {}, "Workday password", secret)),
    el("button", { type: "submit", className: "primary", textContent: "Save password" }), " ", el("button", { type: "button", textContent: "Forget it", onclick: () => savePassword("", "Forgotten.") }), " ",
    el("button", { type: "button", textContent: "Connect Gmail", onclick: () => api("/api/apply/gmail", {}).then(() => tell("Sign in to Gmail in the window that opened, then close that window."), (err) => tell(err.message)) }), " ", said,
    el("p", { className: "muted", textContent: "Connect Gmail opens the app's own Chrome so you can sign in there once. After that, the app searches it for Workday's verification emails and opens the link in them. It doesn't open other mail." }));
  const sheet = (id, title) => el("section", { className: "sheet", id }, el("h3", { textContent: title }), el("div"));
  $("#apply").replaceChildren(
    el("div", { className: "now" }, el("div", {}, el("h2", { id: "apply-job" }), el("p", { id: "apply-step", role: "status" }), el("p", { id: "apply-note", className: "error" }), el("p", { id: "apply-plan", className: "muted" })),
      el("button", { id: "apply-start", type: "button", className: "primary", onclick: () => api("/api/apply/start", {}).then(tick, fail) }), el("button", { id: "apply-stop", type: "button", textContent: "Stop", onclick: () => api("/api/apply/stop", {}).then(tick, fail) })),
    el("details", { open: !s.details.city }, el("summary", { textContent: "Your details" }), form),
    el("details", { open: !s.account.password }, el("summary", { textContent: "Workday account" }), account),
    el("div", { className: "sheets" }, sheet("live-resume", "Resume"), sheet("live-letter", "Cover letter"), sheet("live-form", "Application form")),
    el("div", { id: "applications" }));
  built = true;
}

/** Replaces a sheet's contents and follows the writing, unless you've scrolled up to read. */
function fillSheet(id, nodes, empty) {
  const box = $(`#${id}`);
  const following = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.querySelector("div").replaceChildren(...(nodes.length ? nodes : [el("p", { className: "muted", textContent: empty })]));
  if (following) box.scrollTop = box.scrollHeight;
}

function row(a) {
  const act = (path, body = {}) => () => api(path, body).then(tick, fail);
  const pdf = (kind, label) => el("a", { href: `/documents/${a.jobId}/${kind}.pdf`, target: "_blank", rel: "noopener", textContent: label });
  return el("li", {}, el("strong", { textContent: a.title }), el("span", { className: "meta", textContent: `${a.company} · ${ago(a.updatedAt)}` }),
    a.note ? el("p", { className: "muted", textContent: a.note }) : null,
    a.state === "ready" && a.needs.length ? el("div", {}, el("p", { className: "yours", textContent: `Needs you (${a.needs.length})` }), el("ul", {}, ...a.needs.map((n) => el("li", {}, n.label, el("span", { className: "muted", textContent: ` ${n.why}` }))))) : null,
    el("div", { className: "actions" },
      (a.state === "ready" || a.state === "signin") && a.open ? el("button", { type: "button", className: "primary", textContent: a.state === "signin" ? "Show the sign-in page" : "Show the form", onclick: act(`/api/applications/${a.jobId}/show`) }) : null,
      !a.open ? el("button", { type: "button", textContent: a.state === "failed" ? "Try again" : "Open and fill again", onclick: act("/api/apply/start", { jobId: a.jobId }) }) : null,
      a.answered && a.state !== "skipped" ? el("button", { type: "button", textContent: "Copy answers", onclick: () => showAnswers(a, act(`/api/applications/${a.jobId}/submitted`)).catch(fail) }) : null,
      a.state !== "skipped" ? el("button", { type: "button", textContent: "I submitted it", onclick: act(`/api/applications/${a.jobId}/submitted`) }) : null,
      a.state === "ready" || a.state === "signin" ? el("button", { type: "button", textContent: "Skip", onclick: act(`/api/applications/${a.jobId}/skipped`) }) : null,
      a.state !== "failed" && a.state !== "signin" ? el("a", { href: `/documents/${a.jobId}/form.png`, target: "_blank", rel: "noopener", textContent: "Filled form" }) : null, a.state !== "failed" && a.state !== "signin" ? pdf("resume", "Resume") : null, a.state !== "failed" && a.state !== "signin" ? pdf("letter", "Cover letter") : null,
      el("a", { href: a.url, target: "_blank", rel: "noopener noreferrer", textContent: "Posting" })));
}

async function tick() {
  clearTimeout(timer);
  let busy = false;
  try {
    const s = await api("/api/apply");
    if (!built) build(s);
    const { live } = s;
    busy = live.running;
    if (busy && !wasBusy) $("#apply details").open = false; // makes room to watch
    wasBusy = busy;
    $("#apply-job").textContent = live.job ? `${live.job.title} · ${live.job.company}` : "Go through every posting";
    $("#apply-step").textContent = live.step ? live.step + (live.waitingUntil ? ` at ${new Date(live.waitingUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "") : "For each one, best first: write a resume and cover letter, then fill in the form in Chrome. You press Submit, and it moves to the Applied tab.";
    $("#apply-note").textContent = live.note;
    $("#apply-plan").textContent = `Claude plan used: ${percent(s.plan.fiveHour)} of the 5-hour limit, ${percent(s.plan.week)} of the week · ${number(s.remaining)} postings to go`;
    $("#apply-start").hidden = busy;
    $("#apply-stop").hidden = !busy;
    $("#apply-start").textContent = live.job ? "Continue" : "Start applying";
    fillSheet("live-resume", live.resume.flatMap((e) => [el("strong", { textContent: e.heading }), el("ul", {}, ...e.lines.map((l) => el("li", { textContent: l })))]), "Appears here as it's written.");
    fillSheet("live-letter", live.letter.map((p) => el("p", { textContent: p })), "Appears here as it's written.");
    fillSheet("live-form", live.fields.length ? [el("dl", {}, ...live.fields.flatMap((f) => [el("dt", { textContent: f.label }), el("dd", { className: f.yours ? "yours" : "", textContent: f.yours ? "Left for you" : f.answer })]))] : [], "Answers appear here as they go into the form.");
    const list = JSON.stringify(s.applications);
    if (list !== lastList) {
      lastList = list;
      const group = (title, state) => { const items = s.applications.filter((a) => a.state === state); return items.length ? [el("h2", { textContent: `${title} (${items.length})` }), el("ul", { className: "applications" }, ...items.map(row))] : []; };
      $("#applications").replaceChildren(...group("Sign in to carry on", "signin"), ...group("Ready for you to check and submit", "ready"), ...group("Couldn't prepare", "failed"), ...group("Skipped", "skipped"));
      document.querySelector('[data-view="apply"] span').textContent = number(s.applications.filter((a) => a.state === "ready").length);
      document.querySelector('[data-view="applied"] span').textContent = number(s.applications.filter((a) => a.state === "submitted").length);
    }
  } catch (err) { if (built) fail(err); }
  if (visible) timer = setTimeout(tick, busy ? 500 : 3000);
}
