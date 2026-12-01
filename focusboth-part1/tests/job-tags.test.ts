import { describe, expect, it } from "vitest";
import { functionFor, levelFor, yearsAsked } from "../lib/job-tags";

describe("experience level from the title", () => {
  it.each([
    ["Data Scientist Intern [Summer 2027]", "Internship"],
    ["Director, Customer Success", "Director and above"],
    ["Engineering Manager, Payments", "Director and above"],
    ["Staff AI Engineer, Enterprise Agentic Systems", "Staff and principal"],
    ["Principal Machine Learning Engineer", "Staff and principal"],
    ["Senior Machine Learning Engineer", "Senior"],
    ["Sr. Software Engineer", "Senior"],
    ["Software Engineer - Product (New Grad)", "Entry level"],
    ["Associate Account Executive", "Entry level"],
    ["Software Engineer I", "Entry level"],
    ["Product Manager", "Mid level"],
    ["Analytics Engineer", "Mid level"],
  ])("%s -> %s", (title, level) => expect(levelFor(title)).toBe(level));
});

describe("job function from the title", () => {
  it.each([
    ["Applied AI Engineer", "Data and AI"],
    ["Senior Data Scientist, Product", "Data and AI"],
    ["Technical Sourcer - Data Science/Machine Learning", "People and recruiting"],
    ["Educational Sales Consultant, Western Michigan", "Sales"],
    ["Enterprise Account Executive", "Sales"],
    ["Customer Success Engineer", "Customer and solutions"],
    ["Forward Deployed Engineer", "Customer and solutions"],
    ["Staff Software Engineer - Compiler & Spark Runtime", "Engineering"],
    ["Product Designer", "Design"],
    ["Senior Designer, Brand Creative", "Design"],
    ["Brand Marketing Manager", "Marketing"],
    ["Group Product Manager, Lucie Platform", "Product and program"],
    ["Payroll Analyst", "Finance and accounting"],
    ["Assistant General Counsel", "Legal and compliance"],
    ["Production Coordinator", "Operations"],
    ["Personal Stylist", "Other"],
  ])("%s -> %s", (title, fn) => expect(functionFor(title)).toBe(fn));
});

describe("years of experience from posting text", () => {
  it("reads the first stated requirement", () => {
    expect(yearsAsked("You have 5+ years of experience building data pipelines.")).toBe(5);
    expect(yearsAsked("3-5 years of relevant work experience")).toBe(3);
    expect(yearsAsked("At least 2 yrs professional exp in sales")).toBe(2);
  });
  it("returns null when none is stated", () => {
    expect(yearsAsked("We were founded 10 years ago. Join us.")).toBeNull();
  });
});
