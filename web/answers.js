import { $, api, el } from "./ui.js";

/** Every question on a form with the answer that went in, for finishing it in your normal browser. */
export async function showAnswers(a, submitted) {
  const { fields } = await api(`/api/applications/${a.jobId}/answers`);
  const box = $("#answers");
  const file = (kind, textContent) => (a.papers.includes(kind) ? el("a", { href: `/documents/${a.jobId}/${kind}.pdf`, download: "", textContent }) : null);
  box.replaceChildren(
    el("header", {},
      el("h2", { id: "answers-title", textContent: a.title }), el("p", { className: "meta", textContent: a.company }),
      el("p", { className: "muted", textContent: "To finish this one in your normal browser: open the form, upload the files, then copy each answer across. Pick menu and yes or no answers by hand." }),
      el("div", { className: "actions" },
        el("a", { className: "primary", href: a.url, target: "_blank", rel: "noopener noreferrer", textContent: "Open the form" }), file("resume", "Download resume"), file("letter", "Download cover letter"),
        el("button", { type: "button", textContent: "I submitted it", onclick: () => { box.close(); void submitted(); } }), el("button", { type: "button", textContent: "Close", onclick: () => box.close() }))),
    el("ul", {}, ...fields.map(row)));
  box.showModal();
  box.scrollTop = 0;
}

function row(f) {
  const copy = async (e) => {
    const button = e.currentTarget;
    try { await navigator.clipboard.writeText(f.answer); button.textContent = "Copied"; button.className = "done"; } catch { button.textContent = "Can't copy"; }
  };
  const upload = /\.pdf$/i.test(f.answer);
  return el("li", {}, el("span", { className: "question", title: f.label, textContent: f.label }),
    el("span", { className: f.yours ? "answer yours" : "answer", textContent: f.yours ? "Left for you" : f.answer }),
    f.yours ? null : upload ? el("span", { className: "muted", textContent: "Upload" }) : el("button", { type: "button", ariaLabel: `Copy the answer to ${f.label.slice(0, 80)}`, textContent: "Copy", onclick: copy }));
}
