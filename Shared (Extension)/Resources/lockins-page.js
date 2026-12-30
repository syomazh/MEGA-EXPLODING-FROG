/*
 * Lock-ins, on the page: covers it while a lock-in blocks this site, or hides
 * parts of it, at once or after some minutes here. It goes by the plan in
 * storage and its own clock, so it is on time without a connection. See
 * lockins.js, and limits.js for what this shares with timers.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || !page.hider || globalThis.lockInsRunning) return;
    globalThis.lockInsRunning = true;

    const TEXT = {
        title: 'You’re locked in',
        body: (name, until, site) => `${name} until ${until}. ${site} opens again after that.`,
        bodyAfter: (minutes, until, site) => `You’ve had your ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} on ${site} for this lock-in. It opens again at ${until}.`,
        caption: 'Stay focused',
        unnamed: 'Something you picked',
        soon: (site, minutes) => `Lock-in blocks ${site} in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
    };
    const NOTE_AT = 5; // minutes before
    const SIGN_AT = 120; // minutes before, for the time-left sign (time-left.js)
    const JUST_NOW = 3; // seconds: a look this recent is as good as a new one
    const SAVE_EVERY = 5; // seconds
    const site = location.hostname.replace(/^www\./, '');
    const hider = page.hider('Lockin');

    let plan = { list: [], checkedAt: 0 };
    let mine = [];      // the ones that do something here, each with its `rule`
    let noted = null;   // the start that was announced here
    let asked = 0;      // when this page last asked for a fresh look
    let pace = LockIns.PACES[LockIns.readPace()];

    const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };

    // --- Minutes on this site, counted apart for each lock-in with a limit on it ---

    const uses = new Map(); // storage key -> { saved, pending }; `saved` is null until storage has answered
    const keyOf = e => LockIns.useKey(e, e.rule.site);
    const isTimed = e => e.rule.after > 0 || Object.values(e.rule.hide || {}).some(minutes => minutes > 0);
    function usedSeconds(e) {
        const use = uses.get(keyOf(e));
        return use ? (use.saved ? use.saved.seconds : 0) + use.pending : 0;
    }

    function readUses() {
        const fresh = mine.filter(isTimed).map(keyOf).filter(key => !uses.has(key));
        if (!fresh.length) return;
        fresh.forEach(key => uses.set(key, { saved: null, pending: 0 }));
        chrome.storage.local.get(fresh, result => {
            fresh.forEach(key => { uses.get(key).saved = result[key] || { seconds: 0, at: 0 }; });
            apply();
        });
    }

    // One write and no read first, so it also gets through while the page is closing.
    function saveUses() {
        if (!alive()) return;
        const now = Date.now();
        const changed = {};
        uses.forEach((use, key) => {
            if (!use.pending || !use.saved || !mine.some(e => keyOf(e) === key)) return;
            // Two windows showing the same site count once.
            use.saved = { seconds: use.saved.seconds + Math.min(use.pending, Math.max(0, (now - use.saved.at) / 1000)), at: now };
            use.pending = 0;
            changed[key] = use.saved;
        });
        if (Object.keys(changed).length) chrome.storage.local.set(changed);
    }

    let lastTick = Date.now();
    function count() {
        const now = Date.now();
        const elapsed = Math.min(2, (now - lastTick) / 1000);
        lastTick = now;
        const timed = LockIns.under(mine, now).filter(isTimed);
        if (!timed.length || !page.isInUse()) return;
        timed.forEach(e => { uses.get(keyOf(e)).pending += elapsed; });
        page.noteIfClose(limits(timed), elapsed);
        if (timed.some(e => uses.get(keyOf(e)).pending >= SAVE_EVERY)) saveUses();
    }

    // Parts that are hidden anyway need no warning.
    let picks = [];
    const PICKS_KEY = `${page.site}CustomHiddenElements`;
    const isHiddenAnyway = part => {
        const style = document.getElementById(part + 'Style');
        return (!!style && !!style.textContent && style.textContent === cssSelectors[part + 'CssOff'])
            || picks.some(p => (typeof p === 'string' ? p : p.selector) === part && p.enabled !== false);
    };

    /** What is still to come here, as limits.js wants it. */
    function limits(list) {
        return list.flatMap(e => {
            const { rule } = e;
            const used = usedSeconds(e);
            const limit = (minutes, what) => ({ total: minutes, left: minutes * 60 - used, ...what });
            if (!rule.hide) return rule.after > 0 ? [limit(rule.after, { site: minutes => TEXT.soon(site, minutes) })] : [];
            return Object.entries(rule.hide).filter(([part, minutes]) => minutes > 0 && !isHiddenAnyway(part))
                .map(([part, minutes]) => limit(minutes, { name: (rule.names || {})[part] || TEXT.unnamed }));
        });
    }

    // --- Doing it ---

    /** Hides what is due. True when another part went. */
    function hide(current) {
        const due = current.flatMap(e => Object.entries(e.rule.hide || {}).filter(([, minutes]) => minutes * 60 <= usedSeconds(e)).map(([part]) => part));
        const parts = [...new Set(due)];
        const isItem = part => elementsThatCanBeHidden.includes(part);
        // On music.youtube.com there is nothing of youtube.com's to hide.
        return hider.set(parts.filter(p => isItem(p) && p.startsWith(page.site)), parts.filter(p => !isItem(p)));
    }

    function apply() {
        const now = Date.now();
        const on = LockIns.under(mine, now);
        const current = on.find(e => !e.rule.hide && usedSeconds(e) >= e.rule.after * 60); // the one that ends last
        const until = current && LockIns.until(current.end, now);
        const was = page.screen.has('lockin');
        page.screen.set('lockin', current ? {
            title: TEXT.title,
            body: current.rule.after ? TEXT.bodyAfter(current.rule.after, until, site) : TEXT.body(LockIns.called(current), until, site),
            caption: TEXT.caption,
            to: current.rule.to,
        } : null);
        // Something just ran out: save now, so a reload agrees.
        if (hide(on) || (current && !was)) saveUses();
        page.showLeft('lockin', current ? [] : limits(on.filter(isTimed)));
        const next = LockIns.ahead(mine, now).find(e => e.rule.after === 0);
        const ends = on.filter(e => e.rule.after > 0).map(e => e.rule.after * 60 - usedSeconds(e));
        // Those still to come: when they start, or once the minutes they allow are used up.
        LockIns.ahead(mine, now).filter(e => !e.rule.hide && e.start + e.rule.after * 60000 < e.end)
            .map(e => (e.start - now) / 1000 + e.rule.after * 60).filter(seconds => seconds <= SIGN_AT * 60).forEach(seconds => ends.push(seconds));
        page.timeLeft.set('lockin', ends.length ? Math.min(...ends) : null);
        // Another page may have asked just before, so settle for a look that is nearly as fresh.
        const every = current ? pace.blocked : pace.stay;
        if (now - asked >= every * 1000) visit(every * 0.7);
        if (current || document.visibilityState !== 'visible') return;
        if (next && next.start !== noted && next.start - now <= NOTE_AT * 60000) {
            noted = next.start;
            if (!page.timeLeft.isShown()) page.screen.note(TEXT.soon(site, Math.ceil((next.start - now) / 60000)));
        }
    }

    function follow(next) {
        plan = next || { list: [], checkedAt: 0 };
        mine = plan.list.map(e => ({ ...e, rule: LockIns.ruleFor(e, location.hostname) })).filter(e => e.rule);
        readUses();
        apply();
        wakeForNext();
    }

    // A hidden tab does nothing until a lock-in starts or ends: it may be playing something.
    let waking = null;
    function wakeForNext() {
        clearTimeout(waking);
        if (!document.hidden) return;
        const now = Date.now();
        const times = mine.flatMap(e => [e.start, e.end]).filter(t => t > now);
        if (times.length) waking = setTimeout(() => { if (alive()) { apply(); wakeForNext(); } }, Math.min(...times) - now + 20);
    }

    /** Asks for a fresh look at the calendar, unless there was one in the last `gap` seconds. */
    function ask(gap) {
        if (!plan.checkedAt || !alive()) return;
        asked = Date.now();
        const since = asked - plan.checkedAt;
        if (since >= 0 && since < gap * 1000) return; // no need to wake the background for that
        chrome.runtime.sendMessage({ type: 'lockinVisit', gap }, () => { void chrome.runtime.lastError; });
    }
    const visit = gap => { if (document.visibilityState === 'visible') ask(gap); };

    // Someone who comes to a blocked page may just have deleted the event.
    const visitNow = () => visit(page.screen.has('lockin') ? Math.min(pace.open, pace.blocked) / 3 : pace.open);

    chrome.storage.local.get(['lockinPlan', 'lockinPace'], result => {
        pace = LockIns.PACES[LockIns.readPace(result.lockinPace)];
        asked = Date.now();
        follow(result.lockinPlan);
        visitNow();
    });
    chrome.storage.sync.get(PICKS_KEY, result => { picks = result[PICKS_KEY] || []; });
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes[PICKS_KEY]) picks = changes[PICKS_KEY].newValue || [];
        if (area !== 'local') return;
        uses.forEach((use, key) => { if (use.saved && changes[key] && changes[key].newValue) use.saved = changes[key].newValue; });
        if (changes.lockinPace) pace = LockIns.PACES[LockIns.readPace(changes.lockinPace.newValue)];
        if (changes.lockinPlan) follow(changes.lockinPlan.newValue);
    });
    document.addEventListener('visibilitychange', () => {
        wakeForNext();
        if (document.visibilityState === 'visible') {
            lastTick = Date.now(); // the time away doesn't count
            // Firefox on a phone sleeps in the background, so what was planned meanwhile is news.
            apply();
            visitNow();
        } else {
            saveUses();
            if (location.hostname === 'calendar.google.com') ask(JUST_NOW); // perhaps something was just added or deleted
        }
    });
    document.addEventListener('DOMContentLoaded', apply);
    const stop = page.whileVisible(() => {
        if (!alive()) return stop();
        count();
        apply();
    });
})();
