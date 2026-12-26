/*
 * Timers, on the page: hide an item, or block the whole site, once the site
 * has been on screen for so many minutes today. timers-popup.js sets them.
 *
 * storage.sync  `${site}Timers`   { site: 20, items: { instagramReels: 10 }, picks: { "<selector>": 5 }, names: { instagramReels: "Reels" } }
 * storage.local `timerUse:${site}` { day: "2026-12-24", seconds: 340, at: <ms> }
 *
 * What is left shows as a number on the toolbar icon, and as a short note on
 * the page close to the end (NOTE_AT).
 *
 * Time is counted only on sites that have a timer, only while the page is
 * visible, and starts again at midnight. Nothing leaves the browser.
 *
 * Runs after content.js and screen.js, which share what this needs as `focusPage`.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || !page.site || globalThis.timersRunning) return;
    globalThis.timersRunning = true;

    const TEXT = {
        title: 'This horse is done for today',
        body: (minutes, site) => `You’ve had your ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} on ${site}. It opens again at midnight.`,
        caption: 'Back in the stable',
        siteLeft: (minutes, site) => `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left on ${site}`,
        itemLeft: (what, minutes) => `${what} will hide in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
        andMore: (first, more) => `${first} and ${more} more`,
        unnamed: 'Something you lassoed',
    };

    const site = page.site;
    const RULES_KEY = `${site}Timers`;
    const PICKS_KEY = `${site}CustomHiddenElements`;
    const USE_PREFIX = 'timerUse:';
    const USE_KEY = USE_PREFIX + site;
    const SAVE_EVERY = 5; // seconds
    const NOTE_AT = { site: [5, 1], item: [1] }; // minutes left
    const displayName = location.hostname.replace(/^www\./, '');

    let rules = null;
    let picks = [];
    let use = null;     // what storage holds
    let pending = 0;    // seconds counted here and not saved yet
    let lastTick = Date.now();

    function today() {
        const d = new Date();
        const two = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    }

    const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
    const savedSeconds = () => (use && use.day === today() ? use.seconds : 0);
    const usedSeconds = () => savedSeconds() + pending;
    const isUp = minutes => minutes > 0 && usedSeconds() >= minutes * 60;

    function hasTimers() {
        return !!rules && (rules.site > 0 || Object.keys(rules.items || {}).length > 0 || Object.keys(rules.picks || {}).length > 0);
    }

    // --- Hiding ---

    /** The rule that hides a built-in item on this page, with the same exceptions as content.js. */
    function cssFor(item) {
        const path = location.pathname;
        if (item === 'linkedinFeed') {
            if (path.includes('/feed/update') || location.search.includes('highlightedUpdateUrn')) return cssSelectors.linkedinFeedCssFocused;
            if (path !== '/' && !/^\/feed(?:\/|$)/.test(path)) return '';
        }
        if (item === 'redditFeed' && path !== '/' && !path.startsWith('/r/popular') && !/^\/(?:best|hot|new|top|rising)(?:\/|$)/.test(path)) return '';
        return cssSelectors[item + 'CssOff'] || '';
    }

    const applied = new Map(); // style id -> the setting it belongs to

    // Some items also have a "show" rule as strong as this one, so stay after it.
    function keepLast(id) {
        const mine = document.getElementById(id);
        const theirs = document.getElementById(id.replace(/Timer$/, 'Style'));
        if (mine && theirs && (mine.compareDocumentPosition(theirs) & Node.DOCUMENT_POSITION_FOLLOWING)) theirs.after(mine);
    }
    page.onStyle = id => { if (applied.has(id.replace(/Style$/, 'Timer'))) keepLast(id.replace(/Style$/, 'Timer')); };

    function applyHiding() {
        const wanted = new Map();
        Object.entries((rules && rules.items) || {}).forEach(([item, minutes]) => {
            if (isUp(minutes)) wanted.set(item + 'Timer', { css: cssFor(item), after: item + 'Style' });
        });
        const pickRules = (rules && rules.picks) || {};
        const upPicks = picks.map(p => (typeof p === 'string' ? p : p.selector)).filter(selector => isUp(pickRules[selector]));
        if (upPicks.length) wanted.set('picksTimer', { css: upPicks.map(s => `${s} { display: none !important; }`).join('\n') });

        applied.forEach((setting, id) => { if (!wanted.has(id)) { page.createStyleElement(id, '', setting); applied.delete(id); } });
        wanted.forEach(({ css, after }, id) => {
            const setting = after && after.replace(/Style$/, '');
            page.createStyleElement(id, css, setting);
            applied.set(id, setting);
            keepLast(id);
        });
    }

    // --- Blocking ---

    function applyBlocking() {
        const minutes = rules && rules.site;
        page.screen.set('timer', isUp(minutes) ? { title: TEXT.title, body: TEXT.body(minutes, displayName), caption: TEXT.caption } : null);
    }

    function apply() {
        applyHiding();
        applyBlocking();
        showLeft();
    }

    // --- What is left ---

    // Items that are ticked in the popup are hidden already, whatever their timer says.
    let ticked = new Set();
    function readTicked(then) {
        const items = Object.keys((rules && rules.items) || {});
        chrome.storage.sync.get(items.map(item => item + 'Status'), result => {
            ticked = new Set(items.filter(item => { const v = result[item + 'Status']; return v === true || (typeof v === 'string' && v !== 'On'); }));
            then();
        });
    }

    /** Every timer on this page: { minutes, site } for the site, { minutes, name } for the rest. */
    function allTimers() {
        const list = [];
        if (!rules) return list;
        if (rules.site > 0) list.push({ minutes: rules.site, site: true });
        const names = rules.names || {};
        Object.entries(rules.items || {}).forEach(([item, minutes]) => {
            if (ticked.has(item)) return;
            // Without a saved name: instagramSuggestedPosts -> Suggested posts
            const plain = item.replace(/^[a-z]+/, '').replace(/([a-z])([A-Z])/g, (m, a, b) => `${a} ${b.toLowerCase()}`);
            list.push({ minutes, name: names[item] || plain });
        });
        picks.forEach(p => {
            const minutes = (rules.picks || {})[typeof p === 'string' ? p : p.selector];
            if (minutes && p.enabled === false) list.push({ minutes, name: p.name || TEXT.unnamed });
        });
        return list;
    }

    function describe(due, minutes) {
        if (due.some(t => t.site)) return TEXT.siteLeft(minutes, displayName);
        return TEXT.itemLeft(due.length > 1 ? TEXT.andMore(due[0].name, due.length - 1) : due[0].name, minutes);
    }

    // The toolbar number: minutes until the next thing happens (background.js sets it).
    let shownLeft = '';
    function showLeft() {
        const used = usedSeconds();
        const ahead = page.screen.has('timer') ? [] : allTimers().filter(t => t.minutes * 60 > used);
        const next = Math.min(...ahead.map(t => t.minutes));
        const seconds = next * 60 - used;
        const minutes = Math.ceil(seconds / 60);
        const left = ahead.length
            ? { text: String(minutes), title: describe(ahead.filter(t => t.minutes === next), minutes), soon: seconds <= 60 }
            : { text: '', title: '', soon: false };
        const key = JSON.stringify(left);
        if (key === shownLeft || (!shownLeft && !left.text)) return;
        shownLeft = key;
        chrome.runtime.sendMessage({ type: 'timeLeft', ...left }, () => { void chrome.runtime.lastError; });
    }

    /** A note as the time left passes one of the NOTE_AT marks. The site's own comes first. */
    function noteIfClose(before, after) {
        const passed = (t, mark) => {
            const at = (t.minutes - mark) * 60;
            return at > 0 && before < at && after >= at;
        };
        const timers = allTimers();
        for (const mark of NOTE_AT.site) {
            const due = timers.filter(t => t.site && passed(t, mark));
            if (due.length) return page.screen.note(describe(due, mark));
        }
        for (const mark of NOTE_AT.item) {
            const due = timers.filter(t => !t.site && passed(t, mark));
            if (due.length) return page.screen.note(describe(due, mark));
        }
    }

    // --- Counting ---

    // One write and no read first, so it also gets through while the page is
    // closing. `use` is kept up to date by the listener below.
    function save() {
        if (!pending || !alive()) return;
        const now = Date.now();
        const same = use && use.day === today();
        // Two windows showing the same site count once.
        const add = same ? Math.min(pending, Math.max(0, (now - use.at) / 1000)) : pending;
        use = { day: today(), seconds: (same ? use.seconds : 0) + add, at: now };
        pending = 0;
        chrome.storage.local.set({ [USE_KEY]: use });
    }

    function tick() {
        if (!alive()) {
            // The extension was reloaded or removed: this copy can no longer save.
            stopTicking();
            return;
        }
        const now = Date.now();
        const elapsed = Math.min(2, (now - lastTick) / 1000);
        lastTick = now;
        if (!hasTimers()) return;
        const waiting = document.getElementById('redd-focus-access-delay');
        if (document.visibilityState === 'visible' && !page.screen.has() && !waiting) {
            const before = usedSeconds();
            pending += elapsed;
            noteIfClose(before, usedSeconds());
            if (pending >= SAVE_EVERY) save();
        }
        const hidden = applied.size;
        const blocked = page.screen.has('timer');
        apply();
        // Something just ran out: save now, so a reload agrees.
        if (applied.size > hidden || (page.screen.has('timer') && !blocked)) save();
    }

    chrome.storage.sync.get([RULES_KEY, PICKS_KEY], synced => {
        rules = synced[RULES_KEY] || null;
        picks = Array.isArray(synced[PICKS_KEY]) ? synced[PICKS_KEY] : [];
        chrome.storage.local.get(null, local => {
            use = local[USE_KEY] || null;
            const old = Object.keys(local).filter(k => k.startsWith(USE_PREFIX) && local[k].day !== today());
            if (old.length) chrome.storage.local.remove(old);
            if (hasTimers()) readTicked(apply);
        });
    });

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[USE_KEY]) use = changes[USE_KEY].newValue || null;
        else if (area === 'sync' && Object.keys(changes).some(k => k === RULES_KEY || k === PICKS_KEY || (rules && rules.items && k.replace(/Status$/, '') in rules.items))) {
            if (changes[RULES_KEY]) rules = changes[RULES_KEY].newValue || null;
            if (changes[PICKS_KEY]) picks = Array.isArray(changes[PICKS_KEY].newValue) ? changes[PICKS_KEY].newValue : [];
            readTicked(apply);
            return;
        } else return;
        apply();
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') save();
        else lastTick = Date.now(); // the time away doesn't count
    });
    document.addEventListener('DOMContentLoaded', () => { if (hasTimers()) apply(); });
    const stopTicking = page.whileVisible(tick);
})();
