"""
Checks whether the official pages behind the assistant's policy library have changed since the
library was built (lib/data/policy-corpus.json, field "retrieved").

Two checks, because the sources behave differently:

  1. eCFR (federal regulations). The eCFR publishes an official version feed, so this check is
     automatic:  python analytics/check_policy_changes.py ecfr
     It reads the latest amendment date of each section used and compares it with the library date.
     It needs a network that can reach www.ecfr.gov. Offline, pass saved feed files instead:
       python analytics/check_policy_changes.py ecfr --feeds 214.2=v.json 274a.12=w.json

  2. USCIS, DHS Study in the States and ICE pages. These sites block automated readers, so the pages
     are read in a real browser and saved as JSON files ({"url", "title", "text"}); this script then
     compares them with the library:  python analytics/check_policy_changes.py pages <folder>
     Every sentence of every library passage is looked up in the fresh page text. A passage whose
     sentences are no longer all on the page is reported as changed.

Nothing is rewritten here. The script only reports; rebuilding is build_policy_corpus.py.
Exit code: 0 = unchanged, 1 = something changed, 3 = the eCFR feed could not be read.
The eCFR check runs every day from .github/workflows/policy-check.yml.
"""
import collections, glob, json, os, re, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CORPUS = os.path.join(ROOT, "lib", "data", "policy-corpus.json")
ECFR_SECTIONS = {"214.2": "214", "274a.12": "274a"}  # section -> part, Title 8
FEED = "https://www.ecfr.gov/api/versioner/v1/versions/title-8.json?part={part}&section={section}"


def load_corpus():
    data = json.load(open(CORPUS, encoding="utf-8"))
    return data["retrieved"], data["passages"]


def norm(text):
    """Lower case, footnote markers such as [12] removed, letters and digits only."""
    text = re.sub(r"\[\s*\d+\s*\]", " ", text)
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def sentences(text):
    """Sentences long enough to be a meaningful match (six words or more)."""
    parts = re.split(r"(?<=[.!?;:])\s+", text)
    return [p for p in parts if len(p.split()) >= 6]


def base(url):
    return url.split("#")[0].rstrip("/")


def check_ecfr(feed_files):
    retrieved, _ = load_corpus()
    rows = []
    for section, part in ECFR_SECTIONS.items():
        if section in feed_files:
            data = json.load(open(feed_files[section], encoding="utf-8"))
        else:
            request = urllib.request.Request(FEED.format(part=part, section=section),
                                             headers={"User-Agent": "FocusBoth-policy-check/1.0 (student capstone project)", "Accept": "application/json"})
            with urllib.request.urlopen(request, timeout=30) as response:
                data = json.load(response)
        latest = data.get("meta", {}).get("latest_amendment_date") or max(v["amendment_date"] for v in data["content_versions"])
        rows.append({"section": f"8 CFR {section}", "latest_amendment": latest, "library_built": retrieved,
                     "status": "amended since the library was built" if latest > retrieved else "unchanged since the library was built"})
    return rows


def check_pages(folder):
    retrieved, passages = load_corpus()
    by_page = collections.OrderedDict()
    for p in passages:
        if "ecfr.gov" in p["url"]:
            continue
        by_page.setdefault(base(p["url"]), []).append(p)
    fresh = {}
    for path in sorted(glob.glob(os.path.join(folder, "*.json"))):
        try:
            page = json.load(open(path, encoding="utf-8"))
        except Exception:
            continue
        if isinstance(page, dict) and page.get("url") and page.get("text"):
            fresh[base(page["url"])] = page
    rows = []
    for url, items in by_page.items():
        page = fresh.get(url)
        if not page:
            rows.append({"url": url, "passages": len(items), "status": "not checked (no fresh copy of this page)"})
            continue
        haystack = norm(page["text"])
        changed = []
        for p in items:
            missing = [s for s in sentences(p["text"]) if norm(s) not in haystack]
            if missing:
                changed.append({"id": p["id"], "missing_sentences": len(missing), "first_missing": missing[0][:160]})
        reviewed = re.search(r"Last Reviewed/Updated:?\s*(\d{2}/\d{2}/\d{4})", page["text"])
        rows.append({"url": url, "passages": len(items), "changed_passages": len(changed),
                     "page_last_reviewed": reviewed.group(1) if reviewed else None,
                     "status": "unchanged" if not changed else f"{len(changed)} passage(s) no longer match the page",
                     "details": changed[:5]})
    return rows


def main(argv):
    if len(argv) < 2 or argv[1] not in ("ecfr", "pages"):
        print(__doc__)
        return 2
    if argv[1] == "ecfr":
        feeds = {}
        if "--feeds" in argv:
            for pair in argv[argv.index("--feeds") + 1:]:
                section, path = pair.split("=", 1)
                feeds[section] = path
        try:
            rows = check_ecfr(feeds)
        except OSError as error:  # no network, a timeout, or the site refused the request
            print(f"Could not read the eCFR version feed: {error}. Nothing was checked.")
            return 3
        for r in rows:
            print(f'{r["section"]:<16} latest amendment {r["latest_amendment"]}   library built {r["library_built"]}   {r["status"]}')
    else:
        rows = check_pages(argv[2])
        for r in rows:
            reviewed = f'   page last reviewed {r["page_last_reviewed"]}' if r.get("page_last_reviewed") else ""
            print(f'{r["status"]:<46} {r["passages"]:>3} passages{reviewed}   {r["url"]}')
            for d in r.get("details", []):
                print(f'      {d["id"]}: {d["missing_sentences"]} sentence(s) not found, e.g. "{d["first_missing"]}"')
    if "--json" in argv:
        json.dump(rows, open(argv[argv.index("--json") + 1], "w", encoding="utf-8"), indent=1)
    changed = any("unchanged" not in r["status"] and "not checked" not in r["status"] for r in rows)
    return 1 if changed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
