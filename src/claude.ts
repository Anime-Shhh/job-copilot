import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

export interface ClaudeRequest {
  system: string; prompt: string; schema: object; model: string; effort: string;
  /** Called with the answer so far, as unfinished JSON, while Claude is writing it. */
  onPartial?: (json: string) => void;
}
export interface ClaudeUsage { inputTokens: number; cachedTokens: number; outputTokens: number; listPriceUsd: number }
export type AskClaude = (r: ClaudeRequest) => Promise<{ data: unknown; usage: ClaudeUsage }>;
/** How much of the plan's limits is used, from 0 to 1, as Claude last reported it. */
export interface PlanUsage { fiveHour: number | null; week: number | null; resetsAt: number | null }
/** Claude won't take more work for now, so there is no point sending the rest. */
export class ClaudeUnavailable extends Error {
  /** When the limit resets, if that is the reason. */
  readonly until: number | null;
  constructor(message: string, until: number | null = null) { super(message); this.until = until; }
}

const TIMEOUT_MS = 5 * 60_000;

interface Result { is_error?: boolean; result?: string; structured_output?: unknown; total_cost_usd?: number; usage?: Record<string, number> }

/** Follows Claude Code's line-by-line output: the answer as it's written, plan usage, and the result. */
export function createStreamReader(plan: PlanUsage, onPartial?: (json: string) => void) {
  let rest = "";
  let partial = "";
  let result: Result | null = null;
  const line = (text: string) => {
    let j: { type?: string; event?: { type?: string; delta?: { type?: string; partial_json?: string } }; rate_limit_info?: { unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number }> } } & Result;
    try { j = JSON.parse(text); } catch { return; }
    if (j.type === "stream_event") {
      if (j.event?.type === "content_block_start") partial = "";
      if (j.event?.delta?.type === "input_json_delta") onPartial?.((partial += j.event.delta.partial_json ?? ""));
    } else if (j.type === "rate_limit_event") {
      const w = j.rate_limit_info?.unifiedWindows;
      plan.fiveHour = w?.five_hour?.utilization ?? plan.fiveHour;
      plan.week = w?.seven_day?.utilization ?? plan.week;
      if (w?.five_hour?.resetsAt) plan.resetsAt = w.five_hour.resetsAt * 1000;
    } else if (j.type === "result") result = j;
  };
  return {
    push(chunk: string) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop()!;
      lines.forEach(line);
    },
    end(): Result | null { line(rest); return result; },
  };
}

/**
 * Asks Claude through the Claude Code app on this PC, using its claude.ai sign-in.
 * All tools and customizations are off, so text inside a job posting can only
 * affect the answer, never this computer. Stops short of the plan's 5-hour limit
 * so there is some left for you.
 */
export function createClaude(emptyDir: string, pauseAt: () => number = () => 1): { ask: AskClaude; plan: PlanUsage } {
  mkdirSync(emptyDir, { recursive: true });
  const plan: PlanUsage = { fiveHour: null, week: null, resetsAt: null };
  // An API key in the environment would be billed separately, so it is never passed on.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_|ANTHROPIC_)/.test(k)));
  const ask: AskClaude = (r) => new Promise((resolve, reject) => {
    if (plan.fiveHour !== null && plan.resetsAt !== null && Date.now() < plan.resetsAt && plan.fiveHour >= pauseAt()) {
      return reject(new ClaudeUnavailable(`Paused at ${Math.round(plan.fiveHour * 100)}% of your plan's 5-hour limit`, plan.resetsAt));
    }
    const child = spawn("claude", [
      "-p", "--model", r.model, "--effort", r.effort, "--tools", "", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--no-chrome",
      "--system-prompt", r.system, "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--json-schema", JSON.stringify(r.schema),
    ], { cwd: emptyDir, env, windowsHide: true, timeout: TIMEOUT_MS });
    const reader = createStreamReader(plan, r.onPartial);
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => reader.push(d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new ClaudeUnavailable("Claude Code isn't installed or isn't on the PATH") : e));
    child.on("close", () => {
      const j = reader.end();
      if (!j) return reject(new Error(`Claude gave no answer: ${err.trim().slice(0, 200)}`));
      if (j.is_error) {
        const why = (j.result ?? "unknown error").slice(0, 200);
        return reject(/limit|log ?in|auth|credit/i.test(why) ? new ClaudeUnavailable(why, /limit/i.test(why) ? plan.resetsAt : null) : new Error(why));
      }
      if (!j.structured_output) return reject(new Error("Claude's answer didn't have the expected form"));
      const u = j.usage ?? {};
      resolve({ data: j.structured_output, usage: {
        inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cachedTokens: u.cache_read_input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0, listPriceUsd: j.total_cost_usd ?? 0 } });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(r.prompt);
  });
  return { ask, plan };
}

const unquote = (s: string): string => {
  for (let cut = s; ; cut = cut.slice(0, -1)) { try { return JSON.parse(`"${cut}"`) as string; } catch { if (!cut) return ""; } }
};
/** The pieces of text in an unfinished JSON answer, in order, with the id each belongs to when it has one. */
export function partialTexts(json: string): { id: string | null; text: string }[] {
  const out: { id: string | null; text: string }[] = [];
  let id: string | null = null;
  for (const m of json.matchAll(/"(id|text)"\s*:\s*"((?:[^"\\]|\\.)*)/g)) {
    if (m[1] === "id") id = unquote(m[2]!);
    else out.push({ id, text: unquote(m[2]!) });
  }
  if (out.length || id) return out;
  const list = /"paragraphs"\s*:\s*\[([\s\S]*)/.exec(json)?.[1] ?? "";
  return [...list.matchAll(/"((?:[^"\\]|\\.)*)(?:"|$)/g)].map((m) => ({ id: null, text: unquote(m[1]!) }));
}
