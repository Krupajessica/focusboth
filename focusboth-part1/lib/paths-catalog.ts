/**
 * The routes open to an F-1 graduate, written from the official sources the assistant searches.
 * Each statement here is a plain-language summary of the linked source; nothing is a legal determination.
 */
import type { VisaProfile } from "./types";

export type PathSource = { title: string; url: string };
export type PathFact = { value: string; label: string };
export type PathCheck = {
  /** "all": every item is required. "count": the official rule asks for at least `min` of the items. */
  kind: "all" | "count";
  min?: number;
  intro: string;
  items: string[];
  /** A few words for each item, used on the path buttons and when telling the assistant what is missing. */
  short: string[];
  /** What would show each item is true. USCIS examples where the official page gives them, otherwise ordinary documents. */
  proof: string[];
};
export type CareerPath = {
  id: string;
  name: string;
  tag: string;
  summary: string;
  needs: string[];
  risks: string[];
  sources: PathSource[];
  facts: (p: VisaProfile, today: Date) => PathFact[];
  check: PathCheck;
  asks: string[];
};

const S = {
  reg: { title: "8 CFR 214.2(f): F-1 student rules", url: "https://www.ecfr.gov/current/title-8/chapter-I/subchapter-B/part-214/subpart-A/section-214.2" },
  manual: { title: "USCIS Policy Manual, Vol. 2, Part F, Ch. 5: Practical Training", url: "https://www.uscis.gov/policy-manual/volume-2-part-f-chapter-5" },
  stemReport: { title: "DHS Study in the States: STEM OPT Reporting Requirements", url: "https://studyinthestates.dhs.gov/stem-opt-hub/for-students/students-stem-opt-reporting-requirements" },
  capGap: { title: "USCIS: H-1B Cap-Gap Extension", url: "https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations/extension-of-post-completion-optional-practical-training-opt-and-f-1-status-for-eligible-students" },
  h1b: { title: "USCIS: H-1B Specialty Occupations", url: "https://www.uscis.gov/working-in-the-united-states/h-1b-specialty-occupations" },
  h1bCap: { title: "USCIS: H-1B Cap Season", url: "https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations/h-1b-cap-season" },
  h1bReg: { title: "USCIS: H-1B Electronic Registration Process", url: "https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations/h-1b-electronic-registration-process" },
  founders: { title: "USCIS: Nonimmigrant or Parole Pathways for Entrepreneurs", url: "https://www.uscis.gov/working-in-the-united-states/entrepreneur-employment-pathways/nonimmigrant-or-parole-pathways-for-entrepreneur-employment-in-the-united-states" },
  o1: { title: "USCIS: O-1 Visa", url: "https://www.uscis.gov/working-in-the-united-states/temporary-workers/o-1-visa-individuals-with-extraordinary-ability-or-achievement" },
  o1Reg: { title: "8 CFR 214.2(o)(3)(iii): O-1 evidence criteria", url: "https://www.ecfr.gov/current/title-8/chapter-I/subchapter-B/part-214/subpart-A/section-214.2#p-214.2(o)(3)(iii)" },
  green: { title: "USCIS: Immigrant Pathways for Entrepreneurs (EB-1A, EB-2 NIW)", url: "https://www.uscis.gov/working-in-the-united-states/entrepreneur-employment-pathways/immigrant-pathways-for-entrepreneur-employment-in-the-united-states" },
  travel: { title: "ICE SEVP: Travel and Re-entry FAQ", url: "https://www.ice.gov/sevis/travel" },
};

const DAY = 86_400_000;
export const parseDay = (iso: string) => new Date(`${iso}T00:00:00`);
export const addDays = (iso: string, days: number) => new Date(parseDay(iso).getTime() + days * DAY);
export const fmtDay = (d: Date) => (Number.isNaN(d.getTime()) ? "Not set" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }));
const daysTo = (d: Date, today: Date) => Math.ceil((d.getTime() - today.getTime()) / DAY);
const stem = (p: VisaProfile) => p.visaStatus === "F-1 STEM OPT";
const cap = (p: VisaProfile) => (stem(p) ? 150 : 90);

/** "40 days until …" before the date, "Started …" after it. */
function countdown(iso: string, today: Date, before: string, after: string): PathFact {
  const d = parseDay(iso);
  const n = daysTo(d, today);
  if (Number.isNaN(n)) return { value: "Not set", label: before };
  return n > 0 ? { value: `${n} days`, label: before } : { value: fmtDay(d), label: after };
}

export const CAREER_PATHS: CareerPath[] = [
  {
    id: "opt",
    name: "Work on OPT",
    tag: "12 months",
    summary: "Up to 12 months of work in your field of study after you graduate. Paid or unpaid work counts, as long as it relates to your degree and is at least 20 hours a week.",
    needs: [
      "An approved EAD card before your first day of work",
      "Work directly related to your major",
      "At least 20 hours a week",
      "Report a new job, a job ending, or a new address or name to your DSO within 10 days",
    ],
    risks: [
      "More than 90 unemployed days in total",
      "Starting work before the EAD start date",
      "Work your DSO cannot tie to your field of study",
    ],
    sources: [S.manual, S.reg],
    facts: (p, today) => [
      countdown(p.eadStartDate, today, "until your OPT starts", "OPT start date"),
      { value: `${Math.max(0, cap(p) - p.unemploymentDaysUsed)} of ${cap(p)}`, label: "unemployed days left" },
      { value: fmtDay(parseDay(p.eadEndDate)), label: "last day of work permission" },
    ],
    check: {
      kind: "all",
      intro: "Tick what is true for the job or work you have in mind.",
      items: ["My EAD card is approved and its start date has arrived", "The work relates directly to my major", "It is at least 20 hours a week", "I have reported, or will report within 10 days, the employer to my DSO"],
      short: ["EAD approved and started", "work related to major", "20+ hours a week", "employer reported to DSO"],
      proof: ["Your EAD card, with a start date that has passed", "A short note linking your duties to your degree; your DSO may ask for it", "An offer letter, contract or schedule showing the weekly hours", "The employer entered in the SEVP Portal or confirmed by your DSO"],
    },
    asks: ["What counts as unemployment on OPT?", "Can I volunteer or take an unpaid internship?", "Can I travel before I find a job?"],
  },
  {
    id: "stem",
    name: "STEM OPT extension",
    tag: "+24 months",
    summary: "A 24-month extension of OPT for degrees on the DHS STEM list. It needs a paid job with an E-Verify employer and a signed training plan (Form I-983).",
    needs: [
      "A degree whose CIP code is on the DHS STEM Designated Degree Program List",
      "A paid job of at least 20 hours a week with an employer enrolled in E-Verify",
      "Form I-983 training plan signed by you and the employer",
      "Apply up to 90 days before your OPT ends, within 60 days of your DSO's recommendation",
      "Confirm your details with your DSO every 6 months and send a self-evaluation at 12 and 24 months",
    ],
    risks: [
      "Applying after your OPT has already ended or during the 60-day grace period",
      "More than 150 unemployed days across OPT and the extension",
      "Volunteer work, sole proprietorships and labor-for-hire arrangements generally do not qualify",
    ],
    sources: [S.manual, S.stemReport, S.reg],
    facts: (p, today) => [
      { value: fmtDay(addDays(p.eadEndDate, -90)), label: "earliest day to apply (90 days before OPT ends)" },
      countdown(p.eadEndDate, today, "until your current OPT ends", "current OPT ended"),
      { value: "150 days", label: "total unemployment allowed with the extension" },
    ],
    check: {
      kind: "all",
      intro: "Each of these is required for the extension.",
      items: ["My degree is on the DHS STEM Designated Degree Program List", "I am in a valid period of post-completion OPT", "My employer is enrolled in E-Verify", "The job is paid and at least 20 hours a week", "My employer will sign a Form I-983 training plan"],
      short: ["degree on the STEM list", "valid post-completion OPT", "E-Verify employer", "paid, 20+ hours", "signed Form I-983"],
      proof: ["Your degree's CIP code on the DHS STEM Designated Degree Program List; your DSO can confirm it", "An unexpired post-completion OPT EAD", "The employer's E-Verify company identification number", "An offer letter showing pay and weekly hours", "Form I-983 completed with the employer and signed by both"],
    },
    asks: ["How many STEM extensions can I get in my lifetime?", "What must my employer do for STEM OPT?", "Can a staffing agency employ me on STEM OPT?"],
  },
  {
    id: "h1b",
    name: "H-1B through the lottery",
    tag: "Employer files",
    summary: "An employer registers you in March for a job that needs a related bachelor's degree or higher. If selected and approved, H-1B status starts October 1. Selection is weighted by wage level from FY 2027.",
    needs: [
      "An employer willing to register and file for you",
      "A job that normally requires a bachelor's degree or higher in a related field",
      "Selection in the registration process (65,000 regular, plus 20,000 for U.S. master's degrees or higher)",
      "A petition filed from April 1 by the employer",
    ],
    risks: [
      "Not being selected; there are more registrations than visas",
      "Your OPT ending before October 1 with no cap-gap (cap-gap needs a timely filed change-of-status petition)",
      "Travelling abroad while the change of status is pending, which abandons it",
    ],
    sources: [S.h1bCap, S.h1bReg, S.capGap, S.h1b],
    facts: (p, today) => {
      const year = today.getMonth() >= 3 ? today.getFullYear() + 1 : today.getFullYear();
      return [
        { value: `March ${year}`, label: "next registration period (employer registers)" },
        { value: `Oct 1, ${year}`, label: "earliest H-1B start if selected and approved" },
        { value: "1 to 4 entries", label: "by wage level I to IV in the weighted selection" },
      ];
    },
    check: {
      kind: "all",
      intro: "These are the parts of an H-1B case a student can check for themselves.",
      items: ["An employer has agreed to register me", "The job normally requires a bachelor's degree or higher", "My degree is related to the job", "My OPT or STEM OPT will still be valid when the petition is filed (for cap-gap)"],
      short: ["employer agreed to register", "job needs a bachelor's degree", "degree related to the job", "OPT valid at filing"],
      proof: ["Written confirmation from the employer or its attorney that it will register you in March", "The job description and its stated minimum education", "Your transcript or degree next to the job duties", "Your EAD end date falls after the petition will be filed"],
    },
    asks: ["How does the weighted H-1B selection work?", "What is cap-gap and when does it end?", "Who has to pay the $100,000 H-1B payment?"],
  },
  {
    id: "h1b-exempt",
    name: "H-1B without the lottery",
    tag: "Cap-exempt employers",
    summary: "Some employers are not subject to the annual cap, so they can file an H-1B petition at any time of year with no registration or selection.",
    needs: [
      "A job at a university, a nonprofit related to or affiliated with a university, a nonprofit research organization, or a government research organization",
      "A job that normally requires a related bachelor's degree or higher",
      "The employer files Form I-129 with a certified Labor Condition Application",
    ],
    risks: [
      "Moving later to a regular company makes you subject to the cap and the lottery",
      "Cap-gap does not apply to cap-exempt petitions",
    ],
    sources: [S.h1b, S.capGap],
    facts: () => [
      { value: "Any month", label: "the petition can be filed; no March registration" },
      { value: "Up to 3 years", label: "initial H-1B period, extendable to 6" },
      { value: "No cap-gap", label: "so the timing against your OPT end matters" },
    ],
    check: {
      kind: "all",
      intro: "Check these against the employer you have in mind.",
      items: ["The employer is a university, an affiliated nonprofit, a nonprofit research organization or a government research organization", "The job normally requires a bachelor's degree or higher", "My degree is related to the job"],
      short: ["cap-exempt employer", "job needs a bachelor's degree", "degree related to the job"],
      proof: ["The employer's own statement that it files cap-exempt H-1B petitions; ask its HR or international office", "The job description and its stated minimum education", "Your transcript or degree next to the job duties"],
    },
    asks: ["Which employers are exempt from the H-1B cap?", "Can I move from a cap-exempt job to a company later?", "How long can I stay on H-1B?"],
  },
  {
    id: "startup",
    name: "Start a company",
    tag: "On OPT",
    summary: "During your first 12 months of OPT you may start, own and work for your own business, if the work relates directly to your degree. On the STEM extension you must be a genuine employee of the company and cannot sign your own training plan.",
    needs: [
      "The business and your work in it relate directly to your major",
      "At least 20 hours a week of that work on post-completion OPT",
      "On STEM OPT: an E-Verify employer, a real employer-employee relationship, and pay comparable to similar U.S. workers",
    ],
    risks: [
      "A business outside your field (for example a food truck for an analytics degree) does not count as OPT employment",
      "On STEM OPT, a sole proprietorship where you would sign for yourself generally does not qualify",
      "Days when the business is not qualifying work may count as unemployment",
    ],
    sources: [S.founders, S.manual],
    facts: (p, today) => [
      countdown(p.eadStartDate, today, "until you may start working in your business", "you may work in your business since"),
      { value: fmtDay(parseDay(p.eadEndDate)), label: "end of the period when owning and working for it is allowed on OPT" },
      { value: `${cap(p)} days`, label: "unemployment limit that still applies" },
    ],
    check: {
      kind: "all",
      intro: "For working in your own business on post-completion OPT.",
      items: ["The business relates directly to my major", "I will work in it at least 20 hours a week", "I can document the work (registration, contracts, hours)", "I will report the business as my employer to my DSO within 10 days"],
      short: ["business related to major", "20+ hours a week", "documented work", "reported to DSO"],
      proof: ["A written description of the business and how your role uses your degree", "A log or schedule of the hours you work", "Business registration, contracts, invoices or a work log", "The business reported as your employer in the SEVP Portal or to your DSO"],
    },
    asks: ["Can I own a startup on STEM OPT?", "Can I build an app and raise funding on OPT?", "Can my own company sponsor my H-1B?"],
  },
  {
    id: "ier",
    name: "Founder with investors",
    tag: "Entrepreneur rule",
    summary: "Under the International Entrepreneur Rule, DHS may grant a founder a period of stay (parole) of up to 2.5 years, renewable once, when the startup shows strong potential for growth and jobs.",
    needs: [
      "At least 10% ownership and a central, active role in the startup",
      "A U.S. company formed within the last 5 years",
      "About $311,071 from qualified U.S. investors, or about $124,429 in government grants, in the last 18 months (figures as of Oct 1, 2024)",
      "Form I-941, Application for Entrepreneur Parole",
    ],
    risks: [
      "Parole is not a visa status; you generally must leave and be paroled back in",
      "Your own money and money from relatives do not count toward the investment",
      "It is granted case by case, at DHS's discretion",
    ],
    sources: [S.founders],
    facts: () => [
      { value: "10%", label: "minimum ownership at the first application" },
      { value: "$311,071", label: "qualified investment (as of Oct 1, 2024)" },
      { value: "2.5 + 2.5 years", label: "initial parole and one re-parole" },
    ],
    check: {
      kind: "all",
      intro: "The threshold conditions USCIS lists for a first application.",
      items: ["I own at least 10% of the startup", "I have a central and active role in running it", "It is a U.S. company formed in the last 5 years", "It received the qualifying investment or grant amount in the last 18 months", "The investors are qualified U.S. investors (not me or my relatives)"],
      short: ["10% ownership", "central, active role", "U.S. company under 5 years old", "qualifying investment or grant", "qualified U.S. investors"],
      proof: ["A capitalization table or stock records showing your share", "Your title and duties, for example in company documents", "Formation documents with the date and state", "Investment agreements or grant award letters from the last 18 months", "Evidence about the investors themselves; USCIS defines who counts as qualified"],
    },
    asks: ["What counts as a qualified investor?", "Can I apply for the entrepreneur rule while on F-1?", "How long can I stay under the International Entrepreneur Rule?"],
  },
  {
    id: "o1",
    name: "O-1 extraordinary ability",
    tag: "Top of your field",
    summary: "For people with sustained national or international acclaim in sciences, education, business or athletics. A U.S. employer or agent files; a company you own may file for you.",
    needs: [
      "A U.S. employer or agent to file Form I-129 (you cannot file for yourself)",
      "Either a major, internationally recognized award, or evidence under at least three of the eight criteria in the regulation",
      "A written advisory opinion from a peer group or expert in your field",
    ],
    risks: [
      "Meeting three criteria is the minimum, not a guarantee; USCIS weighs all the evidence together",
      "The standard is being among the small percentage at the very top of the field",
    ],
    sources: [S.o1, S.o1Reg, S.founders],
    facts: () => [
      { value: "3 of 8", label: "criteria needed at minimum, without a major award" },
      { value: "No lottery", label: "there is no annual cap or registration" },
      { value: "45 days", label: "before the start date is when USCIS suggests filing" },
    ],
    check: {
      kind: "count",
      min: 3,
      intro: "The eight kinds of evidence in 8 CFR 214.2(o)(3)(iii)(B). Tick the ones you believe you could document.",
      items: [
        "Nationally or internationally recognized prizes or awards for excellence in my field",
        "Membership in associations that require outstanding achievements, judged by recognized experts",
        "Published material about me and my work in professional or major trade publications or major media",
        "Serving on a panel, or individually, as a judge of the work of others in my field",
        "Original scientific, scholarly or business-related contributions of major significance",
        "Authorship of scholarly articles in professional journals or other major media",
        "Employment in a critical or essential capacity for organizations with a distinguished reputation",
        "A high salary or other pay for my services, shown by contracts or other reliable evidence",
      ],
      short: ["recognized prizes or awards", "selective memberships", "published material about me", "judging others' work", "original contributions", "scholarly articles", "critical role at a distinguished organization", "high salary"],
      proof: ["USCIS examples: awards from well-known national institutions or professional associations, certain doctoral dissertation awards, certain awards for presentations at recognized conferences", "USCIS examples: membership in certain professional associations, or fellowships with certain organizations, where experts judge admission", "Articles about you and your work in professional or major trade publications or major media, with title, date and author", "Proof that you reviewed or judged others' work, on a panel or alone", "Evidence that your work has been of major significance in the field", "Your articles in professional journals or other major media", "Letters or records showing your role was critical or essential, and that the organization has a distinguished reputation", "Contracts or other reliable evidence of pay that is high for the field"],
    },
    asks: ["What is the O-1 visa and who qualifies?", "Can my own company file an O-1 for me?", "What evidence counts for the O-1 criteria?"],
  },
  {
    id: "green",
    name: "Green card routes",
    tag: "EB-1A, EB-2 NIW",
    summary: "Two employment-based green card categories let you file for yourself with no job offer: EB-1A for extraordinary ability, and EB-2 with a National Interest Waiver for advanced-degree or exceptional-ability professionals.",
    needs: [
      "EB-1A: a major international award, or at least 3 of 10 listed kinds of evidence, showing you are at the very top of your field",
      "EB-2 NIW: an advanced degree (or exceptional ability) and a case that waiving the job offer is in the national interest",
      "An immigrant visa must be available for your category and country before the final step",
    ],
    risks: [
      "Visa availability depends on your country of birth; waits can be long",
      "With a green card application (Form I-485) pending, leaving the U.S. without advance permission abandons it, and border officers may treat it as intent to immigrate that conflicts with F-1 status",
    ],
    sources: [S.green, S.travel],
    facts: () => [
      { value: "3 of 10", label: "EB-1A criteria needed at minimum" },
      { value: "Self-petition", label: "no employer or job offer needed for EB-1A or NIW" },
      { value: "2 steps", label: "petition, then adjustment of status or consular processing" },
    ],
    check: {
      kind: "count",
      min: 3,
      intro: "The ten EB-1A questions USCIS lists. Tick the ones you believe you could document.",
      items: [
        "Lesser nationally or internationally recognized prizes or awards for excellence",
        "Membership in associations that require outstanding achievements of their members",
        "Published material about me in professional or major trade publications or major media",
        "Judging the work of others, on a panel or individually",
        "Original scientific, scholarly or business-related contributions of major significance",
        "Authorship of scholarly articles in professional journals or other major media",
        "Work displayed at artistic exhibitions or showcases",
        "A leading or critical role for an organization with a distinguished reputation",
        "A high salary or other pay compared with others in my field",
        "Commercial success in the performing arts",
      ],
      short: ["recognized prizes or awards", "selective memberships", "published material about me", "judging others' work", "original contributions", "scholarly articles", "work exhibited", "leading or critical role", "high salary", "commercial success in performing arts"],
      proof: ["Award certificates and evidence of the award's national or international standing", "Membership records and the association's admission requirements", "Articles about you in professional or major trade publications or major media", "Proof that you judged the work of others", "Evidence that your contributions are of major significance", "Your articles in professional journals or other major media", "Records of exhibitions or showcases of your work", "Evidence of your role and of the organization's distinguished reputation", "Evidence that your pay is high compared with others in the field", "Sales or box-office records"],
    },
    asks: ["Can I get a green card through a National Interest Waiver?", "What is EB-1A and who can self-petition?", "Can I travel with a green card application pending?"],
  },
  {
    id: "degree",
    name: "Another degree",
    tag: "New OPT later",
    summary: "Starting a new program ends your current OPT. A degree at a higher level makes you eligible for a new 12 months of OPT after it, and a later STEM degree at a higher level can give one more STEM extension.",
    needs: [
      "Admission to an SEVP-certified school and a transfer or change of level in SEVIS",
      "A full course of study to keep F-1 status",
      "One full academic year before new practical training",
    ],
    risks: [
      "OPT ends automatically on the SEVIS release date or when the new degree level begins",
      "One year or more of full-time CPT removes OPT at that level",
      "A degree at the same level does not give a new 12 months",
    ],
    sources: [S.manual, S.reg],
    facts: (p) => [
      { value: fmtDay(addDays(p.eadEndDate, 60)), label: "last day to transfer or change level after OPT ends (60-day grace period)" },
      { value: "12 months", label: "new OPT at each higher degree level" },
      { value: "2", label: "lifetime STEM extensions, each on a higher STEM degree" },
    ],
    check: {
      kind: "all",
      intro: "For a new 12 months of OPT after another degree.",
      items: ["The new program is at a higher degree level than my current one", "The school is SEVP-certified", "I will complete the transfer before my grace period ends", "I will not use 12 months or more of full-time CPT"],
      short: ["higher degree level", "SEVP-certified school", "transfer before grace period ends", "under 12 months full-time CPT"],
      proof: ["An admission letter showing the degree level", "The school's listing on the SEVP-certified school list", "A transfer release date in SEVIS before your grace period ends; arrange it with both schools' DSOs", "Your CPT authorizations on your Form I-20"],
    },
    asks: ["What happens to my OPT if I start a new master's program?", "Does CPT affect my OPT?", "Can I get a second STEM extension after another degree?"],
  },
  {
    id: "employers",
    name: "Change employers",
    tag: "What to report",
    summary: "You may change jobs on OPT and on the STEM extension. What matters is reporting on time and, on STEM OPT, a new training plan with an E-Verify employer.",
    needs: [
      "On OPT: report the change to your DSO within 10 days",
      "On STEM OPT: the new employer must be enrolled in E-Verify before you start",
      "On STEM OPT: a new Form I-983 to your DSO within 10 days of starting, and a final self-evaluation for the old job within 10 days of leaving",
    ],
    risks: [
      "Days between jobs count toward your unemployment limit",
      "On STEM OPT, a gap longer than 10 days must first be reported as loss of employment",
      "On H-1B the rules differ: a new employer must file a petition before you move",
    ],
    sources: [S.stemReport, S.manual, S.h1b],
    facts: (p) => [
      { value: "10 days", label: "to report a change to your DSO" },
      { value: `${Math.max(0, cap(p) - p.unemploymentDaysUsed)} days`, label: "of unemployment you have left for a gap" },
      { value: stem(p) ? "New I-983" : "No I-983", label: stem(p) ? "needed for each new STEM OPT employer" : "needed on regular OPT" },
    ],
    check: {
      kind: "all",
      intro: "Before you switch.",
      items: ["The new job relates to my degree and is at least 20 hours a week", "I know my last day and my start date, and the gap fits my unemployment days", "I will report the change to my DSO within 10 days", "On STEM OPT: the new employer is on E-Verify and will sign a new Form I-983"],
      short: ["new job related, 20+ hours", "gap fits unemployment days", "report within 10 days", "E-Verify and new I-983 (STEM OPT)"],
      proof: ["The new offer letter and job description", "Your last day, your start date and your unemployment days left", "The change entered in the SEVP Portal or sent to your DSO", "The new employer's E-Verify number and a signed Form I-983"],
    },
    asks: ["What do I do when I change employers on STEM OPT?", "I got laid off. How many days do I have?", "Can I change employers on H-1B?"],
  },
  {
    id: "grace",
    name: "Grace period and leaving",
    tag: "60 days",
    summary: "After your OPT ends you have 60 days to leave, transfer to another school, change degree level, or file to change to another status. You cannot work during it, and you cannot re-enter on F-1 if you leave.",
    needs: [
      "Use the 60 days to depart, transfer, change level, or file a change of status",
      "Any H-1B petition with a change of status filed in this window can extend your stay through cap-gap, but not your work permission",
    ],
    risks: [
      "Working during the grace period is not authorized",
      "Leaving the U.S. ends the grace period; you cannot re-enter in F-1 status during it",
      "You cannot apply for the STEM extension during the grace period",
    ],
    sources: [S.manual, S.travel, S.capGap],
    facts: (p, today) => [
      countdown(p.eadEndDate, today, "until your OPT ends", "your OPT ended"),
      { value: fmtDay(addDays(p.eadEndDate, 60)), label: "last day of the grace period" },
      { value: "No work", label: "is allowed during the grace period" },
    ],
    check: {
      kind: "all",
      intro: "A plan for the 60 days.",
      items: ["I know the date my grace period ends", "I have chosen one: depart, transfer, new degree level, or change of status", "I will not work after my EAD end date", "I will not leave and expect to re-enter on F-1 during it"],
      short: ["know grace period end date", "chosen what to do", "no work after EAD ends", "no re-entry on F-1"],
      proof: ["Your EAD end date plus 60 days", "A decision you can act on before that date: travel booked, transfer started, or a filing prepared", "Your last working day is on or before the EAD end date", "No trip planned that relies on returning in F-1 status"],
    },
    asks: ["How long is the grace period after OPT ends?", "Can I travel and come back during the grace period?", "Can I apply for STEM OPT during the grace period?"],
  },
];
