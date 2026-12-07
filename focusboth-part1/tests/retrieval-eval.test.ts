import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { searchPolicy, MIN_SCORE } from "../lib/policy-search";
import * as PS from "../lib/policy-search";

type Q = { q: string; expect?: string[]; must?: string; off?: boolean };
const HELD = process.env.HELDOUT;
const qs: Q[] = HELD ? JSON.parse(fs.readFileSync(new URL(HELD === "paths" ? "../eval/retrieval-paths.json" : "../eval/retrieval-heldout.json", import.meta.url), "utf8")) : [
  ...JSON.parse(fs.readFileSync(new URL("../eval/retrieval-questions.json", import.meta.url), "utf8")),
  ...JSON.parse(fs.readFileSync(new URL("../eval/assistant-questions.json", import.meta.url), "utf8"))
    .filter((x: { type: string }) => x.type === "policy").map((x: { q: string; expect: string[]; must: string[] }) => ({ q: x.q, expect: x.expect, must: x.must[0] })),
];
const raw = (PS as unknown as { rawScores?: (q: string) => number }).rawScores;

describe("retrieval on plain user wording", () => {
  it("report", () => {
    const rows = qs.map((x) => {
      const hits = searchPolicy(x.q, 6);
      const top = raw ? raw(x.q) : hits[0]?.score ?? 0;
      if (x.off) return { ...x, ok: hits.length === 0, top, detail: hits[0]?.title ?? "" };
      const src = hits.some((h) => x.expect!.some((e) => h.url.includes(e) || h.title.includes(e)));
      const fact = hits.some((h) => new RegExp(x.must!.replace(/[$]/g, "\\$"), "i").test(h.text));
      return { ...x, ok: src && fact, src, fact, top, detail: hits.map((h) => h.title.slice(0, 28)).join(" | ") };
    });
    for (const r of rows) console.log(`${r.ok ? "ok  " : "MISS"} ${r.top.toFixed(1).padStart(5)} ${r.off ? "[off] " : ""}${r.q.slice(0, 70)}${r.ok ? "" : `  -> src=${(r as { src?: boolean }).src} fact=${(r as { fact?: boolean }).fact} :: ${r.detail}`}`);
    const inS = rows.filter((r) => !r.off), off = rows.filter((r) => r.off);
    console.log(`in-scope ${inS.filter((r) => r.ok).length}/${inS.length}  off-topic refused ${off.filter((r) => r.ok).length}/${off.length}  gate ${MIN_SCORE}`);
    console.log("lowest in-scope top", Math.min(...inS.map((r) => r.top)).toFixed(1), "highest off-topic top", Math.max(...off.map((r) => r.top)).toFixed(1));
    expect(rows.length).toBeGreaterThan(5);
  });
});
