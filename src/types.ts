export type JobType = "new_grad" | "internship" | "entry";
export type Verdict = "yes" | "check" | "no";
export type Ats = "greenhouse" | "lever" | "ashby";

/** One posting as a source describes it, before it is merged with the same job elsewhere. */
export interface Posting {
  source: string;
  externalId: string;
  /** Shared across sources when both point at the same posting, e.g. "greenhouse:123". */
  identity: string | null;
  /** Company board the posting lives on, e.g. "greenhouse:appian". */
  board: string | null;
  company: string;
  title: string;
  url: string;
  locations: string[];
  typeHint: JobType | null;
  terms: string[];
  degrees: string[];
  description: string | null;
  /** Pay the board lists outside the description. */
  pay?: string | null;
  postedAt: number | null;
}

/** What is known about a job once its postings are merged. */
export interface JobFacts {
  company: string;
  title: string;
  locations: string[];
  typeHint: JobType | null;
  terms: string[];
  degrees: string[];
  description: string | null;
  postedAt: number | null;
}

export interface Evaluation {
  track: string;
  type: JobType;
  verdict: Verdict;
  notes: string[];
  score: number;
}

export interface Board {
  ats: Ats;
  token: string;
  company: string;
}
