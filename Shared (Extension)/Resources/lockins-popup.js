/*
 * Lock-ins, in the popup: an icon in the header opens one panel with a quick
 * start, what is coming up, the modes and the calendar. The popup itself only
 * gets a line under the title while a lock-in is on or close. See lockins.js.
 */
document.addEventListener('DOMContentLoaded', function () {
    const TEXT = {
        title: 'Lock in',
        now: (name, until) => `${name} until ${until}`,
        lineNow: until => `Locked in until ${until}`,
        lineSoon: start => `Lock-in starts at ${start}`,
        start: 'Start',
        sure: until => `Lock in until ${until}`,
        noWayBack: 'Once it starts, it can’t be stopped early.',
        otherDevice: 'Lock in your other devices too',
        coming: 'Coming up',
        plan: 'Plan one',
        nothing: 'Nothing planned. Add an event called “lock in”, or named after a mode, to your calendar.',
        modes: 'Modes',
        add: 'New',
        modesHelp: (other, first) => `A calendar event called “${other}” starts that mode, and one called “lock in” starts ${first}. Capitals, spaces and small typos don’t matter.`,
        events: 'Started by events called',
        blocked: 'When a site is blocked',
        blockedChoices: { screen: 'Show that I’m locked in', to: 'Redirect to…' },
        siteChoices: {
            only: { all: 'Block it', after: 'Block it after', hide: 'Hide parts of it' },
            except: { all: 'Leave it open', after: 'Block it after', hide: 'Hide parts of it' },
        },
        siteStates: { only: 'blocked', except: 'open' },
        after: minutes => (minutes ? `after ${minutes} min` : 'right away'),
        parts: count => (count ? `${count} ${count === 1 ? 'part' : 'parts'} hidden` : 'no parts yet'),
        allParts: count => `Show all ${count}`,
        noParts: site => `Nothing to choose from yet. Open ${site}, pick what to hide with “Pick…”, and it will be listed here.`,
        dropSite: site => `Remove ${site}`,
        addSite: 'Add a site',
        calendar: 'Google Calendar',
        connectHelp: 'Events called “lock in”, or named after a mode, then start by themselves. Paste your calendar’s “Secret address in iCal format”:',
        where: 'Where to find it',
        whereSteps: 'On a computer, open Google Calendar’s settings, click your calendar on the left, then scroll down to “Integrate calendar”.',
        openSettings: 'Open the settings',
        connect: 'Connect',
        connecting: 'Connecting…',
        checked: ago => `Connected, checked ${ago}`,
        pace: 'How often to check',
        paces: {
            quick: ['Quick', 'Notices a change within about 30 seconds. Uses the most data.'],
            balanced: ['Balanced', 'Checks when you open or switch to a page, and every 5 minutes.'],
            light: ['Light', 'Checks about every 15 minutes. Uses the least data.'],
        },
        size: megabytes => ` Each check loads up to ${megabytes} MB.`,
        phone: 'Add a device',
        errors: {
            notALink: 'That isn’t the secret address. It starts with https://calendar.google.com/calendar/ical/ and ends with .ics.',
            permission: 'Firefox still needs your OK to read calendar.google.com.',
            gone: 'Google doesn’t know this address. Copy the secret one again.',
            offline: 'Couldn’t reach Google Calendar.',
        },
    };
    const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M9 15l2 2 4-4"/></svg>';
    const ORIGIN = 'https://calendar.google.com/*';
    const SETTINGS_URL = 'https://calendar.google.com/calendar/u/0/r/settings';
    const SETUP = 'setup1'; // what the text from another device started with before share-popup.js
    const LENGTHS = [[30, '30 min'], [60, '1 hour'], [90, '1½ hours'], [120, '2 hours'], [180, '3 hours'], [240, '4 hours']];
    const LINE_BEFORE = 6 * 3600000;
    const MINUTES = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120];

    // The parts of a site that show first when choosing what to hide; the rest are behind "Show all".
    const MAIN_PARTS = new Set([
        'youtubeShorts', 'youtubeRecVids', 'youtubeRelated', 'youtubeComments', 'xTimeline', 'xForYou', 'xExplore', 'xReplies',
        'facebookFeed', 'facebookReels', 'facebookStories', 'facebookNotifications', 'linkedinFeed', 'linkedinNews', 'linkedinNotifications',
        'instagramFeed', 'instagramStories', 'instagramReels', 'instagramExplore', 'whatsappStatus', 'whatsappChannels', 'whatsappCommunities',
        'googleAIOverview', 'redditFeed', 'redditPopular', 'redditRelated', 'redditNotification',
    ]);
    // Read now: popup.js clears its page when the tab isn't a website.
    const PART_NAMES = new Map(elementsThatCanBeHidden.filter(item => item !== 'googleBackground').map(item => {
        const label = document.querySelector(`label[for="${item}Toggle"]`);
        return [item, label && label.textContent.trim()];
    }).filter(([, name]) => name));

    let modes = LockIns.DEFAULT_MODES;
    let plan = { list: [], checkedAt: 0 };
    let calendar = {};
    let pace = LockIns.readPace();
    let panel = null;
    let allPicks = {};      // site -> what was picked there with "Pick…"
    let editing = null;     // id of the mode being edited, or 'new'
    let saveEdits = null;   // saves what is in the editor so far, if it can be
    let sharing = false;    // the code for the phone is showing
    let justStarted = null; // { name, end }, to offer it to the calendar
    let chosen = { mode: null, minutes: 60 };

    /** h('p', { className: 'x' }, 'text', child) */
    function h(tag, props, ...children) {
        const el = document.createElement(tag);
        Object.entries(props || {}).forEach(([k, v]) => {
            if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
            else if (k in el) el[k] = v;
            else el.setAttribute(k, v);
        });
        el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
        return el;
    }
    const link = (text, onclick, extra) => h('button', { type: 'button', className: 'lockin-link', onclick, ...extra }, text);
    const send = message => new Promise(done => chrome.runtime.sendMessage(message, ok => { void chrome.runtime.lastError; done(ok); }));
    const visit = url => chrome.tabs.create({ url });
    const connected = () => !!calendar.url && calendar.checkedAt > 0;

    // Two for the same thing, one from here and one from the calendar, read as one.
    const once = list => list.filter((e, i) => list.findIndex(o => o.name === e.name && Math.abs(o.end - e.end) < 60000 && Math.abs(o.start - e.start) < 3600000) === i);

    function eventUrl(title, start, end) {
        const stamp = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
        return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(start)}/${stamp(end)}` })}`;
    }

    // --- The parts of the panel ---

    function currentPart(now) {
        const current = once(LockIns.under(plan.list, now));
        if (!current.length) return null;
        return h('div', { className: 'lockin-now', role: 'status' }, current.map(e => h('p', {}, h('strong', {}, TEXT.now(e.name, LockIns.until(e.end, now))), h('span', { className: 'lockin-quiet' }, summary(e)))));
    }

    function startPart() {
        const mode = h('select', { className: 'shadcn-input', 'aria-label': 'Mode' }, modes.map(m => h('option', { value: m.id }, m.name)));
        mode.value = modes.some(m => m.id === chosen.mode) ? chosen.mode : modes[0].id;
        const length = h('select', { className: 'shadcn-input', 'aria-label': 'For how long' }, LENGTHS.map(([minutes, name]) => h('option', { value: minutes }, name)));
        length.value = chosen.minutes;
        const hint = h('p', { className: 'lockin-quiet', hidden: true }, TEXT.noWayBack);
        const button = h('button', { type: 'button', className: 'feature-panel-done', onclick: begin }, TEXT.start);
        let sure = false;
        const reset = () => { sure = false; hint.hidden = true; button.textContent = TEXT.start; chosen = { mode: mode.value, minutes: Number(length.value) }; };
        mode.addEventListener('change', reset);
        length.addEventListener('change', reset);
        async function begin() {
            const now = Date.now();
            const end = now + Number(length.value) * 60000;
            // There is no undoing it, so ask once, with the time it means.
            if (!sure) {
                sure = true;
                hint.hidden = false;
                button.textContent = TEXT.sure(LockIns.until(end, now));
                return;
            }
            const name = modes.find(m => m.id === mode.value).name;
            justStarted = { name, start: now, end };
            await send({ type: 'lockinStart', mode: mode.value, minutes: Number(length.value) });
        }
        const offer = justStarted && justStarted.end > Date.now()
            && h('p', {}, link(TEXT.otherDevice, () => visit(eventUrl(`Lock in: ${justStarted.name}`, justStarted.start, justStarted.end))));
        return h('section', { className: 'settings-section' }, h('div', { className: 'lockin-start' }, mode, length, button), hint, offer);
    }

    function comingPart(now) {
        const list = once(LockIns.ahead(plan.list, now)).slice(0, 4);
        if (!connected() && !list.length) return null;
        const hour = Math.ceil(now / 3600000) * 3600000;
        return h('section', { className: 'settings-section' },
            heading(TEXT.coming, link(TEXT.plan, () => visit(eventUrl('Lock in', hour, hour + 3600000)))),
            list.length ? h('ul', { className: 'lockin-list' }, list.map(e => h('li', {},
                h('span', {}, `${when(e, now)}`),
                h('span', { className: 'lockin-quiet' }, e.name)))) : h('p', { className: 'lockin-quiet' }, TEXT.nothing));
    }
    function when(e, now) {
        const day = LockIns.day(e.start, now);
        const sameDay = LockIns.day(e.end - 1, now) === day;
        return `${day[0].toUpperCase()}${day.slice(1)} ${LockIns.clock(e.start)} – ${sameDay ? LockIns.clock(e.end) : LockIns.until(e.end, now)}`;
    }

    const heading = (text, ...links) => h('h4', { className: 'settings-section-heading' }, h('span', {}, text), h('span', { className: 'lockin-links' }, links));

    function summary({ kind, sites }) {
        const few = sites.slice(0, 2).map(s => s.replace(/^([^.]+)\.com$/, '$1')).join(', ') + (sites.length > 2 ? ` +${sites.length - 2}` : '');
        return kind === 'only' ? few : few ? `all but ${few}` : 'every site';
    }

    function modesPart() {
        return h('section', { className: 'settings-section' },
            heading(TEXT.modes, link(TEXT.add, () => edit('new'), { className: 'lockin-link lockin-add' })),
            h('ul', { className: 'lockin-list lockin-modes' }, modes.map(m => h('li', {},
                h('button', { type: 'button', className: 'lockin-mode', 'aria-expanded': String(editing === m.id), onclick: () => edit(m.id) },
                    h('span', {}, m.name), h('span', { className: 'lockin-quiet' }, summary(m))),
                editing === m.id && modeEditor(m))),
            editing === 'new' && h('li', {}, modeEditor({ id: 'new', name: '', kind: 'only', sites: [] }))),
            modes.length > 1 && h('p', { className: 'lockin-quiet' }, TEXT.modesHelp(LockIns.eventsOf(modes[1])[0], modes[0].name)));
    }

    function edit(id) {
        leaveEditor();
        editing = editing === id ? null : id;
        draw();
        const field = panel.querySelector('.lockin-editor input');
        if (field && editing === 'new') field.focus();
        if (field) field.closest('.lockin-editor').scrollIntoView({ block: 'nearest' });
    }

    function leaveEditor() {
        if (saveEdits) saveEdits();
        saveEdits = null;
    }
    // The popup closes as soon as something else is clicked.
    window.addEventListener('pagehide', leaveEditor);

    /** Saves as you go, so leaving it any way keeps the changes. Save also says what is missing. */
    function modeEditor(mode) {
        const isNew = mode.id === 'new';
        const id = isNew ? `m${Date.now().toString(36)}` : mode.id;
        const others = () => modes.filter(m => m.id !== id);
        const name = h('input', { type: 'text', className: 'shadcn-input', value: mode.name, placeholder: 'Name', maxLength: 30, 'aria-label': 'Name of the mode' });
        const kind = h('select', { className: 'shadcn-input', 'aria-label': 'What it blocks' },
            h('option', { value: 'only' }, 'Block these sites'), h('option', { value: 'except' }, 'Block all but these sites'));
        kind.value = mode.kind;
        const events = h('input', { type: 'text', className: 'shadcn-input', value: (mode.events || []).join(', '), placeholder: mode.name, autocomplete: 'off', 'aria-label': `${TEXT.events} (with a comma between them)` });
        name.addEventListener('input', () => { events.placeholder = name.value; });
        const blocked = h('select', { className: 'shadcn-input' }, Object.entries(TEXT.blockedChoices).map(([value, text]) => h('option', { value }, text)));
        blocked.value = mode.to ? 'to' : 'screen';
        const to = h('input', { type: 'text', className: 'shadcn-input', value: mode.to || '', placeholder: 'docs.google.com', hidden: !mode.to, inputMode: 'url', spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': 'Where to go instead' });
        blocked.addEventListener('change', () => { to.hidden = blocked.value !== 'to'; keep(); if (!to.hidden) to.focus(); });
        to.addEventListener('input', () => { problem.hidden = true; });
        /** What is wrong with the address, or ''. */
        function toProblem() {
            if (to.hidden) return '';
            const address = LockIns.readAddress(to.value);
            if (!address) return 'Where should it go? Type a site or a page.';
            const target = LockIns.siteOfAddress(address);
            const isBlocked = target && kind.value === 'only' && sites.some(s => LockIns.covers(s, target) && !(limits[s] && limits[s].hide));
            return isBlocked ? `This mode blocks ${target}, so it can’t go there.` : '';
        }
        let sites = [...mode.sites];
        const limits = structuredClone(mode.limits || {});
        let opened = null; // the site whose choices show
        const list = h('ul', { className: 'lockin-list lockin-modes lockin-sites' });
        const field = h('input', { type: 'text', className: 'shadcn-input', placeholder: TEXT.addSite, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': TEXT.addSite });

        /** Takes what is typed, one site or several. False when it isn't one. */
        function takeTyped() {
            const typed = LockIns.readSites(field.value);
            if (typed.includes(null)) { complain(field, 'That isn’t a site.'); return false; }
            sites = [...new Set([...sites, ...typed])];
            field.value = '';
            problem.hidden = true;
            drawSites();
            keep();
            return true;
        }
        field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); takeTyped(); } });
        // A field drops line breaks, which would run a pasted list together.
        field.addEventListener('paste', e => {
            const pasted = e.clipboardData.getData('text');
            if (!/\n/.test(pasted)) return;
            e.preventDefault();
            field.value = `${field.value} ${pasted.replace(/\s+/g, ' ')}`.trim();
        });
        const addRow = h('div', { className: 'lockin-start' }, field, h('button', { type: 'button', className: 'feature-panel-off', onclick: () => { if (takeTyped()) field.focus(); } }, 'Add'));

        function drawSites() {
            list.replaceChildren(...sites.map(site => {
                const state = h('span', { className: 'lockin-quiet' });
                const say = () => { state.textContent = siteState(kind.value, limits[site]); };
                say();
                const changed = () => { say(); problem.hidden = true; keep(); };
                const isOpen = opened === site;
                const row = h('button', { type: 'button', className: 'lockin-mode', 'aria-expanded': String(isOpen), onclick: () => { opened = isOpen ? null : site; drawSites(); focusSite(site); } }, h('span', {}, site), state);
                const drop = () => {
                    const next = sites[sites.indexOf(site) + 1] || sites[sites.indexOf(site) - 1];
                    sites = sites.filter(s => s !== site);
                    delete limits[site];
                    opened = null;
                    drawSites();
                    keep();
                    focusSite(next); // not the field: on a phone that brings up the keyboard
                };
                return h('li', { 'data-site': site }, row, isOpen && siteChoices(site, kind.value, limits, changed, drop));
            }));
        }
        const focusSite = site => { const row = list.querySelector(`[data-site="${site}"] > button`); if (row) row.focus(); };
        kind.addEventListener('change', () => { drawSites(); keep(); });
        // Not at every letter: half a name would drop the event that is on.
        [name, events, to].forEach(el => el.addEventListener('change', () => keep()));
        const problem = h('p', { className: 'lockin-problem', role: 'alert', hidden: true });
        const complain = (field, text) => { problem.textContent = text; problem.hidden = false; if (field) field.focus(); };

        function save() {
            const called = name.value.trim();
            if (!/[\p{L}\p{N}]/u.test(called)) return complain(name, 'Give it a name.');
            if (others().some(m => LockIns.nameKey(m.name) === LockIns.nameKey(called))) return complain(name, 'Another mode has that name.');
            if (!takeTyped()) return;
            if (!sites.length && kind.value === 'only') return complain(field, 'Add at least one site.');
            const bare = sites.find(s => limits[s] && limits[s].hide && !Object.keys(limits[s].hide).length);
            if (bare) {
                opened = bare;
                drawSites();
                focusSite(bare);
                return complain(null, `Choose what to hide on ${bare}.`);
            }
            if (toProblem()) return complain(to, toProblem());
            store(withEdits(), finish);
        }
        function withEdits() {
            const next = { id, name: name.value.trim(), kind: kind.value, sites };
            const saved = modes.find(m => m.id === id);
            // Half a name, or none, isn't one yet.
            if (!/[\p{L}\p{N}]/u.test(next.name) || others().some(m => LockIns.nameKey(m.name) === LockIns.nameKey(next.name))) next.name = saved && saved.name;
            if (!next.name || (!sites.length && next.kind === 'only')) return null;
            const called = LockIns.readEvents(events.value.split(','));
            if (called.length) next.events = called;
            const kept = LockIns.readLimits(limits, sites);
            if (kept) next.limits = kept;
            if (!to.hidden && !toProblem()) next.to = LockIns.readAddress(to.value);
            return saved ? modes.map(m => (m.id === id ? next : m)) : [...modes, next];
        }
        /** Saves without a word, unless there is no room. */
        function keep() {
            const next = withEdits();
            if (next && JSON.stringify(next) !== JSON.stringify(modes)) store(next);
        }
        function store(next, then) {
            const before = modes;
            modes = next;
            chrome.storage.sync.set({ lockinModes: next }, () => {
                if (!chrome.runtime.lastError) return then && then();
                if (modes === next) modes = before;
                complain(null, 'That is too much to save. Remove a few sites or parts.');
            });
        }
        function finish() {
            saveEdits = null;
            editing = null;
            draw();
        }
        saveEdits = () => {
            const typed = LockIns.readSites(field.value).filter(Boolean);
            sites = [...new Set([...sites, ...typed])];
            keep();
        };
        drawSites();
        return h('div', { className: 'feature-panel lockin-editor' }, name, h('label', { className: 'lockin-quiet lockin-events' }, h('span', {}, TEXT.events), events), kind, list, addRow,
            h('label', { className: 'lockin-quiet lockin-events' }, h('span', {}, TEXT.blocked), blocked), to, problem,
            h('div', { className: 'feature-panel-actions' },
                !isNew && modes.length > 1 && h('button', { type: 'button', className: 'feature-panel-off', onclick: () => store(others(), finish) }, 'Remove'),
                h('button', { type: 'button', className: 'feature-panel-done', onclick: save }, 'Save')));
    }

    // --- What happens on one site ---

    function siteState(kind, limit) {
        if (!limit) return TEXT.siteStates[kind];
        return limit.hide ? TEXT.parts(Object.keys(limit.hide).length) : `blocked ${TEXT.after(limit.after)}`;
    }

    function minutesSelect(value, options, label, onchange) {
        const all = [...new Set([...options, value])].sort((a, b) => a - b);
        const select = h('select', { className: 'shadcn-input', 'aria-label': label, onchange: () => onchange(Number(select.value)) },
            all.map(n => h('option', { value: n }, options[0] ? `${n} min` : TEXT.after(n))));
        select.value = value;
        return select;
    }

    /** Everything on a site that can be hidden: { part, name, main }, built-in ones first. */
    function partsOf(site, limit) {
        const platform = Object.keys(platformHostnames).find(p => platformHostnames[p].some(host => LockIns.covers(site, host)));
        const items = [...PART_NAMES].filter(([part]) => platform && part.startsWith(platform)).map(([part, name]) => ({ part, name, main: MAIN_PARTS.has(part) }));
        const picks = Object.keys(allPicks).filter(s => s === platform || LockIns.covers(site, s)).flatMap(s => allPicks[s])
            .map(p => (typeof p === 'string' ? { selector: p } : p)).map(p => ({ part: p.selector, name: p.name || p.selector, main: true }));
        const known = [...items, ...picks].filter((p, i, all) => all.findIndex(o => o.part === p.part) === i);
        // One that was picked on another device, or isn't in the list of picks any more
        const others = Object.keys(limit.hide).filter(part => !known.some(p => p.part === part)).map(part => ({ part, name: (limit.names || {})[part] || part, main: true }));
        return [...known, ...others];
    }

    /** The choices for one site of a mode. Changes `limits` in place, and calls `changed`. */
    function siteChoices(site, kind, limits, changed, drop) {
        const text = TEXT.siteChoices[kind];
        const limit = limits[site];
        const choice = h('select', { className: 'shadcn-input', 'aria-label': `What happens on ${site}`, onchange: choose }, Object.entries(text).map(([value, name]) => h('option', { value }, name)));
        choice.value = !limit ? 'all' : limit.hide ? 'hide' : 'after';
        const line = h('div', { className: 'lockin-start' }, choice);
        const box = h('div', { className: 'lockin-site' }, line, h('div', {}, link(TEXT.dropSite(site), drop)));
        // Going back and forth between the choices loses nothing until it is saved.
        const kept = { after: { after: 10 }, hide: { hide: {}, names: {} } };
        if (limit) kept[choice.value] = limit;
        let showAll = false;

        function choose() {
            if (choice.value === 'all') delete limits[site];
            else limits[site] = kept[choice.value];
            changed();
            fill();
        }
        function fill() {
            line.replaceChildren(choice);
            const old = box.querySelector('.lockin-parts');
            if (old) old.remove();
            const now = limits[site];
            if (now && now.after) line.append(minutesSelect(now.after, MINUTES, 'After how long', n => { now.after = n; changed(); }));
            if (now && now.hide) line.after(partsList(now));
        }
        function partsList(now) {
            const all = partsOf(site, now);
            if (!all.length) return h('p', { className: 'lockin-quiet lockin-parts' }, TEXT.noParts(site));
            const few = all.filter(p => p.main || p.part in now.hide);
            const shown = showAll ? all : few;
            return h('ul', { className: 'lockin-parts' }, shown.map(p => partRow(p, now)),
                shown.length < all.length && h('li', {}, link(TEXT.allParts(all.length), () => { showAll = true; fill(); })));
        }
        function partRow({ part, name }, now) {
            const row = h('li', {});
            const box = h('input', { type: 'checkbox', checked: part in now.hide, onchange: () => {
                if (box.checked) {
                    now.hide[part] = 0;
                    now.names = { ...now.names, [part]: name };
                } else {
                    delete now.hide[part];
                    if (now.names) delete now.names[part];
                }
                changed();
                when();
            } });
            const label = h('label', { title: name }, box, h('span', {}, name));
            const when = () => row.replaceChildren(label, ...(box.checked ? [minutesSelect(now.hide[part], [0, ...MINUTES], `When to hide ${name}`, n => { now.hide[part] = n; changed(); })] : []));
            when();
            return row;
        }
        fill();
        return box;
    }

    // --- The calendar ---

    /** Reads what was pasted: a calendar address, or the text from another device. */
    function readPasted(text) {
        const pasted = text.trim();
        let url = pasted;
        let theirs = null;
        try {
            if (pasted.startsWith(SETUP)) {
                const bytes = Uint8Array.from(atob(pasted.slice(SETUP.length).replace(/\s/g, '')), c => c.charCodeAt(0));
                const setup = JSON.parse(new TextDecoder().decode(bytes));
                url = setup.url;
                if (Array.isArray(setup.modes)) {
                    theirs = LockIns.cleanModes(setup.modes.map(([name, kind, sites, limits, events]) => ({ name: String(name), kind: kind ? 'except' : 'only', sites: String(sites).split(' '), limits, events })));
                }
            }
            const { protocol, hostname, pathname } = new URL(url);
            if (protocol === 'https:' && hostname === 'calendar.google.com' && /^\/calendar\/ical\/.+\.ics$/.test(pathname)) return { url, theirs };
        } catch (e) { /* neither */ }
        return null;
    }

    function calendarPart(now) {
        if (!connected()) return connectPart();
        const minutes = Math.floor((now - calendar.checkedAt) / 60000);
        const ago = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${LockIns.clock(calendar.checkedAt)}`;
        return h('section', { className: 'settings-section' },
            heading(TEXT.calendar),
            h('p', { className: 'lockin-quiet' }, TEXT.checked(ago)),
            calendar.error && h('p', { className: 'lockin-problem' }, TEXT.errors[calendar.error]),
            pacePart(),
            h('p', { className: 'lockin-links' },
                calendar.error === 'permission' ? link('Allow', () => { ask(); }) : link('Check now', () => send({ type: 'lockinCheck' })),
                link(TEXT.phone, () => { sharing = !sharing; draw(); }, { 'aria-expanded': String(sharing) }),
                link('Disconnect', () => { sharing = false; send({ type: 'lockinDisconnect' }); })),
            sharing && SettingsShare.copyPart());
    }

    function pacePart() {
        const says = () => TEXT.paces[pace][1] + (calendar.size ? TEXT.size(Math.max(0.1, calendar.size / 1e6).toFixed(1)) : '');
        const note = h('p', { className: 'lockin-quiet' }, says());
        const choice = h('select', { className: 'shadcn-input', onchange: () => {
            pace = choice.value;
            note.textContent = says();
            chrome.storage.local.set({ lockinPace: pace });
        } }, Object.entries(TEXT.paces).map(([value, [name]]) => h('option', { value }, name)));
        choice.value = pace;
        return h('div', { className: 'lockin-pace' }, h('label', {}, h('span', {}, TEXT.pace), choice), note);
    }

    // Must run straight from the click, or the browser refuses to ask.
    const ask = () => chrome.permissions.request({ origins: [ORIGIN] });

    let typed = '';
    let trouble = '';
    let connecting = false;
    function connectPart() {
        const field = h('input', { type: 'text', className: 'shadcn-input', value: typed, placeholder: 'https://calendar.google.com/…', autocomplete: 'off', spellcheck: false, autocapitalize: 'off', 'aria-label': 'Secret address in iCal format', oninput: () => { typed = field.value; } });
        const problem = trouble || (!connecting && calendar.error) || '';
        // All the settings from another device, not only a calendar
        if (SettingsShare.isShared(typed)) return h('section', { className: 'settings-section' }, heading(TEXT.calendar), SettingsShare.pastePart(typed));
        const go = () => {
            if (SettingsShare.isShared(field.value)) return draw();
            const got = readPasted(field.value);
            trouble = got ? '' : 'notALink';
            if (!got) return draw();
            ask().catch(() => false);
            connecting = true;
            if (got.theirs && got.theirs.length) chrome.storage.sync.set({ lockinModes: got.theirs });
            send({ type: 'lockinConnect', url: got.url }).then(() => { connecting = false; draw(); });
            draw();
        };
        field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        return h('section', { className: 'settings-section' },
            heading(TEXT.calendar),
            h('p', { className: 'lockin-quiet' }, TEXT.connectHelp),
            h('div', { className: 'lockin-start' }, field, h('button', { type: 'button', className: 'feature-panel-done', disabled: connecting, onclick: go }, connecting ? TEXT.connecting : TEXT.connect)),
            problem && h('p', { className: 'lockin-problem', role: 'alert' }, TEXT.errors[problem]),
            h('details', {}, h('summary', {}, TEXT.where), h('p', { className: 'lockin-quiet' }, TEXT.whereSteps), link(TEXT.openSettings, () => visit(SETTINGS_URL))));
    }

    // --- The panel, and the line in the popup ---

    function draw() {
        line();
        if (!panel) return;
        const now = Date.now();
        const scroll = panel.querySelector('.settings-modal-scroll');
        const top = scroll.scrollTop;
        const open = !!scroll.querySelector('details[open]');
        panel.querySelector('.settings-stack').replaceChildren(...[currentPart(now), startPart(), comingPart(now), modesPart(), calendarPart(now)].filter(Boolean));
        const details = scroll.querySelector('details');
        if (details) details.open = open;
        scroll.scrollTop = top;
    }
    /** For changes from elsewhere: not while something is being typed. */
    function drawUnlessBusy() {
        const busy = panel && (editing || panel.querySelector('.share-paste, .lockin-share') || (document.activeElement && document.activeElement.matches('.lockin-panel input, .lockin-panel select')));
        if (busy) line();
        else draw();
    }

    const behind = () => document.querySelectorAll('#popup-content, footer');
    function open() {
        if (panel) return;
        panel = h('div', { className: 'lockin-panel', role: 'dialog', 'aria-label': TEXT.title },
            h('div', { className: 'settings-modal-scroll' },
                h('div', { className: 'settings-modal-header' }, h('h3', { className: 'lockin-title' }, TEXT.title)),
                h('div', { className: 'settings-stack' })),
            h('div', { className: 'settings-modal-buttons' }, h('button', { type: 'button', className: 'modal-btn cancel-btn', onclick: close }, 'Done')));
        document.body.append(panel);
        document.body.classList.add('modal-open', 'settings-open');
        behind().forEach(el => { el.inert = true; });
        draw();
        if (connected()) send({ type: 'lockinVisit', gap: 3 });
        chrome.storage.sync.get(null, all => {
            const PICKS = /CustomHiddenElements$/;
            allPicks = Object.fromEntries(Object.entries(all).filter(([key, value]) => PICKS.test(key) && Array.isArray(value)).map(([key, value]) => [key.replace(PICKS, ''), value]));
        });
    }
    function close() {
        if (!panel) return;
        leaveEditor();
        panel.remove();
        panel = null;
        editing = null;
        sharing = false;
        document.body.classList.remove('modal-open', 'settings-open');
        behind().forEach(el => { el.inert = false; });
    }
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel) { e.preventDefault(); close(); } });

    let button = null;
    let lineEl = null;
    function line() {
        const header = document.querySelector('.popup-sticky-header');
        const now = Date.now();
        const [current] = LockIns.under(plan.list, now);
        const [next] = LockIns.ahead(plan.list, now);
        const text = current ? TEXT.lineNow(LockIns.until(current.end, now))
            : next && next.start - now < LINE_BEFORE ? TEXT.lineSoon(LockIns.until(next.start, now)) : '';
        if (button) button.classList.toggle('is-on', !!current);
        if (!text || !header) {
            if (lineEl) lineEl.remove();
            lineEl = null;
            return;
        }
        if (!lineEl) header.append(lineEl = link('', open, { className: 'lockin-link lockin-line' }));
        if (lineEl.textContent !== text) lineEl.textContent = text;
    }

    function place() {
        const icons = document.getElementById('help-container');
        if (icons && !button) {
            button = h('button', { type: 'button', id: 'lockin-btn', className: 'header-icon-btn', title: TEXT.title, 'aria-label': TEXT.title, onclick: open });
            button.append(document.importNode(new DOMParser().parseFromString(ICON, 'image/svg+xml').documentElement, true));
            icons.prepend(button);
            return;
        }
        // On a page that isn't a site, popup.js swaps everything for one message. This works there too.
        const message = document.querySelector('#popup-content > .error-message');
        if (message && !document.querySelector('.lockin-elsewhere')) message.after(link(TEXT.title, open, { className: 'lockin-link lockin-elsewhere' }));
    }

    place();
    new MutationObserver(place).observe(document.getElementById('popup-content'), { childList: true });
    chrome.storage.local.get(['lockinPlan', 'lockinCalendar', 'lockinPace'], local => {
        chrome.storage.sync.get('lockinModes', synced => {
            plan = local.lockinPlan || plan;
            calendar = local.lockinCalendar || {};
            pace = LockIns.readPace(local.lockinPace);
            modes = LockIns.readModes(synced.lockinModes);
            draw();
            chrome.runtime.sendMessage({ type: 'lockinVisit', gap: 3 }, () => { void chrome.runtime.lastError; });
        });
    });
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.lockinPlan) plan = changes.lockinPlan.newValue || { list: [], checkedAt: 0 };
        else if (area === 'local' && changes.lockinCalendar) calendar = changes.lockinCalendar.newValue || {};
        else if (area === 'sync' && changes.lockinModes) modes = LockIns.readModes(changes.lockinModes.newValue);
        else return;
        if (connected()) typed = '';
        drawUnlessBusy();
    });
    setInterval(drawUnlessBusy, 20000);
});
