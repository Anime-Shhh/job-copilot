import { readFileSync } from "node:fs";

/**
 * How an entry looks on the resume: its heading there, the organization it's grouped under, and where the
 * bullet and its text start, in points from the page's edge. `optional` ones appear only when they fit the job.
 */
interface Look { heading?: string; group?: string; indent?: [number, number]; optional?: boolean }
interface Entry extends Look { dates: string | null; bullets: string[] }
export interface MasterResume {
  contact: Record<string, string>;
  education: { school: string; degree: string; resumeDegree?: string; graduation: string; gpa: string; engineeringCourses: string[]; mathCourses: string[] };
  honors: string[];
  presentations: string[];
  skills: Record<string, string[]>;
  interests: string[];
  experience: (Entry & { organization: string; role: string; topic: string | null })[];
  projects: (Entry & { name: string })[];
}

export const loadResume = (path: string): MasterResume => JSON.parse(readFileSync(path, "utf8")) as MasterResume;

/** The resume as plain text for scoring. Leaves out name and contact details, which scoring doesn't need. */
export function resumeText(r: MasterResume): string {
  const e = r.education;
  const bullets = (x: Entry) => x.bullets.map((b) => `- ${b}`).join("\n");
  return [
    `EDUCATION\n${e.degree}, ${e.school}, ${e.graduation}, GPA ${e.gpa}\nEngineering courses: ${e.engineeringCourses.join(", ")}\nMath courses: ${e.mathCourses.join(", ")}`,
    `SKILLS\n${Object.entries(r.skills).map(([k, v]) => `${k}: ${v.join(", ")}`).join("\n")}`,
    `EXPERIENCE\n${r.experience.map((x) => `${x.role}, ${x.organization} (${x.dates})\n${bullets(x)}`).join("\n")}`,
    `PROJECTS\n${r.projects.map((x) => `${x.name}${x.dates ? ` (${x.dates})` : ""}\n${bullets(x)}`).join("\n")}`,
    `PRESENTATIONS\n${r.presentations.join("\n")}`,
    `HONORS\n${r.honors.join("\n")}`,
    `INTERESTS\n${r.interests.join(", ")}`,
  ].join("\n\n");
}
