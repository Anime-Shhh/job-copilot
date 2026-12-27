/** Checks that reworded text says nothing the original didn't. */

/** Different names for the same thing: when the left side is in the original, the right side may be used too. */
const SAME: [RegExp, string][] = [
  [/retrieval-augmented generation|\brag\b/i, "Retrieval-Augmented Generation RAG"],
  [/random forest|\bcnn\b|\blstm\b|regression|gradient boosting|classifier/i, "machine learning ML"],
  [/gridsearchcv|groupkfold/i, "scikit-learn"],
  [/\bcnn\b/i, "convolutional neural network"], [/\blstm\b/i, "long short-term memory"], [/\bcnn\b|\blstm\b/i, "deep learning"],
  [/\bllm\b|openai/i, "large language model LLM LLMs"], [/\biot\b/i, "Internet of Things"], [/\bnlp\b/i, "natural language processing"],
  [/u\.s\. dot\b/i, "Department of Transportation"], [/r²/i, "R2 R-squared"], [/pcap/i, "packet"], [/\bnyc\b/i, "New York City"], [/electrical (?:and|&) computer engineering/i, "ECE"], [/\b(?:system)?verilog\b|\bvhdl\b/i, "HDL HDLs hardware description language"], [/\bvice president\b/i, "VP"], [/\bkicad\b|\baltium\b|printed circuit/i, "PCB PCBs printed circuit board boards"], [/\bwinlab\b/i, "Wireless Information Network Laboratory Lab"],
];
/** Words that make work sound bigger or different than it was. */
const LOADED = /\b(production|customers?|clients?|users?|industry|industrial|published|patent\w*|commercial\w*|enterprise|real-time|scalab\w+|large-scale|expert\w*|state-of-the-art|novel|deployed|managed|mentored|supervised|spearheaded|firmware|cloud|optimized|automated|certified|professional\w*)\b/gi;
const NUMBER_WORDS: Record<string, string> = { two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12" };

const numbers = (s: string) => [...s.toLowerCase().replace(/\b[a-z]+\b/g, (w) => NUMBER_WORDS[w] ?? w).matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, ""));
const stem = (w: string) => w.toLowerCase().replace(/'s$/, "").replace(/(?<=\w{3})s$/, "");
const words = (s: string) => s.split(/[^A-Za-z0-9+#.²']+/).map((w) => w.replace(/^[.']+|[.']+$/g, "")).filter(Boolean);

/** Names and technical terms: anything with a capital, digit or symbol that isn't just the start of a sentence. */
function names(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?:])\s+/)) {
    words(sentence).forEach((w, i) => {
      if (/^\d/.test(w) || w === "I" || /^I'/.test(w)) return;
      if (/[A-Z0-9+#].*[A-Z0-9+#]|^[a-z]+[A-Z0-9+#]/.test(w) || (i > 0 && /^[A-Z]/.test(w))) out.push(w);
    });
  }
  return out;
}

/** What `text` says that `source` doesn't. Empty means it checks out. `terms` are extra phrases to look for, such as skills. */
export function unsupported(text: string, source: string, terms: string[] = []): string[] {
  const from = `${source} ${SAME.filter(([re]) => re.test(source)).map(([, s]) => s).join(" ")}`;
  const have = new Set(words(from).flatMap((w) => [w, ...w.split(".")]).map(stem));
  const haveNumbers = new Set(numbers(from));
  const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ")} `;
  const found = [
    ...numbers(text).filter((n) => !haveNumbers.has(n)),
    ...names(text).filter((w) => !have.has(stem(w))),
    ...[...text.matchAll(LOADED)].map((m) => m[0]).filter((w) => !have.has(stem(w)) && !plain(from).includes(plain(w))),
    ...terms.filter((t) => plain(text).includes(plain(t)) && !plain(from).includes(plain(t))),
  ];
  return [...new Set(found)];
}
