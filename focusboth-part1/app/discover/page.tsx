"use client";

import { FormEvent, KeyboardEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLife } from "@/components/compass-store";
import type { DiscoveryEvent, EventKind } from "@/lib/event-types";

const SAVED_KEY = "focusboth-saved-events-v1";
const ALL_US = "All United States";
const ONLINE = "Online";
const UNRESOLVED = "Outside the US or not specified";

/** A hand-picked list of common weekly hobbies. Not ranked and not drawn from a data source. */
const HOBBY_GROUPS: Array<{ label: string; items: string[] }> = [
  {
    label: "Active",
    items: ["Running clubs", "Pickleball", "Pilates", "Yoga", "Gym and strength training", "Boxing", "Swimming", "Rock climbing", "Cycling", "Tennis", "Cricket", "Soccer", "Basketball", "Volleyball", "Badminton", "Dance classes", "Salsa and bachata", "Martial arts"],
  },
  {
    label: "Outdoors",
    items: ["Hiking", "Surfing", "Kayaking and paddleboarding", "Sailing", "Camping", "Birdwatching", "Gardening", "Dog meetups", "Golf"],
  },
  {
    label: "Creative",
    items: ["Photography", "Painting", "Pottery and ceramics", "Drawing and sketching", "Knitting and crochet", "Creative writing", "Improv and comedy", "Singing and choir", "Music jams", "Film clubs"],
  },
  {
    label: "Social",
    items: ["Board games", "Book clubs", "Trivia nights", "Social mixers", "Language exchange", "Volunteering", "Karaoke", "Cooking classes", "Wine tasting", "Coffee meetups", "Chess", "Meditation"],
  },
];
const ALL_HOBBIES = HOBBY_GROUPS.flatMap((group) => group.items);
const DEFAULT_HOBBY_CITY = "San Francisco, CA";

/** Search pages on sites that list community clubs and classes. FocusBoth links out; it does not copy their listings. */
function hobbyLinks(hobby: string, cityState: string) {
  const [city, state = ""] = cityState.split(",").map((part) => part.trim());
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const meetup = new URLSearchParams({ keywords: hobby, source: "EVENTS" });
  if (city && state) meetup.set("location", `us--${state.toLowerCase()}--${city}`);
  const google = new URLSearchParams({ q: `${hobby} events near ${cityState}`, ibp: "htl;events" });
  return [
    { site: "Meetup", note: "Clubs and recurring group meetups", url: `https://www.meetup.com/find/?${meetup}` },
    { site: "Eventbrite", note: "Classes, workshops and one-off events", url: `https://www.eventbrite.com/d/${slug(state)}--${slug(city)}/${slug(hobby)}/` },
    { site: "Google Events", note: "Listings gathered from across the web", url: `https://www.google.com/search?${google}` },
    { site: "Facebook Events", note: "Community and local group events (needs a Facebook login)", url: `https://www.facebook.com/events/search/?${new URLSearchParams({ q: `${hobby} ${city}`.trim() })}` },
    { site: "Ticketmaster", note: "Ticketed shows, sports and classes", url: `https://www.ticketmaster.com/search?${new URLSearchParams({ q: `${hobby} ${city}`.trim() })}` },
    { site: "Luma", note: "Community-run events, found through a Google search of lu.ma", url: `https://www.google.com/search?${new URLSearchParams({ q: `site:lu.ma ${hobby} ${cityState}` })}` },
  ];
}

export default function DiscoverPage() {
  const { life } = useLife();
  const [events, setEvents] = useState<DiscoveryEvent[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [kind, setKind] = useState<EventKind | "All">("All");
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState(ALL_US);
  const [hobby, setHobby] = useState("Photography");
  const [hobbyOpen, setHobbyOpen] = useState(false);
  const [hobbyIndex, setHobbyIndex] = useState(-1);
  const [request, setRequest] = useState({ city: "", hobby: "photography", hobbyCity: "", key: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    queueMicrotask(() => {
      try {
        setSavedIds(JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]") as string[]);
      } catch {
        localStorage.removeItem(SAVED_KEY);
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ city: request.city, hobby: request.hobby });
        if (request.hobbyCity) params.set("hobbyCity", request.hobbyCity);
        const response = await fetch(`/api/events?${params}`);
        if (!response.ok) throw new Error("feed failed");
        const payload = (await response.json()) as {
          events: DiscoveryEvent[];
        };
        if (cancelled) return;
        setEvents(payload.events);
        setError("");
      } catch {
        if (!cancelled) setError("Event feeds are temporarily unavailable.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [request]);

  /** Every US place present in the feed, in-person first, sorted A to Z. */
  const placeOptions = useMemo(() => {
    const inPerson = new Set<string>();
    for (const event of events) {
      if (event.isUs && !event.online && event.place) inPerson.add(event.place);
    }
    inPerson.add(DEFAULT_HOBBY_CITY);
    const sorted = [...inPerson].sort((a, b) => a.localeCompare(b));
    const hasOnline = events.some((event) => event.online);
    const hasUnresolved = events.some((event) => !event.isUs && !event.online);
    return [
      ALL_US,
      ...(hasOnline ? [ONLINE] : []),
      ...sorted,
      ...(hasUnresolved ? [UNRESOLVED] : []),
    ];
  }, [events]);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return events.filter((event) => {
      if (kind !== "All" && event.kind !== kind) return false;

      if (place === ALL_US) {
        if (!event.isUs) return false;
      } else if (place === ONLINE) {
        if (!event.online) return false;
      } else if (place === UNRESOLVED) {
        if (event.isUs || event.online) return false;
      } else if (event.place !== place) {
        return false;
      }

      if (!text) return true;
      return `${event.title} ${event.location} ${event.place} ${event.themes.join(" ")}`
        .toLowerCase()
        .includes(text);
    });
  }, [events, kind, place, query]);

  function saveEvent(event: DiscoveryEvent) {
    const next = savedIds.includes(event.id)
      ? savedIds.filter((id) => id !== event.id)
      : [...savedIds, event.id];
    setSavedIds(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  }

  function searchNearby(event: FormEvent) {
    event.preventDefault();
    const city = place === ALL_US || place === ONLINE ? "" : place.split(",")[0].trim();
    setRequest({ city, hobby: hobby.trim() || "workshop", hobbyCity: request.hobbyCity, key: request.key + 1 });
  }

  const hobbyText = hobby.trim();
  const hobbyMatches = useMemo(() => {
    const text = hobbyText.toLowerCase();
    if (!text || ALL_HOBBIES.some((item) => item.toLowerCase() === text)) return ALL_HOBBIES;
    const starts = ALL_HOBBIES.filter((item) => item.toLowerCase().startsWith(text));
    const contains = ALL_HOBBIES.filter((item) => !item.toLowerCase().startsWith(text) && item.toLowerCase().includes(text));
    return [...starts, ...contains];
  }, [hobbyText]);

  const specificPlace = (value: string) => value !== ALL_US && value !== ONLINE && value !== UNRESOLVED;

  function chooseHobby(value: string, where = place) {
    setHobby(value);
    setHobbyOpen(false);
    setHobbyIndex(-1);
    setKind("Hobby");
    const city = specificPlace(where) ? where.split(",")[0].trim() : "";
    setRequest({ city, hobby: value, hobbyCity: specificPlace(where) ? where : DEFAULT_HOBBY_CITY, key: request.key + 1 });
  }

  function choosePlace(value: string) {
    setPlace(value);
    if (kind === "Hobby" && hobby.trim()) chooseHobby(hobby.trim(), value);
  }

  function hobbyKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setHobbyOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHobbyIndex((hobbyIndex + step + hobbyMatches.length) % Math.max(1, hobbyMatches.length));
    } else if (event.key === "Enter" && hobbyOpen && hobbyMatches[hobbyIndex]) {
      event.preventDefault();
      chooseHobby(hobbyMatches[hobbyIndex]);
    } else if (event.key === "Enter" && hobbyText) {
      event.preventDefault();
      chooseHobby(hobbyText);
    } else if (event.key === "Escape") {
      setHobbyOpen(false);
    }
  }

  const hobbyCity = specificPlace(place) ? place : DEFAULT_HOBBY_CITY;
  const links = hobbyText ? hobbyLinks(hobbyText, hobbyCity) : [];

  return (
    <div className="content">
      <div className="visa-head discover-head">
        <div>
          <div className="eyebrow">Discover</div>
          <h1>Find the room where your next step happens.</h1>
        </div>
        <span className="notice" style={{ fontSize: 15, whiteSpace: "nowrap" }}>{filtered.length} of {events.length} events</span>
      </div>

      <div className="interest-row">
        <span>Your interests</span>
        {(life?.interests ?? []).map((item) => (
          <button type="button" key={item} className={`chip tappable${hobby === item && kind === "Hobby" ? " solid" : ""}`}
            onClick={() => chooseHobby(item, specificPlace(place) ? place : life?.city.trim() || place)}>{item}</button>
        ))}
        {life && life.interests.length === 0 && <Link href="/growth" className="notice">Add what you enjoy in Wellbeing and it will appear here.</Link>}
        {life?.city.trim() && life.interests.length > 0 && !specificPlace(place) && <span className="notice">Searching near {life.city.trim()}</span>}
      </div>

      <form className="filter-row discover-filters" onSubmit={searchNearby}>
        {(["All", "Hackathon", "Tech event", "Hobby"] as const).map((item) => (
          <button type="button" className={`filter ${kind === item ? "active" : ""}`} key={item} onClick={() => setKind(item)}>
            {item}
          </button>
        ))}
        <select id="eventPlace" aria-label="Location in the United States" className="filter" value={place} onChange={(event) => choosePlace(event.target.value)}>
          {placeOptions.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
        <div className="hobbybox" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHobbyOpen(false); }}>
          <input id="eventHobby" role="combobox" aria-label="Hobby or interest" aria-expanded={hobbyOpen} aria-controls="hobbyOptions" aria-autocomplete="list" autoComplete="off"
            className="filter" placeholder="Hobby: running, pickleball…" value={hobby}
            onFocus={() => setHobbyOpen(true)} onKeyDown={hobbyKeys}
            onChange={(event) => { setHobby(event.target.value); setHobbyOpen(true); setHobbyIndex(-1); }} />
          {hobbyOpen && (
            <ul id="hobbyOptions" role="listbox" className="hobbymenu">
              <li className="hobbymenu-label" role="presentation">Hobbies</li>
              {hobbyMatches.map((item, index) => (
                <li key={item} role="option" aria-selected={index === hobbyIndex}>
                  <button type="button" tabIndex={-1} className={index === hobbyIndex ? "on" : ""} onClick={() => chooseHobby(item)}>{item}</button>
                </li>
              ))}
              {hobbyMatches.length === 0 && (
                <li role="option" aria-selected={false}>
                  <button type="button" tabIndex={-1} onClick={() => chooseHobby(hobbyText)}>Search for &ldquo;{hobbyText}&rdquo;</button>
                </li>
              )}
            </ul>
          )}
        </div>
        <input aria-label="Search events" className="filter grow" placeholder="Search title, theme or location" value={query} onChange={(event) => setQuery(event.target.value)} />
      </form>

      {kind === "Hobby" && hobbyText && <h2 className="hobbytitle">{hobbyText} near {hobbyCity}</h2>}

      {loading && <p className="lead">Loading current event feeds…</p>}
      {error && <div className="alert"><strong>Could not load</strong><span>{error}</span></div>}

      {!loading && !error && (
        <div className="grid event-grid">
          {filtered.map((event, index) => {
            const saved = savedIds.includes(event.id);
            const featured = index === 0;
            return (
              <article className={`card event-card ${featured ? "featured" : ""}`} key={event.id}>
                <div className="card-head">
                  <span className="event-date">{event.dateLabel}</span>
                  {featured ? <span className="chip">Next up</span> : <span className="notice">{event.kind}</span>}
                </div>
                {featured && <span className="event-kind">{event.kind}, {event.online ? "online" : event.source === "Google Events" ? event.location : event.place || event.location}</span>}
                <h3>{event.title}</h3>
                {!featured && <p className="notice" style={{ margin: 0 }}>{event.online ? "Online" : event.source === "Google Events" ? event.location : event.place || event.location}</p>}
                {event.prizeLabel && <p className="notice" style={{ color: "var(--lime)", fontWeight: 700, margin: 0 }}>{event.prizeLabel}</p>}
                <div className="event-tags">
                  {event.themes.slice(0, 3).map((theme) => <span key={theme}>{theme}</span>)}
                  <span className="src">Source: {event.source}</span>
                </div>
                <div className="actions" style={{ marginTop: "auto", paddingTop: 14 }}>
                  <a className="btn primary" href={event.url} target="_blank" rel="noreferrer">View event</a>
                  <button className="btn secondary" onClick={() => saveEvent(event)}>{saved ? "Saved" : "Save"}</button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <p className="notice">
          {kind === "Hobby"
            ? "No listings came back for this hobby. Try the sites below."
            : "No events match these filters. Clear the search or select another category."}
        </p>
      )}

      {kind === "Hobby" && (
        <section className="hobbypanel">
          {links.length > 0 && (
            <>
              <h3>{filtered.length > 0 ? "More on these sites" : "Find it on these sites"}</h3>
              <div className="hobbylinks">
                {links.map((link) => (
                  <a key={link.site} className="card hobbylink" href={link.url} target="_blank" rel="noopener noreferrer">
                    <strong>{link.site}</strong>
                    <span>{link.note}</span>
                    <em>Open {hobbyText.toLowerCase()} on {link.site}</em>
                  </a>
                ))}
              </div>
              <p className="notice">These open a search on each site in a new tab. FocusBoth does not copy their listings, so what you see there is live. Change the city with the location menu.</p>
            </>
          )}
          {HOBBY_GROUPS.map((group) => (
            <div className="hobbygroup" key={group.label}>
              <span>{group.label}</span>
              <div className="filter-row">
                {group.items.map((item) => (
                  <button type="button" key={item} className={`filter ${item.toLowerCase() === hobbyText.toLowerCase() ? "active" : ""}`} onClick={() => chooseHobby(item)}>{item}</button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
