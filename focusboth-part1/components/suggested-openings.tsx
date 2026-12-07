"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatRelativeTime } from "@/lib/job-feed";
import { JOB_FUNCTIONS, LEVELS, YEARS_CHOICES, matchesLevel, withinYears } from "@/lib/job-tags";
import type { Opening, SalaryRange, WorkType } from "@/lib/types";
import { Status } from "./ui";

const PAGE_SIZES = [10, 25, 50, 100] as const;
/** Posted filter. "from" and "to" are hours ago; a band such as 3-4 hours covers postings shown as "3h ago" or "4h ago". */
const POSTED_WINDOWS = [
  { label: "Any time", from: 0, to: 0 },
  { label: "Just now (under 1 hour)", from: 0, to: 1 },
  { label: "1-2 hours ago", from: 1, to: 3 },
  { label: "3-4 hours ago", from: 3, to: 5 },
  { label: "5-7 hours ago", from: 5, to: 8 },
  { label: "8-10 hours ago", from: 8, to: 11 },
  { label: "11-14 hours ago", from: 11, to: 15 },
  { label: "15-19 hours ago", from: 15, to: 20 },
  { label: "20-24 hours ago", from: 20, to: 25 },
  { label: "Last 24 hours", from: 0, to: 24 },
  { label: "Last 3 days", from: 0, to: 72 },
  { label: "Last 7 days", from: 0, to: 168 },
  { label: "Last 30 days", from: 0, to: 720 },
];

type WorkFilter = "All" | WorkType;
type SalaryMap = Record<string, SalaryRange | null>;

function formatSalary(range: SalaryRange | null | undefined) {
  if (range === undefined) return "Loading";
  if (range === null) return "Not published";
  const short = (value: number) => `$${Math.round(value / 1000)}k`;
  return `${short(range.min)} – ${short(range.max)}`;
}

function sponsorCell(opening: Opening) {
  const s = opening.sponsor;
  if (!s && (opening.ats === "web" || opening.unmatched)) {
    return (
      <div className="sponsorcell">
        <div className="progress"><span style={{ width: "0%" }} /></div>
        <strong>No record found</strong>
        {opening.possible
          ? <small>Possible legal name: {opening.possible.legalName}, {opening.possible.filings.toLocaleString()} filings. Not confirmed; check the name on the offer letter.</small>
          : <small>No H-1B filings under this employer&apos;s name in the DOL data. That is not proof they never sponsor.</small>}
      </div>
    );
  }
  if (!s) {
    return (
      <div className="sponsorcell">
        <div className="progress"><span style={{ width: "0%" }} /></div>
        <strong className="bad">0 filings</strong>
        <small>No H-1B LCAs on record</small>
      </div>
    );
  }
  return (
    <div className="sponsorcell">
      <div className={`progress ${s.score !== null && s.score < 60 ? "warn" : ""}`}><span style={{ width: `${s.score ?? 0}%` }} /></div>
      <strong>{s.filings.toLocaleString()} filings</strong>
      <small>
        Score {s.score === null ? "n/a" : `${s.score}/100`} · {s.newHireFilings.toLocaleString()} new-hire · {s.quarters}
      </small>
    </div>
  );
}

export function SuggestedOpeningsTable({
  trackedKeys,
  onApply,
  onTrack,
  middle,
}: {
  /** Rendered between the search controls and the results (the tracked-applications strip). */
  middle?: React.ReactNode;
  trackedKeys: Set<string>;
  onApply: (opening: Opening) => void;
  onTrack: (opening: Opening) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [total, setTotal] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [live, setLive] = useState(0);
  const [employers, setEmployers] = useState(0);
  const [companies, setCompanies] = useState<string[]>([]);
  const [salaries, setSalaries] = useState<SalaryMap>({});
  const [yearsRead, setYearsRead] = useState<Record<string, number | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [workType, setWorkType] = useState<WorkFilter>("All");
  const [usOnly, setUsOnly] = useState(true);
  const [postedIndex, setPostedIndex] = useState(0);
  const posted = POSTED_WINDOWS[postedIndex];
  const [locationQuery, setLocationQuery] = useState("");
  const [roleQuery, setRoleQuery] = useState("");
  const [company, setCompany] = useState("All employers");
  const [minSalary, setMinSalary] = useState(0);
  const [sponsorFilter, setSponsorFilter] = useState("any");
  const [level, setLevel] = useState("");
  const [maxYears, setMaxYears] = useState(0);
  const [jobFunction, setJobFunction] = useState("");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [web, setWeb] = useState<{ query: string; rows: Opening[]; note: string; busy: boolean; at: number } | null>(null);

  // The search runs on the server; wait for a pause in typing before asking.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        setLoading(true);
        try {
          const params = new URLSearchParams({
            q: roleQuery.trim(),
            location: locationQuery.trim(),
            company: company === "All employers" ? "" : company,
            type: workType,
            us: usOnly ? "1" : "0",
            hours: String(posted.to),
            minHours: String(posted.from),
            minPay: String(minSalary),
            sponsor: sponsorFilter,
            level,
            maxYears: String(maxYears),
            function: jobFunction,
            page: String(page),
            size: String(pageSize),
          });
          const response = await fetch(`/api/openings?${params}`);
          if (!response.ok) throw new Error(`Feed responded ${response.status}`);
          const payload = (await response.json()) as {
            openings: Opening[]; total: number; page: number; pages: number; live: number; employers: number; companies: string[];
          };
          if (cancelled) return;
          setOpenings(payload.openings);
          setTotal(payload.total);
          setPageCount(payload.pages);
          setLive(payload.live);
          setEmployers(payload.employers);
          setCompanies(payload.companies);
          if (payload.page !== page) setPage(payload.page);
          setError("");
        } catch {
          if (!cancelled) setError("Could not reach the job boards. Check your connection and retry.");
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [company, jobFunction, level, locationQuery, maxYears, minSalary, page, pageSize, posted, reloadKey, roleQuery, sponsorFilter, usOnly, workType]);

  const visible = useMemo(() => openings.filter((opening) => !trackedKeys.has(opening.applyUrl)), [openings, trackedKeys]);
  const safePage = Math.min(page, pageCount - 1);

  const payFor = (opening: Opening) => (opening.pay !== undefined ? opening.pay : salaries[opening.id]);
  const yearsFor = (opening: Opening) => (opening.years !== undefined ? opening.years : yearsRead[opening.id]);

  // Greenhouse keeps pay in the posting body, so it is read only for the rows on screen.
  useEffect(() => {
    const missing = visible
      .filter((opening) => (opening.pay === undefined || opening.years === undefined) && (opening.ats ?? "greenhouse") === "greenhouse" && !(opening.id in salaries))
      .slice(0, 60);
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/salaries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jobs: missing.map(({ board, boardJobId }) => ({ board, boardJobId })),
          }),
        });
        if (!response.ok) return;
        const payload = (await response.json()) as { salaries: SalaryMap; years?: Record<string, number | null> };
        if (cancelled) return;
        setSalaries((current) => ({ ...current, ...payload.salaries }));
        setYearsRead((current) => ({ ...current, ...(payload.years ?? {}) }));
      } catch {
        // Pay stays "Not published" if the lookup fails; the row is still usable.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [salaries, visible]);

  /** Asks the other job sites. Adzuna runs with every search; Google Jobs only when asked, because its monthly allowance is small. */
  async function searchWeb(source: "adzuna" | "all") {
    const query = roleQuery.trim();
    if (query.length < 3) return;
    setWeb((current) => ({ query, rows: current?.query === query ? current.rows : [], note: "", busy: true, at: current?.at ?? 0 }));
    try {
      const params = new URLSearchParams({ q: query, location: locationQuery.trim() });
      if (source === "adzuna") params.set("source", "adzuna");
      const response = await fetch(`/api/openings/web?${params}`);
      const payload = (await response.json()) as { openings?: Opening[]; note?: string };
      setWeb({ query, rows: payload.openings ?? [], note: payload.note ?? "", busy: false, at: Date.now() });
    } catch {
      setWeb({ query, rows: [], note: "The wider-web search could not be reached. Try again.", busy: false, at: 0 });
    }
  }

  // Other job sites follow the role and place typed above, after a longer pause than the main list.
  useEffect(() => {
    if (roleQuery.trim().length < 3) return;
    const timer = setTimeout(() => void searchWeb("adzuna"), 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleQuery, locationQuery]);

  // Greenhouse postings give their years only once the row is on screen, so the experience filter is applied again here.
  const shown = visible.filter((opening) => withinYears(yearsFor(opening), maxYears, opening.level));
  const hiddenForYears = visible.length - shown.length;

  // The same level, experience, kind-of-work, H-1B and posted filters apply to listings from other sites.
  const webRows = (web?.rows ?? []).filter((o) =>
    matchesLevel(o.level, o.years, level) &&
    withinYears(o.years, maxYears, o.level) &&
    (!jobFunction || o.jobFunction === jobFunction) &&
    (sponsorFilter === "yes" ? o.sponsor !== null : sponsorFilter === "no" ? o.sponsor === null : true) &&
    (!posted.to || (Boolean(o.postedAt) && (web?.at ?? 0) - new Date(o.postedAt).getTime() <= posted.to * 3_600_000 &&
      (web?.at ?? 0) - new Date(o.postedAt).getTime() >= posted.from * 3_600_000)));

  function renderRow(opening: Opening) {
    return (
      <tr key={opening.id}>
        <td>
          <strong>{opening.company}</strong>
          <small>{opening.role}</small>
          {opening.occupation && (
            <small title={`Model confidence ${Math.round(opening.occupation.probability * 100)}%`}>
              {opening.occupation.soc} {opening.occupation.title}
              {opening.occupation.entryWageP50
                ? ` · H-1B entry-level median $${Math.round(opening.occupation.entryWageP50 / 1000)}k`
                : ""}
            </small>
          )}
          {opening.level && (
            <small>
              {opening.level}{opening.jobFunction ? ` · ${opening.jobFunction}` : ""}
              {typeof yearsFor(opening) === "number" ? ` · asks for ${yearsFor(opening)}+ years` : maxYears && yearsFor(opening) === null ? " · years not stated" : ""}
            </small>
          )}
          {opening.via && <small>Found on {opening.via}</small>}
        </td>
        <td>{opening.location}</td>
        <td><Status tone={opening.workType === "Internship" ? "warn" : "good"}>{opening.workType}</Status></td>
        <td>{formatRelativeTime(opening.postedAt)}</td>
        <td>{formatSalary(payFor(opening))}</td>
        <td>{sponsorCell(opening)}</td>
        <td>
          <div className="actions">
            <button className="btn primary" onClick={() => onApply(opening)}>Apply</button>
            <button className="btn secondary" onClick={() => onTrack(opening)}>Track</button>
          </div>
          <small>{opening.ats === "web" ? `Opens the listing on ${opening.via ?? "the job site"}` : "Opens this exact posting"}</small>
        </td>
      </tr>
    );
  }

  const tableHead = (
    <thead>
      <tr>
        <th>Employer / role</th>
        <th>Location</th>
        <th>Type</th>
        <th>Posted</th>
        <th>Advertised pay</th>
        <th title="U.S. DOL LCA filings and model probability of a new-hire H-1B filing next quarter">H-1B sponsor record (DOL)</th>
        <th>Actions</th>
      </tr>
    </thead>
  );

  function changeFilter<T>(setter: (value: T) => void, value: T) {
    setter(value);
    setPage(0);
  }

  return (
    <>
      <div className="searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input id="roleSearch" aria-label="Search by role" placeholder="Search by role: data engineer, analyst, intern…" value={roleQuery} onChange={(e) => changeFilter(setRoleQuery, e.target.value)} />
        <span className="searchcount">
          {loading ? (live === 0 ? "Loading job boards…" : "Searching…") : `${total.toLocaleString()} of ${live.toLocaleString()} live · ${employers} employers`}
        </span>
      </div>

      <div className="filter-row search-filters">
        {(["All", "Full-time", "Internship"] as const).map((item) => (
          <button className={`filter ${workType === item ? "active" : ""}`} key={item} onClick={() => changeFilter(setWorkType, item)}>
            {item === "All" ? "All types" : item}
          </button>
        ))}
        <button className={`filter ${usOnly ? "active" : ""}`} onClick={() => changeFilter(setUsOnly, !usOnly)}>
          United States only
        </button>
        <select id="postedWindow" aria-label="Posted within" className="filter" value={postedIndex} onChange={(e) => changeFilter(setPostedIndex, Number(e.target.value))}>
          {POSTED_WINDOWS.map((item, index) => <option key={item.label} value={index}>Posted: {item.label.toLowerCase()}</option>)}
        </select>
        <select id="levelFilter" aria-label="Experience level" className="filter" value={level} onChange={(e) => changeFilter(setLevel, e.target.value)}>
          <option value="">Level: any</option>
          {LEVELS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select id="yearsFilter" aria-label="Experience asked" className="filter" value={maxYears} onChange={(e) => changeFilter(setMaxYears, Number(e.target.value))}>
          <option value={0}>Experience asked: any</option>
          {YEARS_CHOICES.map((item) => <option key={item} value={item}>Up to {item} year{item === 1 ? "" : "s"}</option>)}
        </select>
        <select id="functionFilter" aria-label="Job function" className="filter" value={jobFunction} onChange={(e) => changeFilter(setJobFunction, e.target.value)}>
          <option value="">Job function: any</option>
          {JOB_FUNCTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select id="sponsorFilter" aria-label="H-1B record" className="filter" value={sponsorFilter} onChange={(e) => changeFilter(setSponsorFilter, e.target.value)}>
          <option value="any">H-1B record: any</option>
          <option value="yes">H-1B record: has filings</option>
          <option value="no">H-1B record: none found</option>
        </select>
        <select id="companyTab" aria-label="Employer" className="filter" value={company} onChange={(e) => changeFilter(setCompany, e.target.value)}>
          {["All employers", ...companies].map((item) => <option key={item}>{item}</option>)}
        </select>
        <input id="locationSearch" aria-label="Location" className="filter" placeholder="Location: Seattle, remote…" value={locationQuery} onChange={(e) => changeFilter(setLocationQuery, e.target.value)} />
        <label className="filter payfilter" htmlFor="minSalary" title="Employers are not required to publish pay. Setting a minimum hides roles with no published range.">
          {minSalary ? `Pay from $${Math.round(minSalary / 1000)}k` : "Any pay"}
          <input id="minSalary" type="range" min={0} max={300000} step={10000} value={minSalary} onChange={(e) => changeFilter(setMinSalary, Number(e.target.value))} />
        </label>
      </div>

      {middle}

    <section className="card" style={{ marginBottom: 18 }}>
      {error && (
        <div className="alert" style={{ marginBottom: 14 }}>
          <strong>Feed unavailable</strong>
          <span>{error}</span>
          <button className="btn secondary" onClick={() => setReloadKey((key) => key + 1)}>Retry</button>
        </div>
      )}

      <div className="card-head" style={{ marginBottom: 10 }}>
        <div className="actions">
          <label className="notice" htmlFor="pageSize">Rows per page</label>
          <select
            id="pageSize"
            className="input"
            style={{ width: "auto" }}
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
          >
            {PAGE_SIZES.map((item) => (
              <option key={item} value={item}>{item} rows</option>
            ))}
          </select>
          <button className="btn secondary" type="button" onClick={() => scrollRef.current?.scrollBy({ top: -280, behavior: "smooth" })}>Scroll up</button>
          <button className="btn secondary" type="button" onClick={() => scrollRef.current?.scrollBy({ top: 280, behavior: "smooth" })}>Scroll down</button>
        </div>
        <div className="actions">
          <button className="btn secondary" type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</button>
          <span className="notice">Page {safePage + 1} of {pageCount}</span>
          <button className="btn secondary" type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>Next</button>
        </div>
      </div>

      <div className="table-wrap table-scroll" ref={scrollRef} aria-busy={loading} style={{ opacity: loading ? 0.45 : 1, transition: "opacity .2s ease" }}>
        <table>
          {tableHead}
          <tbody>{shown.map(renderRow)}</tbody>
        </table>
        {!loading && !error && hiddenForYears > 0 && (
          <p className="notice" style={{ padding: "12px 16px 0" }}>{hiddenForYears} on this page {hiddenForYears === 1 ? "is" : "are"} hidden because the posting asks for more than {maxYears} year{maxYears === 1 ? "" : "s"}.</p>
        )}
        {!loading && !error && shown.length === 0 && (
          <p className="notice" style={{ padding: 16 }}>No openings match these filters. Widen the posted window or clear the pay minimum.{level === "Entry level" ? " Levels are read from the job title, so a plain title such as \u201cData Analyst\u201d counts as mid level. Try \u201cExperience asked: up to 2 years\u201d with any level." : ""}</p>
        )}
      </div>
    </section>

    <section className="card webjobs" style={{ marginBottom: 18 }}>
      <div className="card-head" style={{ marginBottom: web ? 12 : 0 }}>
        <div>
          <h2>Other job sites</h2>
          <p className="notice" style={{ margin: "4px 0 0" }}>
            Newest listings from many job sites, gathered by Adzuna, appear here for the role and place typed above
            {web && !web.busy && web.rows.length > 0 ? ` (${webRows.length} of ${web.rows.length} shown after filters)` : ""}.
            Google Jobs can be added with the button. Employers are matched to H-1B records by exact legal name only. Jobs by{" "}
            <a href="https://www.adzuna.com" target="_blank" rel="noopener noreferrer">Adzuna</a>.
          </p>
        </div>
        <button className="btn secondary" type="button" disabled={roleQuery.trim().length < 3 || web?.busy} onClick={() => void searchWeb("all")}>
          {web?.busy ? "Searching…" : roleQuery.trim().length >= 3 ? "Add Google Jobs results" : "Type a role above first"}
        </button>
      </div>
      {web && !web.busy && web.note && <p className="notice" style={{ margin: 0 }}>{web.note}</p>}
      {web && !web.busy && web.rows.length > 0 && webRows.length === 0 && <p className="notice" style={{ margin: 0 }}>No listings from other sites match the filters above.</p>}
      {webRows.length > 0 && (
        <div className="table-wrap table-scroll">
          <table>
            {tableHead}
            <tbody>{webRows.map(renderRow)}</tbody>
          </table>
        </div>
      )}
    </section>
    </>
  );
}
