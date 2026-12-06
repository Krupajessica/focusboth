import type { LifeData } from "./life";
import type { SponsorSignal } from "./sponsorship";

export type VisaProfile = {
  studentName: string;
  visaStatus: "F-1 OPT" | "F-1 STEM OPT";
  programEndDate: string;
  eadStartDate: string;
  eadEndDate: string;
  unemploymentDaysUsed: number;
  nextReportingDate: string;
};

export type JobStatus = "Saved" | "Applied" | "Interview" | "Offer" | "Rejected";
export type WorkType = "Full-time" | "Internship";

export type Job = {
  id: string;
  company: string;
  role: string;
  location: string;
  workType: WorkType;
  status: JobStatus;
  appliedDate: string;
  startDate: string;
  sponsorScore: number;
  resumeFit: number;
  lcaFilings: number;
  /** "dol" when sponsorScore came from the DOL model, "manual" when the student typed it. */
  sponsorSource?: "dol" | "manual";
  /** Direct job posting / application form, if known. */
  applyUrl: string;
  /** Company careers or openings list. Used when no posting URL exists. */
  openingsUrl: string;
};

/** A live posting from a public company job board. */
export type Opening = {
  id: string;
  board: string;
  boardJobId: string;
  company: string;
  role: string;
  location: string;
  workType: WorkType;
  postedAt: string;
  applyUrl: string;
  openingsUrl: string;
  /** Which job-board system the posting came from. */
  ats?: "greenhouse" | "lever" | "ashby" | "web";
  /** Pay published with the listing itself. Absent for Greenhouse, where it is read from the posting body on demand. */
  pay?: SalaryRange | null;
  /** For wider-web results: the job site the listing was found on. */
  via?: string;
  /** Seniority read from the job title (rule-based, not employer data). */
  level?: string;
  /** Kind of work read from the job title (rule-based, not employer data). */
  jobFunction?: string;
  /** Years of experience the posting asks for, when it states one. Absent until the posting text has been read. */
  years?: number | null;
  /** True when the employer could not be tied to any name in the DOL data, so no H-1B record is shown. */
  unmatched?: boolean;
  /** Employer-level DOL LCA record + model probability. null = no H-1B filings found. */
  sponsor: SponsorSignal | null;
  /** A legal name in the DOL data that may be this employer. A suggestion to confirm, never treated as the record. */
  possible?: SponsorSignal | null;
  /** M2 model: predicted SOC occupation for the title + DOL Level I median H-1B wage for it. */
  occupation: {
    soc: string;
    title: string;
    probability: number;
    entryWageP50: number | null;
    entryWageN: number;
  } | null;
};

export type SalaryRange = { min: number; max: number };

export type PathScenario = {
  id: string;
  name: string;
  description: string;
  startDate: string;
  weeklyHours: number;
  employerEnrolledEVerify: boolean;
  hasEmployerRelationship: boolean;
  runwayMonths: number;
};

export type CompassData = {
  /** True while the plan still holds the built-in sample data rather than the student's own dates. */
  sample?: boolean;
  profile: VisaProfile;
  jobs: Job[];
  paths: PathScenario[];
  /** The student's own ticks on each path's self-check, by path id. Their answers, not a determination. */
  pathChecks?: Record<string, boolean[]>;
  /** The life half: weekly goals, logged hours, daily check-ins and interests. Saved with the rest of the plan. */
  life?: LifeData;
};

export type PathEvaluation = {
  feasible: boolean;
  checks: Array<{ label: string; detail: string; pass: boolean }>;
  recommendation: string;
};
