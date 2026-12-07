"""
Builds the search corpus for the "Ask FocusBoth" assistant (lib/data/policy-corpus.json).
Official U.S. government text only, kept word for word.

  A. eCFR (binding regulation), fetched 2026-12-02 from the eCFR renderer API (current issue):
       8 CFR 214.2(f)(1)-(20)  - all F-1 student rules      data/policy_raw/ecfr_214_2_h.html
       8 CFR 274a.12(b)(6), (c)(3) - student work authorization   data/policy_raw/ecfr_274a_12.html
  B. USCIS pages read in a browser on 2026-10-26 (data/policy_raw/uscis_*.txt): OPT, STEM OPT.
  C. Pages read in a browser on 2026-12-02 (data/policy_raw/new/*.json, saved verbatim by
     extract_browser_sources.py): USCIS Policy Manual Vol. 2 Part F Ch. 5; USCIS cap-gap, H-1B Specialty
     Occupations, H-1B Cap Season, H-1B Electronic Registration; DHS Study in the States (OPT, STEM OPT
     reporting, STEM OPT overview, Form I-983, entrepreneurship); ICE SEVP travel FAQ.

Editing rules (nothing is reworded):
  - page furniture is dropped (menus, "Open All", feedback widgets, footnote markers like [12]);
  - sections written for school officials about clicking through SEVIS, and M-1 sections, are left out;
  - the Policy Manual's cap-gap section D is left out: it still gives October 1 as the end of cap-gap, while
    the regulation and the USCIS cap-gap page give April 1. The current regulation and page are kept instead.

Run: python analytics/build_policy_corpus.py
"""
import glob, html, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "policy_raw")
OUT = os.path.join(ROOT, "lib", "data", "policy-corpus.json")
RETRIEVED = "2026-12-02"
ECFR = "https://www.ecfr.gov/current/title-8/chapter-I/subchapter-B/part-{part}/{sub}section-{sec}"
MAXW = 170


def ecfr(path, sec, keep, url):
    raw = open(os.path.join(RAW, path), encoding="utf-8").read()
    paras = re.findall(r'<p[^>]*data-title="' + re.escape(sec) + r'((?:\([^)]+\))+)"[^>]*>(.*?)</p>', raw, re.S)
    groups, order = {}, []
    for label, body in paras:
        label = re.sub(r"<[^>]+>", "", html.unescape(label))
        parts = re.findall(r"\(([^)]+)\)", label)
        if not keep(parts):
            continue
        key = "".join(f"({p})" for p in parts[:4])
        text = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", body))).strip()
        text = re.sub(r"\(\s*(\w+)\s*\)", r"(\1)", text)
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(text)
    out = []
    for key in order:
        words = " ".join(groups[key]).split()
        if len(words) < 8:                       # bare headings such as "(5) Period of stay" and "[Reserved]"
            continue
        lead = ""
        parent = re.sub(r"\([^)]+\)$", "", key)
        if len(words) < 25 and parent in groups and parent != key:   # a short list item: keep the sentence that introduces it
            lead = " ".join(" ".join(groups[parent]).split()[:60]) + " … "
        for i in range(0, len(words), 200):
            out.append({"url": f"{url}#p-{sec}{key}", "title": f"8 CFR {sec}{key}", "source": "eCFR (binding regulation)",
                        "text": lead + " ".join(words[i:i + 200])})
    return out


JUNK = re.compile(r"^(close all|open all|expand all \| collapse all|alert type info|was this page helpful\?|yes|no|"
                  r"content navigation tabs|guidance resources.*|breadcrumb|home\s+.*|related tags:.*|footnotes|"
                  r"get updates by email|email address|e\.g\. name@email\.com|quick links:|resources|"
                  r"page sub tree links|previous|next)$", re.I)


def is_heading(line):
    w = line.split()
    return (len(w) <= 14 and not re.search(r"[.;:,]$", line) and ";" not in line and not re.search(r" (or|and)$", line)
            and not line.startswith(("Q:", "A:")) and (line[0].isupper() or line[0].isdigit()) and "\t" not in line)


def web(doc, title, source, start=None, stop=None, drop=()):
    """Split one page into passages of up to MAXW words. Each passage starts with its section heading."""
    text = doc["text"]
    if start:
        text = text[text.index(start):]
    if stop:
        text = text[:text.index(stop)]
    for a, b in drop:
        i = text.index(a)
        j = text.index(b, i + len(a)) if b else len(text)
        text = text[:i] + text[j:]
    text = re.sub(r"\[\d+\]", "", text)                      # footnote markers
    lines = [re.sub(r"[  ]+", " ", l.replace("\t", " | ")).strip() for l in text.split("\n")]
    lines = [l for l in lines if l and not JUNK.match(l)]
    out, head, buf = [], "", []

    def flush():
        nonlocal buf
        body = " ".join(buf).strip()
        if len(body.split()) >= 8:
            out.append({"url": doc["url"], "title": title, "source": source,
                        "text": (f"{head}. " if head and not body.startswith(head) else "") + body})
        buf = []

    for i, l in enumerate(lines):
        nxt = lines[i + 1] if i + 1 < len(lines) else ""
        prev = lines[i - 1] if i else "."
        after_sentence = bool(re.search(r"[.!?)”\"]$", prev)) or prev == head or i == 0
        if is_heading(l) and after_sentence and nxt and (len(nxt.split()) > 6 or is_heading(nxt)) and not l.endswith("?"):
            flush()
            head = l.rstrip(".")
            continue
        if l.startswith("Q: "):
            flush()
            head = ""
        if sum(len(x.split()) for x in buf) + len(l.split()) > MAXW and buf:
            flush()
        words = l.split()
        while len(words) > MAXW:                               # a single very long paragraph
            buf = [" ".join(words[:MAXW])]
            flush()
            words = words[MAXW - 30:]
        buf.append(" ".join(words))
    flush()
    return out


def load(name):
    return json.load(open(os.path.join(RAW, "new", name + ".json"), encoding="utf-8"))


def old_uscis():
    out = []
    for f in sorted(glob.glob(os.path.join(RAW, "uscis_*.txt"))):
        lines = open(f, encoding="utf-8").read().splitlines()
        url, title = lines[0].removeprefix("URL: ").strip(), lines[1].removeprefix("TITLE: ").strip()
        for para in [l for l in lines[2:] if l.strip()]:
            words = para.split()
            for i in range(0, len(words), 140):
                out.append({"url": url, "title": title, "source": "USCIS (plain-language guidance)", "text": " ".join(words[i:i + 180])})
                if i + 180 >= len(words):
                    break
    return out


def main():
    P = []
    P += ecfr("ecfr_214_2_h.html", "214.2", lambda p: len(p) >= 2 and p[0] == "f",
              ECFR.format(part="214", sub="subpart-A/", sec="214.2"))
    P += ecfr("ecfr_214_2_h.html", "214.2", lambda p: len(p) >= 3 and p[:3] == ["o", "3", "iii"],
              ECFR.format(part="214", sub="subpart-A/", sec="214.2"))
    P += ecfr("ecfr_274a_12.html", "274a.12", lambda p: len(p) >= 2 and ((p[0] == "b" and p[1] == "6") or (p[0] == "c" and p[1] == "3")),
              ECFR.format(part="274a", sub="subpart-B/", sec="274a.12"))
    P += old_uscis()
    U, D, I = "USCIS (official guidance)", "DHS Study in the States (official guidance)", "ICE SEVP (official guidance)"
    P += web(load("pm"), "USCIS Policy Manual, Vol. 2, Part F, Ch. 5: Practical Training (current as of 11/20/2026)", "USCIS Policy Manual",
             start="A. General", stop="D. F-1 “Cap-gap” Extension")
    P += web(load("capgap"), "H-1B Cap-Gap: Extension of Post-Completion OPT and F-1 Status (USCIS, last reviewed 01/17/2025)", U,
             stop="Last Reviewed/Updated")
    P += web(load("h1b"), "H-1B Specialty Occupations (USCIS, last reviewed 09/21/2026)", U, stop="More Information",
             drop=[("H-1B2\n", "*For more information, see 8 CFR 214.2(h)(4)(iii)(A)")])
    P += web(load("h1bcap"), "H-1B Cap Season (USCIS, last reviewed 11/09/2026)", U, stop="Petitioners also have the option of filing a paper")
    P += web(load("h1breg"), "H-1B Electronic Registration Process (USCIS, last reviewed 09/21/2026)", U,
             stop="H-1B Electronic Registration Frequently Asked Questions",
             drop=[("Tips to Avoid Common Mistakes with H-1B Electronic Registration", "Unfairly Increasing Chances of Selection"),
                   ("The U.S. Department of the Treasury has approved", "Important Dates")])
    P += web(load("sis_opt"), "F-1 Optional Practical Training (OPT) (DHS Study in the States, last updated 05/19/2025)", D,
             start="Overview\n\nF-1 students often want to work", stop="OPT-Related SEVIS Alerts and Lists",
             drop=[("OPT Request Statuses", "OPT Eligibility"), ("Recommend Optional Practical Training\n\nDSOs must", "Report OPT Participation"),
                   ("For additional related information, see:", "Post-completion OPT and Unemployment")])
    P += web(load("page_students_stem_opt_reporting_requirements"), "Students: STEM OPT Reporting Requirements (DHS Study in the States, last updated 07/06/2026)", D,
             start="In order to maintain")
    P += web(load("page_stem_opt_extension_overview"), "STEM OPT Extension Overview (DHS Study in the States, last updated 04/28/2025)", D,
             start="The STEM OPT extension is", stop="Explore the STEM OPT Hub",
             drop=[("STEM OPT Extension Qualifications\n", "Cap-Gap Extension")])
    P += web(load("page_students_and_the_form_i_983"), "Students and the Form I-983 (DHS Study in the States, last updated 11/26/2024)", D,
             start="Before applying to USCIS", stop="For more information about the Form I-983 and the formal")
    P += web(load("page_international_students_and_entrepreneurs"), "International Students and Entrepreneurship (DHS Study in the States, last updated 05/25/2023)", D,
             start="Because starting your own business", stop="There are different guidelines")
    P += web(load("page_travel"), "Travel and Re-entry FAQ for F-1 Students (ICE SEVP)", I, start="Q: What are the basic requirements",
             drop=[("Algeria\n", "\n\nQ: What if my F-1 student visa has expired?")])
    P += web(load("ent_np"), "Nonimmigrant or Parole Pathways for Entrepreneurs: International Entrepreneur Rule, B-1, F-1 OPT, H-1B, O-1 (USCIS)", U,
             start="Temporary pathways offer", stop="Satisfying the O-1A Evidentiary Requirements")
    P += web(load("o1"), "O-1 Visa: Individuals with Extraordinary Ability or Achievement (USCIS)", U,
             start="The O-1 nonimmigrant visa is for", stop="Application Process O-2 Visa",
             drop=[("To qualify for an O-2 visa", "Application Process for an O-1 Visa")])
    P += web(load("ent_ip"), "Immigrant (Green Card) Pathways for Entrepreneurs: EB-1A and EB-2 National Interest Waiver (USCIS)", U,
             start="Immigrant pathways offer", stop="Exceptional Ability\n\nRequirement 1")
    for i, p in enumerate(P, 1):
        p["id"] = str(i)
    json.dump({"retrieved": RETRIEVED, "passages": P}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    import collections
    c = collections.Counter(p["title"].split(" (")[0][:60] if not p["title"].startswith("8 CFR") else p["title"][:11] for p in P)
    for k, v in c.items():
        print(f"{v:4d}  {k}")
    print(len(P), "passages,", os.path.getsize(OUT), "bytes; longest", max(len(p["text"].split()) for p in P), "words")


if __name__ == "__main__":
    main()
