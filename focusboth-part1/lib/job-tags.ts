/**
 * Experience level and job function, read from the job title.
 * Employers do not publish either in a consistent form, so these are rule-based labels, not employer data.
 */
export const LEVELS = ["Internship", "Entry level", "Mid level", "Senior", "Staff and principal", "Director and above"] as const;
export type Level = (typeof LEVELS)[number];

export const JOB_FUNCTIONS = [
  "Data and AI", "Engineering", "Product and program", "Design", "Sales", "Customer and solutions", "Marketing",
  "Finance and accounting", "People and recruiting", "Legal and compliance", "Science and healthcare", "Operations", "Other",
] as const;
export type JobFunction = (typeof JOB_FUNCTIONS)[number];

export function levelFor(title: string): Level {
  const t = ` ${title.toLowerCase()} `;
  if (/\b(intern|internship|co-?op|apprentice(ship)?)\b/.test(t)) return "Internship";
  if (/\b(director|head of|vp|vice president|chief|engineering manager|senior manager|sr\.? manager|general manager)\b/.test(t)) return "Director and above";
  if (/\b(staff|principal|distinguished|fellow)\b/.test(t)) return "Staff and principal";
  if (/\b(senior|sr|lead|iii|iv)\b/.test(t)) return "Senior";
  if (/\b(junior|jr|associate|new grad(uate)?|graduate|entry[- ]level|early career|university grad)\b/.test(t) || /\b(i|1)\s*$/.test(title.trim().toLowerCase())) return "Entry level";
  return "Mid level";
}

const FUNCTION_RULES: Array<[JobFunction, RegExp]> = [
  ["People and recruiting", /\b(recruit(er|ing|ment)|sourcer|talent (acquisition|partner)|people (partner|operations|ops|team)|human resources|hr|hrbp)\b/],
  ["Legal and compliance", /\b(counsel|attorney|paralegal|legal|compliance|privacy)\b/],
  ["Finance and accounting", /\b(accountant|accounting|controller|tax|treasury|payroll|fp&a|financial analyst|finance|auditor|billing)\b/],
  ["Sales", /\b(account executive|sales (representative|consultant|manager|director|development|engineer|lead|associate|specialist|executive)|sales|business development|bdr|sdr|account manager)\b/],
  ["Customer and solutions", /\b(customer (success|support|experience|service)|support (engineer|specialist|agent|associate)|technical support|implementation|solutions? (engineer|architect|consultant)|forward deployed)\b/],
  ["Design", /\b(designer|ux|user experience|ui|illustrator)\b/],
  ["Marketing", /\b(marketing|marketer|content|communications|social media|seo|brand|demand generation|growth)\b/],
  ["Product and program", /\b(product (manager|owner|lead|management|operations)|program manager|project manager|tpm|chief of staff)\b/],
  ["Data and AI", /\b(data (scientist|engineer|analyst|science|platform)|analytics|machine learning|ml|deep learning|applied scientist|research (scientist|engineer)|ai|llm|business intelligence)\b/],
  ["Engineering", /\b(engineer(ing)?|developer|sre|devops|architect|software|firmware|programmer|technical staff|qa|sdet|security|infrastructure)\b/],
  ["Science and healthcare", /\b(scientist|research(er)?|biolog\w*|chemis\w*|clinical|laborator\w*|physician|nurse|therapist)\b/],
  ["Operations", /\b(operations|ops|supply chain|logistics|manufacturing|technician|warehouse|procurement|facilities|production|coordinator|assembler|strategy|analyst)\b/],
];

export function functionFor(title: string): JobFunction {
  const t = title.toLowerCase();
  for (const [name, rule] of FUNCTION_RULES) if (rule.test(t)) return name;
  return "Other";
}

/** Choices for the "experience asked" filter, in years. */
export const YEARS_CHOICES = [1, 2, 3, 5] as const;

/**
 * Does a job belong under the chosen level? The level comes from the title alone, so a plainly titled job
 * ("Data Analyst") is Mid level by default. Under "Entry level" it also counts when its posting asks for
 * 2 years or fewer.
 */
export function matchesLevel(level: string | undefined, years: number | null | undefined, wanted: string) {
  if (!wanted || level === wanted) return true;
  return wanted === "Entry level" && level === "Mid level" && typeof years === "number" && years <= 2;
}

/**
 * The experience filter. The posting's own number decides when it gives one. A posting that states no number
 * is kept, since many junior roles give none, unless its title already says it is a senior role: Senior and
 * above are left out up to 3 years, and Staff, Principal and Director up to 5.
 */
export function withinYears(years: number | null | undefined, max: number, level?: string) {
  if (!max) return true;
  if (typeof years === "number") return years <= max;
  if (level === "Staff and principal" || level === "Director and above") return false;
  return !(level === "Senior" && max <= 3);
}

/** "5+ years of experience" -> 5. Reads the first experience requirement in a posting; null when none is stated. */
export function yearsAsked(text: string): number | null {
  const match = /(\d{1,2})\s*(?:\+|(?:-|–|to)\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)\b[^.;\n]{0,60}?\b(experience|exp)\b/i.exec(text);
  if (!match) return null;
  const years = Number(match[1]);
  return years >= 0 && years <= 25 ? years : null;
}
