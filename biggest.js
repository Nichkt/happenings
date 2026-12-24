/* Biggest Events: date and ranking rules shared by the three web apps. */
'use strict';

(() => {
  const DAY = 86400000;
  const LIMITS = [1, 3, 5, 10];
  const DEFAULT_LIMIT = 3;
  const BATCH_DAYS = 3;
  const MAX_CANDIDATES = 100;
  const ISO = /^\d{4}-\d{2}-\d{2}$/;

  function epoch(s) {
    if (typeof s !== 'string' || !ISO.test(s)) return NaN;
    const [y, m, d] = s.split('-').map(Number);
    const date = new Date(0);
    date.setUTCFullYear(y, m - 1, d);
    date.setUTCHours(0, 0, 0, 0);
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.getTime() / DAY : NaN;
  }

  function iso(day) {
    return new Date(day * DAY).toISOString().slice(0, 10);
  }

  function date(s) {
    return Number.isFinite(epoch(s)) ? s : null;
  }

  function valid(range) {
    return !!range && Number.isFinite(epoch(range.from)) && Number.isFinite(epoch(range.to)) && range.from <= range.to;
  }

  function range(today) {
    return { from: today, to: today };
  }

  function weekend(today) {
    const t = epoch(today);
    const sunday = t + ((7 - new Date(t * DAY).getUTCDay()) % 7);
    return { from: iso(Math.max(sunday - 2, t)), to: iso(sunday) };
  }

  function batches(r) {
    if (!valid(r)) return [];
    const out = [];
    for (let day = epoch(r.from); day <= epoch(r.to); day += BATCH_DAYS) {
      out.push({ from: iso(day), to: iso(Math.min(day + BATCH_DAYS - 1, epoch(r.to))) });
    }
    return out;
  }

  function days(r) {
    if (!valid(r)) return [];
    const out = [];
    for (let day = epoch(r.from); day <= epoch(r.to); day++) out.push(iso(day));
    return out;
  }

  function safeUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
      const u = new URL(raw.trim());
      return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname ? u.href : null;
    } catch {
      return null;
    }
  }

  function text(o, k) {
    const v = o[k];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  }

  function number(o, k) {
    const v = o[k];
    if (typeof v !== 'string' && typeof v !== 'number') return null;
    const n = typeof v === 'number' ? v : Number(v.replace(/[, \t]/g, ''));
    return Number.isInteger(n) && n > 0 && n <= 100000000 ? n : null;
  }

  function candidates(events, r) {
    if (!valid(r)) return [];
    const seen = new Set();
    return events.filter((e) => e.start && e.end && e.start <= r.to && e.end >= r.from && !e.hidden)
      .sort((a, b) => Number(!!b.watch) - Number(!!a.watch) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
      .filter((e) => {
        const key = JSON.stringify([e.series || e.title, e.start, e.end, e.place]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_CANDIDATES)
      .map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end, place: e.place || null, url: safeUrl(e.url) }));
  }

  function prompt(context) {
    const { today, range: r, limit, area, city, zone, english } = context;
    return `You find the biggest public events by estimated people attending on each individual day in ${area}.
Today in ${city} is ${today}. The requested local dates are ${r.from} to ${r.to}, inclusive, in ${zone}.
Use Google Search for current, verifiable event dates and crowd-size evidence. Search beyond the supplied public calendar
candidates; they are hints, not exhaustive. Do not assume an event is happening just because it happened in a previous year.
Look for festivals, fairs, parades, markets, public celebrations and other large public gatherings, including major
concerts, sports and ticketed events when open to the public. Exclude cancelled events, private or invitation-only events,
and ordinary permanent attractions. No search for other cities or dates.${english ? ' For Tokyo, write in English, including event and place names.' : ''}
Return up to ${limit} different events per day, ranked by the best estimate of people attending THAT DAY, largest first.
For an event spanning days, estimate daily attendance, not the total across its run; list it on every day it occurs and
never count it twice on the same day. An event's official date is authoritative; never guess dates from previous years.
Give an audience estimate only when you can justify it: organizer or reliable news attendance figures, a credible recent
edition, ticket sales, or venue capacity with a clearly explained, conservative assumption. If using a prior edition,
say which year and that it is historical, not a count for this edition. Do not treat venue capacity as actual attendance.
If useful sources do not support a number, return no audience instead of inventing one; put such events after estimated ones.
Use whole positive integers, not strings. Explain the evidence and uncertainty in a short, plain basis, with source details
when available. Use a public event or evidence URL when available; never invent a URL. Omit fields with no reliable value.
Return JSON only, no prose or markdown: {"events":[{"id":"candidate id only if it matches","title":"event name",
"start":"YYYY-MM-DD","end":"YYYY-MM-DD","place":"venue, city","url":"https://...",
"audience":10000,"audienceLow":8000,"audienceHigh":12000,"basis":"short explanation with year or source"}]}.
Only title and start are required; id is only for a matching candidate and end defaults to start. audienceLow and audienceHigh are optional bounds,
never a total for a multi-day event. An empty search result is {"events":[]}; never invent events to fill a day.`;
  }

  function user(candidates) {
    return candidates.length ? 'Public calendar candidates (not exhaustive; use web search for current dates and more events):\n' +
      candidates.map((e) => `${e.id} | ${e.title} | ${e.start} to ${e.end} | ${e.place || ''} | ${e.url || ''}`).join('\n') :
      'Public calendar candidates: none available. Search the web for the requested dates.';
  }

  function parse(reply) {
    const list = Array.isArray(reply) ? reply : reply && Array.isArray(reply.events) ? reply.events : null;
    if (!list) return null;
    return list.flatMap((o) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return [];
      const title = text(o, 'title');
      const start = date(text(o, 'start'));
      const rawEnd = text(o, 'end');
      const end = rawEnd ? date(rawEnd) : start;
      if (!title || title.length < 3 || !start || !end || end < start) return [];
      const audience = number(o, 'audience');
      const low = number(o, 'audienceLow');
      const high = number(o, 'audienceHigh');
      const bounds = low !== null && high !== null && low <= high && (audience === null || (audience >= low && audience <= high));
      return [{
        title: title.slice(0, 180), start, end, place: text(o, 'place')?.slice(0, 180) || null, url: safeUrl(text(o, 'url')),
        audience, low: bounds ? low : null, high: bounds ? high : null, basis: text(o, 'basis')?.slice(0, 500) || null,
        id: text(o, 'id')?.slice(0, 100) || null,
      }];
    });
  }

  function normalize(t) {
    return String(t || '').normalize('NFD').replace(/\p{Mn}+/gu, '').toLowerCase().replace(/&/g, ' and ')
      .replace(/['’]s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function samePlace(a, b) {
    if (!a || !b) return true;
    const x = normalize(a);
    const y = normalize(b);
    return x === y || x.includes(y) || y.includes(x);
  }

  function titleKey(t) {
    const words = normalize(t).replace(/\bc-id\b/g, 'cid').replace(/\bboro ichi\b/g, 'boroichi').split(' ').filter(Boolean);
    const stop = new Set(['the', 'a', 'an', 'annual', 'free', 'at', 'of', 'in', 'on', 'and', 'for', 'to', 'with', 'presents', 'present', 'returns', 'return', 'edition', 'event']);
    return [...new Set(words.filter((w) => !stop.has(w) && !/^\d+(st|nd|rd|th)?$/.test(w) && !/^(19|20)\d\d$/.test(w))
      .map((w) => w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))];
  }

  function sameTitle(a, b) {
    const x = titleKey(a);
    const y = titleKey(b);
    if (!x.length || !y.length) return false;
    const shared = x.filter((w) => y.includes(w)).length;
    const smaller = Math.min(x.length, y.length);
    if (smaller >= 2 && shared / smaller >= 0.8) return true;
    return shared / new Set([...x, ...y]).size >= 0.6;
  }

  function enrich(events, known) {
    return events.map((e) => {
      const c = known.find((k) => e.start <= k.end && k.start <= e.end &&
        ((e.id && e.id === k.id) || (sameTitle(e.title, k.title) && samePlace(e.place, k.place))));
      return c ? { ...e, id: c.id, place: e.place || c.place, url: c.url || e.url } : e;
    });
  }

  function estimate(e) {
    return e.audience ?? (e.low != null && e.high != null ? Math.floor((e.low + e.high) / 2) : null);
  }

  function rank(events, r, limit) {
    if (!valid(r)) return [];
    const n = Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_LIMIT;
    const out = [];
    for (const day of days(r)) {
      const ordered = events.filter((e) => e.start <= day && e.end >= day)
        .sort((a, b) => Number(estimate(a) === null) - Number(estimate(b) === null) ||
          (estimate(b) || 0) - (estimate(a) || 0) || Number(!a.basis) - Number(!b.basis) ||
          Number(!a.url) - Number(!b.url) || a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
      const unique = [];
      for (const e of ordered) {
        const twin = unique.find((x) => sameTitle(e.title, x.title) && samePlace(e.place, x.place));
        if (!twin) unique.push(e);
        else if ((!twin.url && e.url) || (!twin.basis && e.basis)) {
          twin.url = twin.url || e.url;
          twin.basis = twin.basis || e.basis;
        }
      }
      out.push({ date: day, events: unique.slice(0, n) });
    }
    return out;
  }

  function audience(e) {
    const n = estimate(e);
    if (n === null) return 'Audience unknown';
    const fmt = (i) => new Intl.NumberFormat('en-US').format(i);
    if (e.low != null && e.high != null && e.low !== e.high) {
      return e.audience == null ? `Est. ${fmt(e.low)}–${fmt(e.high)} people` : `Est. ${fmt(n)} people (${fmt(e.low)}–${fmt(e.high)})`;
    }
    return `Est. ${fmt(n)} people`;
  }

  function grounding(metadata) {
    if (!metadata || typeof metadata !== 'object') return { sources: [], suggestions: null, queries: [] };
    const chunks = metadata.groundingChunks || metadata.grounding_chunks || [];
    const sources = [];
    for (const chunk of Array.isArray(chunks) ? chunks : []) {
      const web = chunk && chunk.web;
      if (!web) continue;
      const url = safeUrl(web.uri);
      if (url && !sources.some((s) => s.url === url)) sources.push({ url, title: text(web, 'title') || url });
    }
    const entry = metadata.searchEntryPoint || metadata.search_entry_point || {};
    const rawQueries = metadata.webSearchQueries || metadata.web_search_queries || [];
    const queries = (Array.isArray(rawQueries) ? rawQueries : []).filter((q) => typeof q === 'string' && q.trim());
    return { sources, suggestions: text(entry, 'renderedContent') || text(entry, 'rendered_content'), queries };
  }

  const api = { LIMITS, DEFAULT_LIMIT, BATCH_DAYS, MAX_CANDIDATES, date, valid, range, weekend, batches, days, safeUrl, candidates, prompt, user, parse, enrich, rank, estimate, audience, grounding };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HappeningsBiggest = api;
})();
