"use client";

import Link from "next/link";
import type { VisaProfile } from "@/lib/types";

/** Which stage the assistant should answer for. "saved" means the stage stored in Visa Clock. */
export type StageChoice = "saved" | "F-1 OPT" | "F-1 STEM OPT" | "Both";

const fmt = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "not set" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const NAMES: Record<string, string> = { "F-1 OPT": "regular OPT", "F-1 STEM OPT": "STEM OPT extension", Both: "both stages" };

/** The profile to send with a question: the saved one, with the stage swapped when the student picks another. */
export function profileFor(profile: VisaProfile, choice: StageChoice): VisaProfile {
  return choice === "saved" ? profile : ({ ...profile, visaStatus: choice } as VisaProfile);
}

/** One line saying what the answer was based on, shown under each reply. */
export function stageLine(profile: VisaProfile, choice: StageChoice) {
  const stage = choice === "saved" ? profile.visaStatus : choice;
  return `Answered for ${NAMES[stage] ?? stage}, using your Visa Clock dates (EAD ${fmt(profile.eadStartDate)} to ${fmt(profile.eadEndDate)}).`;
}

/** Lets the student say which stage a question is about, and shows which saved dates are being used. */
export function StagePicker({ profile, value, onChange }: { profile: VisaProfile; value: StageChoice; onChange: (next: StageChoice) => void }) {
  const options: Array<[StageChoice, string]> = [
    ["saved", `My Visa Clock stage (${NAMES[profile.visaStatus] ?? profile.visaStatus})`],
    ["F-1 OPT", "Regular OPT"],
    ["F-1 STEM OPT", "STEM OPT extension"],
    ["Both", "Both, labelled"],
  ];
  return (
    <div className="stagepick" role="group" aria-label="Which stage should the answer be for?">
      <span className="stagepick-q">Answer for:</span>
      {options.map(([key, label]) => (
        <button key={key} type="button" className={`filter ${value === key ? "active" : ""}`} aria-pressed={value === key} onClick={() => onChange(key)}>{label}</button>
      ))}
      <span className="stagepick-dates">
        Using your saved dates: EAD {fmt(profile.eadStartDate)} to {fmt(profile.eadEndDate)}. <Link href="/visa">Change them in Visa Clock</Link>
      </span>
    </div>
  );
}
