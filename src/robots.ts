/** The rules in a robots.txt that apply to every program ("User-agent: *"). */
function* generalRules(robots: string): Generator<[key: string, value: string]> {
  let applies = false;
  let grouping = false;
  for (const raw of robots.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow|crawl-delay)\s*:\s*(.*?)\s*$/i.exec(raw.replace(/#.*/, ""));
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    if (key === "user-agent") {
      applies = m[2] === "*" || (grouping && applies);
      grouping = true;
      continue;
    }
    grouping = false;
    if (applies && m[2]) yield [key, m[2]];
  }
}

/**
 * Whether a site's robots.txt lets programs open a path. Follows the standard:
 * the longest matching rule wins, "*" matches anything, "$" ends the path, and
 * no matching rule means it's allowed.
 */
export function robotsAllow(robots: string, path: string): boolean {
  let best = { length: -1, allow: true };
  for (const [key, value] of generalRules(robots)) {
    if (key === "crawl-delay") continue;
    const pattern = new RegExp(`^${value.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$(?!$)/g, "\\$")}`);
    const allow = key === "allow";
    if (pattern.test(path) && (value.length > best.length || (value.length === best.length && allow))) best = { length: value.length, allow };
  }
  return best.allow;
}

/** How long the site asks programs to wait between pages, up to a minute. */
export function robotsDelayMs(robots: string): number {
  for (const [key, value] of generalRules(robots)) if (key === "crawl-delay") return Math.min(Math.max(Number(value) || 0, 0), 60) * 1000;
  return 0;
}
