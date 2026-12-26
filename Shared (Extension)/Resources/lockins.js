/*
 * Lock-ins: set times when some sites, or all but some, are blocked. This file
 * is the part everything shares, and only works things out: reading a calendar,
 * finding the "lock in" events in it, and which mode each one means.
 *
 *   lockins-background.js  checks the calendar and keeps the plan
 *   lockins-page.js        blocks the page when the plan says so
 *   lockins-popup.js       starts one now, sets up modes and the calendar
 *
 * storage.sync   lockinModes     [{ id, name, kind: "only" | "except", sites: ["reddit.com"] }], the first is the usual one
 * storage.local  lockinCalendar  { url, events: [{ id, title, start, end }], checkedAt, error, big }
 *                lockinPlan      { list: [{ id, title, name, kind, sites, start, end }], checkedAt }
 */
globalThis.LockIns = (function () {
    const DAY = 86400000;
    const LOOK_AHEAD = 14 * DAY;
    const TITLE = /\block(?:ed)?[\s-]?in\b/i;

    const DEFAULT_MODES = [
        { id: 'usual', name: 'Usual', kind: 'only', sites: ['instagram.com', 'tiktok.com', 'youtube.com', 'reddit.com', 'x.com', 'facebook.com'] },
        { id: 'everything', name: 'Everything', kind: 'except', sites: ['calendar.google.com', 'docs.google.com'] },
    ];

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

    /** The "lock in" events of a calendar that end after `now` and start in the next two weeks. */
    function readCalendar(text, now) {
        const until = now + LOOK_AHEAD;
        // Long lines are folded onto the next one. A reminder inside an event can have its own title.
        const flat = text.replace(/\r?\n[ \t]/g, '').replace(/\r/g, '').replace(/BEGIN:VALARM[\s\S]*?END:VALARM\n?/g, '');
        const blocks = flat.split('BEGIN:VEVENT\n').slice(1).map(b => b.split('END:VEVENT')[0]);
        // Most of a calendar is something else, so only look closely at what might matter.
        const isOurs = b => { const m = /^SUMMARY[^:\n]*:(.*)$/m.exec(b); return !!m && TITLE.test(m[1]); };
        const uidOf = b => (/^UID:(.*)$/m.exec(b) || [])[1];
        const ours = new Set(blocks.filter(isOurs).map(uidOf));
        const events = blocks.filter(b => ours.has(uidOf(b))).map(readEvent).filter(e => e.start);

        const found = [];
        const add = (event, start) => {
            if (!TITLE.test(event.title) || event.cancelled) return;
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

    /** What a calendar title asks for: "lock in only: reddit", "lock in: Study", or just "lock in". */
    function modeFor(title, modes) {
        const rest = title.replace(TITLE, ' ');
        const list = /\b(only|except)\s*:\s*(.+)$/i.exec(rest);
        if (list) {
            const sites = readSites(list[2].replace(/\band\b/gi, ',')).filter(Boolean);
            if (sites.length) return { name: 'Lock-in', kind: list[1].toLowerCase(), sites };
        }
        const words = text => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
        const named = modes.filter(m => words(m.name).trim() && words(rest).includes(words(m.name)))
            .sort((a, b) => b.name.length - a.name.length)[0];
        const { name, kind, sites } = named || modes[0];
        return { name, kind, sites };
    }

    const readModes = stored => (Array.isArray(stored) && stored.length ? stored : DEFAULT_MODES);

    function blocks(entry, hostname) {
        const host = hostname.toLowerCase().replace(/\.$/, '');
        const listed = entry.sites.some(s => host === s || host.endsWith(`.${s}`) || (s === 'x.com' && /(^|\.)twitter\.com$/.test(host)));
        return entry.kind === 'except' ? !listed : listed;
    }

    /** Started from the popup rather than by an event, so there is no event to cancel it with. */
    const startedHere = entry => entry.id.startsWith('now@');

    /**
     * The new plan. The calendar has the last word: an event that is deleted,
     * moved or shortened takes its lock-in with it, even one under way. Changing
     * what a mode blocks waits for the next lock-in, and one started from the
     * popup runs to its end.
     */
    function makePlan(events, modes, before, now) {
        const running = before.filter(e => e.start <= now && e.end > now);
        const list = events.filter(e => e.end > now).map(({ id, title, start, end }) => {
            const old = running.find(e => e.id === id && e.title === title);
            const { name, kind, sites } = old || modeFor(title, modes);
            return { id, title, name, kind, sites, start, end };
        });
        return list.concat(running.filter(startedHere)).sort((a, b) => a.start - b.start);
    }

    const under = (list, now) => list.filter(e => e.start <= now && e.end > now).sort((a, b) => b.end - a.end);
    const ahead = (list, now) => list.filter(e => e.start > now);

    // --- Words ---

    const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    function day(ms, now) {
        const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
        if (days === 0) return 'today';
        if (days === 1) return 'tomorrow';
        return new Date(ms).toLocaleDateString([], days > 0 && days < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
    }
    /** "18:00", or "18:00 tomorrow"; midnight tonight still counts as today. */
    const until = (ms, now) => (day(ms - 1, now) === 'today' ? clock(ms) : `${clock(ms)} ${day(ms, now)}`);

    return { DEFAULT_MODES, readCalendar, readSite, readSites, readModes, modeFor, makePlan, startedHere, blocks, under, ahead, clock, day, until };
})();
