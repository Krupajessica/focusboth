import { it, expect } from "vitest";
import { CAREER_PATHS } from "../lib/paths-catalog";
it("each check item has a short label and a proof line", () => {
  for (const p of CAREER_PATHS) { expect([p.id, p.check.short.length, p.check.proof.length]).toEqual([p.id, p.check.items.length, p.check.items.length]); }
});
