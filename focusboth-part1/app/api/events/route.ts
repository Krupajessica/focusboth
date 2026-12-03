import { NextRequest, NextResponse } from "next/server";
import { fetchConferences } from "@/lib/conference-feed";
import type { DiscoveryEvent } from "@/lib/event-types";
import { resolvePlace, US_STATES } from "@/lib/us-locations";

export const revalidate = 1800;
/** Google Events is read live and can take over ten seconds the first time a hobby is searched. */
export const maxDuration = 30;
/** Google Events returns ten events per page. Each page read is one SerpApi search. */
const GOOGLE_EVENT_PAGES = 1;

type DevpostHackathon = {
  id: number;
  title: string;
  url: string;
  open_state: string;
  displayed_location?: { icon?: string; location?: string };
  submission_period_dates?: string;
  themes?: Array<{ name: string }>;
  prize_amount?: string;
};

type TicketmasterEvent = {
  id: string;
  name: string;
  url: string;
  dates?: { start?: { localDate?: string; localTime?: string } };
  classifications?: Array<{ segment?: { name?: string }; genre?: { name?: string } }>;
  _embedded?: { venues?: Array<{ name?: string; city?: { name?: string }; state?: { stateCode?: string } }> };
};

function prizeText(value = "") {
  const match = value.match(/data-currency-value>([\d,.]+)/);
  const amount = match ? Number(match[1].replace(/,/g, "")) : 0;
  return amount > 0 ? `$${amount.toLocaleString()} prizes` : undefined;
}

async function fetchDevpostPage(status: "open" | "upcoming", page: number): Promise<DiscoveryEvent[]> {
  try {
    const params = new URLSearchParams({
      "status[]": status,
      order_by: "recently-added",
      page: String(page),
    });
    const response = await fetch(`https://devpost.com/api/hackathons?${params}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as { hackathons?: DevpostHackathon[] };
    return (payload.hackathons ?? []).map((event) => {
      const rawLocation = event.displayed_location?.location || "Online";
      const online =
        event.displayed_location?.icon === "globe" || /online/i.test(rawLocation);
      const resolved = resolvePlace(rawLocation, online);
      return {
        id: `devpost:${event.id}`,
        title: event.title,
        kind: "Hackathon",
        source: "Devpost",
        location: rawLocation,
        online: resolved.online,
        place: resolved.label,
        state: resolved.state,
        isUs: resolved.isUs,
        dateLabel: event.submission_period_dates || status,
        url: event.url,
        themes: (event.themes ?? []).map((theme) => theme.name),
        prizeLabel: prizeText(event.prize_amount),
      } satisfies DiscoveryEvent;
    });
  } catch {
    return [];
  }
}

async function fetchTicketmaster(city: string, keyword: string, kind: "Tech event" | "Hobby") {
  const apiKey = process.env.TICKETMASTER_API_KEY?.trim();
  if (!apiKey) return [] as DiscoveryEvent[];
  try {
    const params = new URLSearchParams({
      apikey: apiKey,
      countryCode: "US",
      size: "50",
      sort: "date,asc",
      keyword,
    });
    if (city) params.set("city", city);
    const response = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${params}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as { _embedded?: { events?: TicketmasterEvent[] } };
    return (payload._embedded?.events ?? []).map((event) => {
      const venue = event._embedded?.venues?.[0];
      const venueLabel = [venue?.name, venue?.city?.name, venue?.state?.stateCode]
        .filter(Boolean)
        .join(" · ");
      const cityState = [venue?.city?.name, venue?.state?.stateCode].filter(Boolean).join(", ");
      const resolved = resolvePlace(cityState || city, false);
      const classification = event.classifications?.[0];
      return {
        id: `ticketmaster:${event.id}`,
        title: event.name,
        kind,
        source: "Ticketmaster",
        location: venueLabel || city || "United States",
        online: false,
        place: resolved.label,
        state: resolved.state,
        isUs: true,
        dateLabel: [event.dates?.start?.localDate, event.dates?.start?.localTime].filter(Boolean).join(" · "),
        url: event.url,
        themes: [classification?.segment?.name, classification?.genre?.name].filter(Boolean) as string[],
      } satisfies DiscoveryEvent;
    });
  } catch {
    return [];
  }
}

type SerpEvent = {
  title?: string;
  link?: string;
  date?: { start_date?: string; when?: string };
  address?: string[];
  venue?: { name?: string; link?: string };
  ticket_info?: Array<{ link?: string }>;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Turns Google's "Dec 5" into a sortable time. Months already behind us are read as next year. */
function startTime(startDate = "") {
  const match = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})/.exec(startDate);
  const month = match ? MONTHS.indexOf(match[1].toLowerCase()) : -1;
  if (!match || month < 0) return Number.MAX_SAFE_INTEGER;
  const now = new Date();
  const year = now.getFullYear() + (month < now.getMonth() ? 1 : 0);
  return new Date(year, month, Number(match[2])).getTime();
}

/** Last outcome of the Google Events lookup, for troubleshooting. Never contains the key. */
let googleEventsStatus = "not requested";

/** Google's events results for one hobby in one city, read through SerpApi. Off unless SERPAPI_KEY is set. */
async function fetchGoogleEvents(hobby: string, cityState: string): Promise<DiscoveryEvent[]> {
  const apiKey = process.env.SERPAPI_KEY?.trim();
  if (!apiKey || !hobby || !cityState) return [];
  try {
    const readPage = async (page: number) => {
      const params = new URLSearchParams({
        engine: "google_events",
        q: `${/events?$/i.test(hobby) ? hobby : `${hobby} events`} in ${cityState}`,
        start: String(page * 10),
        api_key: apiKey,
      });
      const response = await fetch(`https://serpapi.com/search.json?${params}`, {
        next: { revalidate },
        signal: AbortSignal.timeout(15_000),
      });
      const payload = (await response.json().catch(() => ({}))) as { events_results?: SerpEvent[]; error?: string };
      return { response, payload };
    };
    // Pages are read together. A later page that fails or is empty only means fewer events.
    const pages = await Promise.allSettled(Array.from({ length: GOOGLE_EVENT_PAGES }, (_, page) => readPage(page)));
    if (pages[0].status === "rejected") throw pages[0].reason;
    const { response, payload: firstPayload } = pages[0].value;
    const seen = new Set<string>();
    const results = pages.flatMap((page) => (page.status === "fulfilled" && page.value.response.ok ? page.value.payload.events_results ?? [] : []))
      .filter((event) => {
        const key = `${event.title}|${event.date?.start_date}|${event.venue?.name}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const payload = { ...firstPayload, events_results: results };
    const first = results[0];
    googleEventsStatus = [
      `http ${response.status}`,
      `${results.length} results from ${pages.filter((page) => page.status === "fulfilled" && page.value.response.ok).length} of ${GOOGLE_EVENT_PAGES} pages`,
      `top-level fields: ${Object.keys(firstPayload).join(",")}`,
      first ? `event fields: ${Object.keys(first).join(",")}` : "",
      payload.error ? `error: ${payload.error.slice(0, 160)}` : "",
    ].filter(Boolean).join("; ");
    if (!response.ok) return [];
    const resolved = resolvePlace(cityState, false);
    const ordered = (payload.events_results ?? [])
      .map((event, position) => ({ event, position, time: startTime(event.date?.start_date) }))
      .sort((a, b) => a.time - b.time || a.position - b.position)
      .map((item) => item.event);
    return ordered.flatMap((event, index) => {
      if (!event.title) return [];
      const where = [...new Set([event.venue?.name, ...(event.address ?? [])].filter(Boolean))].join(" · ");
      // Google's event list rarely carries a direct page link, so fall back to Google's own listing for this event.
      const lookup = new URLSearchParams({ q: `${event.title} ${event.venue?.name ?? cityState}`, ibp: "htl;events" });
      const url = event.link || event.ticket_info?.find((ticket) => ticket.link)?.link || `https://www.google.com/search?${lookup}`;
      return [{
        id: `google:${hobby}:${cityState}:${index}:${event.title}`,
        title: event.title,
        kind: "Hobby",
        source: "Google Events",
        location: where || cityState,
        online: false,
        place: resolved.label || cityState,
        state: resolved.state,
        isUs: true,
        dateLabel: event.date?.when || event.date?.start_date || "Date on the event page",
        url,
        themes: [hobby],
      } satisfies DiscoveryEvent];
    });
  } catch (error) {
    googleEventsStatus = `failed: ${error instanceof Error ? error.name : "unknown"}`;
    return [];
  }
}

type EventbriteEvent = {
  title?: string;
  link?: string;
  start_date?: string;
  start_time?: string;
  address?: string[];
  venue?: { name?: string };
  online?: boolean;
  cancelled?: boolean;
};

let eventbriteStatus = "not requested";

/** Eventbrite's own search results for one hobby in one city, read through SerpApi (one search). Off unless SERPAPI_KEY is set. */
async function fetchEventbrite(hobby: string, cityState: string): Promise<DiscoveryEvent[]> {
  const apiKey = process.env.SERPAPI_KEY?.trim();
  if (!apiKey || !hobby || !cityState) return [];
  try {
    const [city, state = ""] = cityState.split(",").map((part) => part.trim());
    const location = [city, US_STATES[state.toUpperCase()] ?? state, "United States"].filter(Boolean).join(", ");
    const params = new URLSearchParams({ engine: "eventbrite", q: hobby, location, api_key: apiKey });
    const response = await fetch(`https://serpapi.com/search.json?${params}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(15_000),
    });
    const payload = (await response.json().catch(() => ({}))) as { events_results?: EventbriteEvent[]; error?: string };
    const results = payload.events_results ?? [];
    eventbriteStatus = [`http ${response.status}`, `${results.length} results`, payload.error ? `error: ${payload.error.slice(0, 160)}` : ""].filter(Boolean).join("; ");
    if (!response.ok) return [];
    const resolved = resolvePlace(cityState, false);
    return results
      .filter((event) => event.title && event.link && !event.cancelled && !event.online)
      .sort((a, b) => `${a.start_date} ${a.start_time}`.localeCompare(`${b.start_date} ${b.start_time}`))
      .map((event) => {
        const when = event.start_date ? new Date(`${event.start_date}T${event.start_time || "00:00"}:00`) : null;
        const dateLabel = when && !Number.isNaN(when.getTime())
          ? when.toLocaleString("en-US", event.start_time ? { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { weekday: "short", month: "short", day: "numeric" })
          : "Date on the event page";
        const where = [...new Set([event.venue?.name, ...(event.address ?? [])].filter(Boolean))].join(" · ");
        return {
          id: `eventbrite:${event.link}`,
          title: event.title as string,
          kind: "Hobby",
          source: "Eventbrite",
          location: where || cityState,
          online: false,
          place: resolved.label || cityState,
          state: resolved.state,
          isUs: true,
          dateLabel,
          url: event.link as string,
          themes: [hobby],
        } satisfies DiscoveryEvent;
      });
  } catch (error) {
    eventbriteStatus = `failed: ${error instanceof Error ? error.name : "unknown"}`;
    return [];
  }
}

export async function GET(request: NextRequest) {
  const city = request.nextUrl.searchParams.get("city")?.trim() ?? "";
  const hobby = request.nextUrl.searchParams.get("hobby")?.trim() || "workshop";
  const devpostRequests = (["open", "upcoming"] as const).flatMap((status) =>
    [1, 2, 3, 4, 5].map((page) => fetchDevpostPage(status, page)),
  );
  const hobbyCity = request.nextUrl.searchParams.get("hobbyCity")?.trim() ?? "";
  const [devpostPages, conferences, tech, hobbies, googleHobbies, eventbriteHobbies] = await Promise.all([
    Promise.all(devpostRequests),
    fetchConferences(revalidate),
    fetchTicketmaster(city, "technology conference", "Tech event"),
    fetchTicketmaster(city, hobby, "Hobby"),
    fetchGoogleEvents(hobby, hobbyCity),
    fetchEventbrite(hobby, hobbyCity),
  ]);
  const events = [...devpostPages.flat(), ...conferences, ...tech, ...eventbriteHobbies, ...googleHobbies, ...hobbies];
  const unique = Array.from(new Map(events.map((event) => [event.url, event])).values());
  return NextResponse.json({
    events: unique,
    fetchedAt: new Date().toISOString(),
    sources: {
      devpost: true,
      confsTech: true,
      ticketmaster: Boolean(process.env.TICKETMASTER_API_KEY?.trim()),
      googleEvents: Boolean(process.env.SERPAPI_KEY?.trim()),
      googleEventsStatus,
      eventbrite: Boolean(process.env.SERPAPI_KEY?.trim()),
      eventbriteStatus,
      googleSearch: false,
      instagram: false,
    },
  });
}
