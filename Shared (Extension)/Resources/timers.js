/*
 * Timers, on the page: hide an item, or block the whole site, once the site
 * has been on screen for so many minutes today. timers-popup.js sets them.
 *
 * storage.sync  `${site}Timers`   { site: 20, redirect: true, items: { instagramReels: 10 }, picks: { "<selector>": 5 }, names: { instagramReels: "Reels" } }
 * storage.local `timerUse:${site}` { day: "2026-12-24", seconds: 340, at: <ms> }
 *
 * Time is counted only on sites that have a timer, only while the page is
 * visible, and starts again at midnight. Nothing leaves the browser.
 *
 * Runs after content.js, screen.js and limits.js, which share what this needs as
 * `focusPage`.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || !page.site || !page.hider || globalThis.timersRunning) return;
    globalThis.timersRunning = true;

    const TEXT = {
        title: 'Time’s up for today',
        body: (minutes, site) => `You’ve had your ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} on ${site}. It opens again at midnight.`,
        caption: 'Done for today',
        siteLeft: (minutes, site) => `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left on ${site}`,
        unnamed: 'Something you picked',
    };

    const site = page.site;
    const RULES_KEY = `${site}Timers`;
    const PICKS_KEY = `${site}CustomHiddenElements`;
    const TO_KEY = `${site}RedirectUrl`; // where to go when the site's time is up, with `redirect`
    const USE_PREFIX = 'timerUse:';
    const USE_KEY = USE_PREFIX + site;
    const SAVE_EVERY = 5; // seconds
    const hider = page.hider('Timer');
    const displayName = location.hostname.replace(/^www\./, '');

    let rules = null;
    let picks = [];
    let to = '';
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

    function applyHiding() {
        const items = Object.entries((rules && rules.items) || {}).filter(([, minutes]) => isUp(minutes)).map(([item]) => item);
        const pickRules = (rules && rules.picks) || {};
        const selectors = picks.map(p => (typeof p === 'string' ? p : p.selector)).filter(selector => isUp(pickRules[selector]));
        return hider.set(items, selectors);
    }

    // --- Blocking ---

    function applyBlocking() {
        const minutes = rules && rules.site;
        page.screen.set('timer', isUp(minutes) ? { title: TEXT.title, body: TEXT.body(minutes, displayName), caption: TEXT.caption, to: rules.redirect ? to : null } : null);
    }

    /** True when another part was hidden. */
    function apply() {
        const more = applyHiding();
        applyBlocking();
        page.showLeft('timer', page.screen.has('timer') ? [] : allTimers());
        const minutes = rules && rules.site;
        page.timeLeft.set('timer', minutes > 0 ? minutes * 60 - usedSeconds() : null);
        return more;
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

    /** Every timer on this page, as limits.js wants them. */
    function allTimers() {
        const list = [];
        if (!rules) return list;
        const used = usedSeconds();
        const add = (minutes, what) => list.push({ total: minutes, left: minutes * 60 - used, ...what });
        if (rules.site > 0) add(rules.site, { site: minutes => TEXT.siteLeft(minutes, displayName) });
        const names = rules.names || {};
        Object.entries(rules.items || {}).forEach(([item, minutes]) => {
            if (ticked.has(item)) return;
            // Without a saved name: instagramSuggestedPosts -> Suggested posts
            const plain = item.replace(/^[a-z]+/, '').replace(/([a-z])([A-Z])/g, (m, a, b) => `${a} ${b.toLowerCase()}`);
            add(minutes, { name: names[item] || plain });
        });
        picks.forEach(p => {
            const minutes = (rules.picks || {})[typeof p === 'string' ? p : p.selector];
            if (minutes && p.enabled === false) add(minutes, { name: p.name || TEXT.unnamed });
        });
        return list;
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
        if (page.isInUse()) {
            pending += elapsed;
            page.noteIfClose(allTimers(), elapsed);
            if (pending >= SAVE_EVERY) save();
        }
        const blocked = page.screen.has('timer');
        // Something just ran out: save now, so a reload agrees.
        if (apply() || (page.screen.has('timer') && !blocked)) save();
    }

    chrome.storage.sync.get([RULES_KEY, PICKS_KEY, TO_KEY], synced => {
        rules = synced[RULES_KEY] || null;
        to = synced[TO_KEY] || '';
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
        else if (area === 'sync' && Object.keys(changes).some(k => k === RULES_KEY || k === PICKS_KEY || k === TO_KEY || (rules && rules.items && k.replace(/Status$/, '') in rules.items))) {
            if (changes[TO_KEY]) to = changes[TO_KEY].newValue || '';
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
