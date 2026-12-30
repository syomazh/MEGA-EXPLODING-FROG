/*
 * Lock-ins: set times when some sites, or all but some, are blocked. This file
 * is the part everything shares, and only works things out: reading a calendar,
 * finding the events in it that start a lock-in, and which mode each one means.
 *
 *   lockins-background.js  checks the calendar and keeps the plan
 *   lockins-page.js        blocks the page, or hides parts of it, when the plan says so
 *   lockins-popup.js       starts one now, sets up modes and the calendar
 *
 * storage.sync   lockinModes     [{ id, name, kind: "only" | "except", sites: ["reddit.com"], limits, events, to }], an event that only says "lock in" starts the one called that, or else the first
 *                                `events`: names of events that start it, instead of its own name
 *                                `to`: where to go instead of a site it blocks
 * storage.local  lockinCalendar  { url, events: [{ id, title, start, end }], checkedAt, error, big }
 *                lockinPlan      { list: [{ id, title, name, kind, sites, limits, to, start, end }], checkedAt }
 *                lockinPace      how often this device looks at the calendar: a name in PACES
 *                `lockinUse:${id} ${site}`  { seconds, at }, time spent on a site with a limit during one lock-in
 *
 * `limits` is there when some of the sites aren't simply blocked (or, with
 * "except", simply open). By site, one of:
 *   { after: 10 }                              blocks it after 10 minutes there
 *   { hide: { youtubeShorts: 0, "<selector>": 5 }, names: { "<selector>": "Ads" } }
 *                                              hides parts of it, after so many minutes there
 */
globalThis.LockIns = (function () {
    const DAY = 86400000;
    const LOOK_AHEAD = 14 * DAY;
    const TITLE = /\block(?:ed|ing)?[\s_-]*in\b/i;

    const DEFAULT_MODES = [
        { id: 'usual', name: 'Lock in', kind: 'only', sites: ['instagram.com', 'tiktok.com', 'youtube.com', 'reddit.com', 'x.com', 'facebook.com'] },
        { id: 'everything', name: 'MEGA FOCUS', kind: 'except', sites: ['calendar.google.com', 'docs.google.com'] },
    ];

    /**
     * How often to look at the calendar. Each look fetches all of it, so this is
     * how soon a change is noticed against how much data that takes. In seconds:
     *   open        a page is opened or come back to, and the last look was this long ago
     *   stay        the same page stays on screen
     *   blocked     the same, for a page that a lock-in blocks: the event may have been deleted
     *   background  at any time, by the browser's own timer
     */
    const PACES = {
        quick: { open: 10, stay: 30, blocked: 30, background: 300 },
        balanced: { open: 60, stay: 300, blocked: 30, background: 300 },
        light: { open: 600, stay: 900, blocked: 120, background: 900 },
    };
    const readPace = stored => (Object.hasOwn(PACES, stored) ? stored : 'balanced');

    // --- Times ---

    // A wall clock time is kept as the UTC time that reads the same, so date
    // arithmetic on it never meets a clock change.
    const formats = new Map();
    function offsetAt(ms, zone) {
        if (!zone) return -new Date(ms).getTimezoneOffset() * 60000;
        if (!formats.has(zone)) {
            formats.set(zone, new Intl.DateTimeFormat('en-US', {
                timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
            }));
        }
        const p = {};
        formats.get(zone).formatToParts(ms).forEach(({ type, value }) => { p[type] = Number(value); });
        return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
    }
    function toReal(wall, zone) {
        if (zone === 'UTC') return wall;
        const guess = wall - offsetAt(wall, zone);
        const real = wall - offsetAt(guess, zone);
        // In the hour that a clock change skips, go by the time before it.
        return offsetAt(real, zone) === wall - real ? real : wall - offsetAt(wall - DAY, zone);
    }

    /** Null zone: this device's own. Outlook-style names aren't known here, so those count as local too. */
    function knownZone(name) {
        if (!name) return null;
        try { offsetAt(0, name); return name; } catch (e) { return null; }
    }

    // --- Reading one event ---

    function readTime(value, params) {
        const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
        if (!m) return null;
        const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
        const zone = m[7] ? 'UTC' : knownZone(params.TZID);
        return { wall, zone, allDay: !m[4], real: toReal(wall, zone) };
    }

    function readDuration(value) {
        const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
        if (!m || m[1] === '-') return 0;
        return ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 86400 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
    }

    const unescape = text => text.replace(/\\([\\;,nN])/g, (all, c) => (/n/i.test(c) ? ' ' : c));

    function readEvent(block) {
        const event = { title: '', uid: '', skip: [], extra: [] };
        block.split('\n').forEach(line => {
            const m = /^([A-Z-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:"]*))*):(.*)$/i.exec(line);
            if (!m) return;
            const params = {};
            (m[2].match(/[^=;]+=(?:"[^"]*"|[^;"]*)/g) || []).forEach(p => {
                const at = p.indexOf('=');
                params[p.slice(0, at).toUpperCase()] = p.slice(at + 1).replace(/"/g, '');
            });
            const value = m[3];
            switch (m[1].toUpperCase()) {
                case 'SUMMARY': event.title = unescape(value).trim(); break;
                case 'UID': event.uid = value.trim(); break;
                case 'STATUS': event.cancelled = value.trim() === 'CANCELLED'; break;
                case 'DTSTART': event.start = readTime(value, params); break;
                case 'DTEND': event.end = readTime(value, params); break;
                case 'DURATION': event.duration = readDuration(value); break;
                case 'RECURRENCE-ID': event.replaces = readTime(value, params); break;
                case 'EXDATE': event.skip.push(...value.split(',').map(v => readTime(v, params)).filter(Boolean)); break;
                case 'RDATE': event.extra.push(...value.split(',').map(v => readTime(v, params)).filter(Boolean)); break;
                case 'RRULE':
                    event.rule = {};
                    value.trim().split(';').forEach(p => { const [k, v] = p.split('='); event.rule[k.toUpperCase()] = v; });
            }
        });
        return event;
    }

    // --- Repeats ---

    const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const numbers = text => (text ? text.split(',').map(Number) : null);

    /** The days of one month that a monthly or yearly rule picks, in order. */
    function daysOfMonth(year, month, byDay, byMonthDay, fallback) {
        const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
        const days = [];
        for (let day = 1; day <= length; day++) {
            if (byMonthDay && !byMonthDay.some(n => (n > 0 ? n : length + 1 + n) === day)) continue;
            if (byDay) {
                const weekday = (first + day - 1) % 7;
                const nth = Math.ceil(day / 7);
                const nthLast = -Math.ceil((length - day + 1) / 7);
                if (!byDay.some(d => d.weekday === weekday && (!d.nth || d.nth === nth || d.nth === nthLast))) continue;
            }
            if (!byDay && !byMonthDay && day !== fallback) continue;
            days.push(day);
        }
        return days;
    }

    /** Wall clock starts of a repeating event, in order, up to `until`. */
    function repeats(event, until) {
        const { rule, start } = event;
        const every = Math.max(1, Number(rule.INTERVAL) || 1);
        const count = Number(rule.COUNT) || Infinity;
        const stop = rule.UNTIL ? readTime(rule.UNTIL, {}) : null;
        const months = numbers(rule.BYMONTH);
        const monthDays = numbers(rule.BYMONTHDAY);
        const places = numbers(rule.BYSETPOS);
        const byDay = rule.BYDAY ? rule.BYDAY.split(',').map(d => ({ weekday: WEEKDAYS.indexOf(d.slice(-2)), nth: Number(d.slice(0, -2)) || 0 })) : null;
        const first = new Date(start.wall);
        const time = start.wall % DAY;
        const midnight = start.wall - time;
        const found = [];
        const pick = days => (places ? places.map(p => days[p > 0 ? p - 1 : days.length + p]).filter(d => d !== undefined).sort((a, b) => a - b) : days);
        const monthOk = wall => !months || months.includes(new Date(wall).getUTCMonth() + 1);

        // One round is a day, week, month or year of the rule; it gives that round's midnights.
        const rounds = {
            DAILY: n => {
                const day = midnight + n * every * DAY;
                const d = new Date(day);
                const fits = monthOk(day)
                    && (!byDay || byDay.some(b => b.weekday === d.getUTCDay()))
                    && (!monthDays || daysOfMonth(d.getUTCFullYear(), d.getUTCMonth(), null, monthDays).includes(d.getUTCDate()));
                return { at: day, days: fits ? [day] : [] };
            },
            WEEKLY: n => {
                const weekStart = Math.max(0, WEEKDAYS.indexOf(rule.WKST || 'MO'));
                const week = midnight - ((first.getUTCDay() - weekStart + 7) % 7) * DAY + n * every * 7 * DAY;
                const wanted = byDay ? byDay.map(b => b.weekday) : [first.getUTCDay()];
                return { at: week, days: pick([0, 1, 2, 3, 4, 5, 6].filter(i => wanted.includes((weekStart + i) % 7)).map(i => week + i * DAY).filter(monthOk)) };
            },
            MONTHLY: n => {
                const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n * every, 1));
                const days = monthOk(d.getTime()) ? daysOfMonth(d.getUTCFullYear(), d.getUTCMonth(), byDay, monthDays, first.getUTCDate()) : [];
                return { at: d.getTime(), days: pick(days.map(day => d.getTime() + (day - 1) * DAY)) };
            },
            YEARLY: n => {
                const year = first.getUTCFullYear() + n * every;
                const days = (months || [first.getUTCMonth() + 1]).slice().sort((a, b) => a - b)
                    .flatMap(m => daysOfMonth(year, m - 1, byDay, monthDays, first.getUTCDate()).map(day => Date.UTC(year, m - 1, day)));
                return { at: Date.UTC(year, 0, 1), days: pick(days) };
            },
        };
        const round = rounds[rule.FREQ];
        if (!round) return [start.wall];

        for (let n = 0; n < 40000; n++) {
            const { at, days } = round(n);
            if (at > until) break;
            for (const day of days) {
                const wall = day + time;
                if (wall < start.wall) continue;
                if (stop && (stop.allDay ? day > stop.wall : toReal(wall, start.zone) > stop.real)) return found;
                found.push(wall);
                if (found.length >= count) return found;
            }
        }
        return found;
    }

    /** The events of a calendar that start a lock-in, end after `now` and begin in the next two weeks. */
    function readCalendar(text, now, modes) {
        const isLockIn = title => !!modeFor(title, modes);
        const until = now + LOOK_AHEAD;
        // Long lines are folded onto the next one. A reminder inside an event can have its own title.
        const flat = text.replace(/\r?\n[ \t]/g, '').replace(/\r/g, '').replace(/BEGIN:VALARM[\s\S]*?END:VALARM\n?/g, '');
        const blocks = flat.split('BEGIN:VEVENT\n').slice(1).map(b => b.split('END:VEVENT')[0]);
        // Most of a calendar is something else, so only look closely at what might matter.
        const isOurs = b => { const m = /^SUMMARY[^:\n]*:(.*)$/m.exec(b); return !!m && isLockIn(unescape(m[1]).trim()); };
        const uidOf = b => (/^UID:(.*)$/m.exec(b) || [])[1];
        const ours = new Set(blocks.filter(isOurs).map(uidOf));
        const events = blocks.filter(b => ours.has(uidOf(b))).map(readEvent).filter(e => e.start);

        const found = [];
        const add = (event, start) => {
            if (event.cancelled || !isLockIn(event.title)) return;
            const { start: first, end: last } = event;
            let end;
            if (first.allDay) {
                const length = last ? last.wall - first.wall : event.duration || DAY;
                end = toReal(start.wall + length, null);
            } else end = start.real + (last ? last.real - first.real : event.duration || 0);
            if (end > now && start.real < until && end > start.real) found.push({ id: `${event.uid}@${start.real}`, title: event.title, start: start.real, end });
        };

        // One date of a repeating event that was moved, renamed or removed is a separate event that replaces it.
        const replaced = new Set(events.filter(e => e.replaces).map(e => `${e.uid}@${e.replaces.real}`));
        events.forEach(event => {
            if (event.replaces || (!event.rule && !event.extra.length)) return add(event, event.start);
            const { zone } = event.start;
            const skip = new Set(event.skip.map(s => s.real));
            const skipDays = new Set(event.skip.filter(s => s.allDay).map(s => s.wall));
            const walls = event.rule ? repeats(event, until + DAY) : [event.start.wall];
            const starts = walls.map(wall => ({ wall, real: toReal(wall, zone) })).concat(event.extra);
            starts.forEach(start => {
                if (skip.has(start.real) || skipDays.has(start.wall - (start.wall % DAY)) || replaced.has(`${event.uid}@${start.real}`)) return;
                add(event, start);
            });
        });
        return found.sort((a, b) => a.start - b.start);
    }

    // --- Sites and modes ---

    /** "https://www.Reddit.com/r/all" and "reddit" both become "reddit.com"; null when it is no site. */
    function readSite(text) {
        let site = String(text).trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^\*\./, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.$/, '');
        if (!site) return null;
        if (site === 'twitter') site = 'x.com';
        if (!site.includes('.') && site !== 'localhost') site += '.com';
        try {
            const host = new URL(`https://${site}`).hostname;
            return /^[a-z0-9.-]+$/.test(host) ? host : null;
        } catch (e) { return null; }
    }
    const readSites = text => [...new Set(text.split(/[\s,]+/).filter(Boolean).map(readSite))];

    // Capitals, accents, punctuation and spaces don't matter: "Deep  work!" is "deepwork".
    const plain = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    const nameKey = text => plain(text).replace(/[^\p{L}\p{N}]+/gu, '');

    /** One letter missing, extra, wrong or swapped with the next. Not in short names, nor in ones like "Math 51". */
    function isTypo(a, b) {
        if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0] || /\p{N}/u.test(a + b)) return false;
        let i = 0;
        while (i < a.length && a[i] === b[i]) i++;
        const rest = (text, from) => text.slice(from);
        return rest(a, i + 1) === rest(b, i + 1) || rest(a, i + 1) === rest(b, i) || rest(a, i) === rest(b, i + 1)
            || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, i + 2) === rest(b, i + 2));
    }

    /** The names of events that start a mode without saying "lock in". */
    const eventsOf = mode => (mode.events && mode.events.length ? mode.events : [mode.name]);
    const readEvents = list => [...new Set((Array.isArray(list) ? list : []).map(e => String(e).trim().slice(0, 60)).filter(nameKey))].slice(0, 10);

    /**
     * What a calendar title asks for: "lock in only: reddit", "lock in: Study",
     * just "lock in", or "Study" by itself. Null when it is some other event.
     */
    function modeFor(title, modes) {
        const called = (text, names) => {
            const key = nameKey(text);
            if (!key) return undefined;
            return modes.find(m => names(m).some(n => nameKey(n) === key)) || modes.find(m => names(m).some(n => isTypo(nameKey(n), key)));
        };
        if (!TITLE.test(title)) {
            const mode = called(title, eventsOf);
            return mode ? rulesOf(mode) : null;
        }
        const rest = title.replace(TITLE, ' ');
        const list = /\b(only|except)\s*:\s*(.+)$/i.exec(rest);
        if (list) {
            const sites = readSites(list[2].replace(/\band\b/gi, ',')).filter(Boolean);
            if (sites.length) return { name: 'Lock-in', kind: list[1].toLowerCase(), sites };
        }
        const names = m => [m.name, ...(m.events || [])];
        const words = text => ` ${plain(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
        const inside = modes.flatMap(m => names(m).map(name => ({ m, name: words(name) })))
            .filter(({ name }) => name.trim() && words(rest).includes(name)).sort((a, b) => b.name.length - a.name.length)[0];
        const named = called(rest, names) || (inside && inside.m);
        return rulesOf(named || modes.find(m => names(m).some(n => nameKey(n) === 'lockin')) || modes[0]);
    }

    /** What a lock-in keeps of its mode. */
    const rulesOf = ({ name, kind, sites, limits, to }) => ({ name, kind, sites, ...(limits && { limits }), ...(to && { to }) });

    /** "docs.google.com/document/u/0" from any way of writing it; null when it is no address. */
    function readAddress(text) {
        const typed = String(text || '').trim();
        if (!typed || typed.length > 2000) return null;
        try {
            const url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
            if (!readSite(url.hostname) || !url.hostname.includes('.')) return null;
            return (url.protocol === 'http:' ? url.href : url.href.slice('https://'.length)).replace(/^([^/]+)\/$/, '$1');
        } catch (e) { return null; }
    }
    /** The site an address is about when it is a whole site rather than one page of it, or null. */
    function siteOfAddress(address) {
        const url = new URL(/^https?:/i.test(address) ? address : `https://${address}`);
        return url.pathname === '/' && !url.search ? readSite(url.hostname) : null;
    }

    /** Only what makes sense of `limits` from another device, for these sites; undefined when that is nothing. */
    function readLimits(limits, sites) {
        const minutes = (n, least) => Number.isInteger(n) && n >= least && n <= 1440;
        const good = {};
        sites.forEach(site => {
            const { after, hide, names } = (limits && limits[site]) || {};
            if (minutes(after, 1)) good[site] = { after };
            else if (hide && typeof hide === 'object') {
                const parts = Object.entries(hide).filter(([, n]) => minutes(n, 0));
                const called = parts.map(([part]) => [part, (names || {})[part]]).filter(([, name]) => typeof name === 'string');
                if (parts.length) good[site] = { hide: Object.fromEntries(parts), names: Object.fromEntries(called) };
            }
        });
        return Object.keys(good).length ? good : undefined;
    }

    /** Only what makes sense of modes from another device; undefined when that is nothing. */
    function cleanModes(list) {
        const good = (Array.isArray(list) ? list : []).filter(m => m && typeof m.name === 'string' && nameKey(m.name) && Array.isArray(m.sites)).slice(0, 50).map((m, i) => {
            const sites = [...new Set(m.sites.map(readSite).filter(Boolean))];
            const limits = readLimits(m.limits, sites);
            const events = readEvents(m.events);
            const to = readAddress(m.to);
            return { id: typeof m.id === 'string' && /^\w{1,20}$/.test(m.id) ? m.id : `m${i}`, name: m.name.slice(0, 30), kind: m.kind === 'except' ? 'except' : 'only', sites, ...(limits && { limits }), ...(events.length && { events }), ...(to && { to }) };
        }).filter((m, i, all) => (m.sites.length || m.kind === 'except') && all.findIndex(o => o.id === m.id) === i);
        return good.length ? good : undefined;
    }

    // What the default modes were called before they had the names of the events that start them
    const OLD_NAMES = { usual: 'Usual', everything: 'Everything' };
    function readModes(stored) {
        if (!Array.isArray(stored) || !stored.length) return DEFAULT_MODES;
        return stored.map(m => {
            const now = DEFAULT_MODES.find(d => d.id === m.id && m.name === OLD_NAMES[d.id]);
            const isTaken = now && stored.some(o => nameKey(o.name) === nameKey(now.name));
            return now && !isTaken ? { ...m, name: now.name } : m;
        });
    }

    /** Whether "www.reddit.com" is part of the site "reddit.com". */
    const covers = (site, host) => host === site || host.endsWith(`.${site}`) || (site === 'x.com' && /(^|\.)twitter\.com$/.test(host));

    /**
     * What a lock-in does to a page: null for nothing, or { site, after, to } or
     * { site, hide, names }. `to` is where to go instead of being blocked.
     */
    function ruleFor(entry, hostname) {
        const host = hostname.toLowerCase().replace(/\.$/, '');
        // With both google.com and docs.google.com listed, the closer one counts.
        const [site] = entry.sites.filter(s => covers(s, host)).sort((a, b) => b.length - a.length);
        const limit = site && entry.limits && entry.limits[site];
        if (limit && limit.hide) return { site, ...limit };
        if (!limit && (entry.kind === 'except') !== !site) return null;
        const rule = { site: site || host, after: limit ? limit.after : 0 };
        if (!entry.to) return rule;
        // Where it sends you stays open, unless that is one of the sites it blocks.
        const target = siteOfAddress(entry.to);
        if (!target || !covers(target, host)) return { ...rule, to: entry.to };
        return site ? rule : null;
    }

    const useKey = (entry, site) => `lockinUse:${entry.id} ${site}`;

    /** Started from the popup rather than by an event, so there is no event to cancel it with. */
    const startedHere = entry => entry.id.startsWith('now@');

    /**
     * The new plan. The calendar has the last word: an event that is deleted,
     * moved or shortened takes its lock-in with it, even one under way, and a
     * change to its mode counts at once. One started from the popup runs to its
     * end as it was.
     */
    function makePlan(events, modes, before, now) {
        const running = before.filter(e => e.start <= now && e.end > now);
        const list = events.filter(e => e.end > now).map(({ id, title, start, end }) => ({ id, title, rules: modeFor(title, modes), start, end }))
            .filter(e => e.rules).map(({ rules, ...e }) => ({ ...e, ...rules }));
        return list.concat(running.filter(startedHere)).sort((a, b) => a.start - b.start);
    }

    const under = (list, now) => list.filter(e => e.start <= now && e.end > now).sort((a, b) => b.end - a.end);
    const ahead = (list, now) => list.filter(e => e.start > now);

    // --- Words ---

    /** What to call a lock-in: its event's own name, or its mode's when it was started from the popup. */
    function called({ title, name }) {
        const words = (title || '').trim() || name;
        return words.length > 40 ? `${words.slice(0, 39).trimEnd()}…` : words;
    }

    const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    function day(ms, now) {
        const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
        if (days === 0) return 'today';
        if (days === 1) return 'tomorrow';
        return new Date(ms).toLocaleDateString([], days > 0 && days < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
    }
    /** "18:00", or "18:00 tomorrow"; midnight tonight still counts as today. */
    const until = (ms, now) => (day(ms - 1, now) === 'today' ? clock(ms) : `${clock(ms)} ${day(ms, now)}`);

    const LINE_BEFORE = 6 * 3600000;
    /** The line in the popup: the lock-in that is on, or one that is close. '' when there is neither. */
    function line(list, now) {
        const [current] = under(list, now);
        const [next] = ahead(list, now);
        if (current) return `${called(current)} until ${until(current.end, now)}`;
        return next && next.start - now < LINE_BEFORE ? `${called(next)} starts at ${until(next.start, now)}` : '';
    }

    return { DEFAULT_MODES, PACES, readPace, readCalendar, readSite, readSites, readModes, readLimits, readAddress, siteOfAddress, cleanModes, readEvents, eventsOf, nameKey, rulesOf, modeFor, makePlan, startedHere, covers, ruleFor, useKey, under, ahead, called, clock, day, until, line };
})();
