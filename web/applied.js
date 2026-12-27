import { $, api, el, number } from "./ui.js";

/** Each status, and the group that sets its color: moving forward, decided well, or over. */
const STAGES = {
  applied: ["Applied", ""], assessment: ["Assessment", "active"], interview: ["Interview", "active"],
  offer: ["Offer", "good"], accepted: ["Accepted", "good"], rejected: ["Rejected", "over"], withdrawn: ["Withdrawn", "over"],
};
let timer;
let visible = false;
let last = "";
let sent = [];
let only = "";

export function showApplied(on) {
  visible = on;
  only = "";
  clearTimeout(timer);
  if (on) void tick(true);
}

const day = (t) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric", ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
const say = (text) => { $("#applied-said").textContent = text; };

function row(a) {
  const link = (href, textContent) => el("a", { href, target: "_blank", rel: "noopener noreferrer", textContent });
  const change = async (path, body) => {
    try { await api(`/api/applications/${a.jobId}/${path}`, body); say(""); } catch (err) { say(err.message); }
    await tick(true);
    $(`#stage-${a.jobId}`)?.focus();
  };
  const status = el("select", { id: `stage-${a.jobId}`, ariaLabel: `Status of ${a.title} at ${a.company}`, onchange: () => change("stage", { stage: status.value }) },
    ...Object.entries(STAGES).map(([value, [label]]) => el("option", { value, textContent: label })));
  status.value = a.stage;
  return el("tr", { className: STAGES[a.stage][1] },
    el("td", {}, el("strong", { textContent: a.title }), el("span", { className: "meta", textContent: a.company })),
    el("td", { className: "when", title: new Date(a.submittedAt).toLocaleString(), textContent: day(a.submittedAt) }),
    el("td", {}, status, a.stageAt ? el("div", { className: "muted small", textContent: `since ${day(a.stageAt)}` }) : null),
    el("td", {}, el("div", { className: "links" },
      a.papers.includes("resume") ? link(`/documents/${a.jobId}/resume.pdf`, "Resume") : null,
      a.papers.includes("letter") ? link(`/documents/${a.jobId}/letter.pdf`, "Cover letter") : null,
      a.pictured ? link(`/documents/${a.jobId}/form.png`, "Filled form") : null,
      link(a.url, "Posting"))),
    el("td", {}, el("button", { type: "button", className: "plain", textContent: "Undo", title: "Not really submitted? This moves it back to the Apply tab", ariaLabel: `Undo: ${a.title} at ${a.company} was not submitted`, onclick: () => change("undo", {}) })));
}

function render() {
  const count = (stage) => sent.filter((a) => a.stage === stage).length;
  if (only && !count(only)) only = "";
  const pick = el("select", { ariaLabel: "Show", onchange: () => { only = pick.value; render(); } },
    el("option", { value: "", textContent: `All statuses (${number(sent.length)})` }),
    ...Object.entries(STAGES).filter(([value]) => count(value)).map(([value, [label]]) => el("option", { value, textContent: `${label} (${number(count(value))})` })));
  pick.value = only;
  const shown = sent.filter((a) => !only || a.stage === only).sort((a, b) => b.submittedAt - a.submittedAt);
  $("#applied").replaceChildren(
    el("div", { className: "applied-top" }, el("h2", { textContent: `Applied to ${number(sent.length)} job${sent.length === 1 ? "" : "s"}` }), sent.length ? pick : null, el("p", { id: "applied-said", className: "error", role: "status" })),
    sent.length
      ? el("table", { className: "applied" },
          el("thead", {}, el("tr", {}, ...["Job", "Applied", "Status", "What you sent", ""].map((textContent) => el("th", { scope: "col", textContent })))),
          el("tbody", {}, ...shown.map(row)))
      : el("p", { className: "muted", textContent: "Nothing here yet. When you submit an application, it moves here from the Apply tab." }));
}

async function tick(now = false) {
  clearTimeout(timer);
  try {
    const { applications } = await api("/api/apply");
    const next = applications.filter((a) => a.state === "submitted");
    // Redrawing would close a status menu that's open, so it waits until you've picked.
    const choosing = document.hasFocus() && document.activeElement?.tagName === "SELECT" && $("#applied").contains(document.activeElement);
    const key = JSON.stringify(next);
    if (now || (key !== last && !choosing)) {
      last = key;
      sent = next;
      render();
      $('[data-view="applied"] span').textContent = number(sent.length);
    }
  } catch (err) { if ($("#applied-said")) say(err.message); }
  if (visible) { clearTimeout(timer); timer = setTimeout(tick, 3000); }
}
