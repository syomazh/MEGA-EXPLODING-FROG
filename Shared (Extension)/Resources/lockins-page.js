/*
 * Lock-ins, on the page: covers it while a lock-in blocks this site. It goes by
 * the plan in storage and its own clock, so it is on time without a connection.
 * See lockins.js.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || !page.screen || globalThis.lockInsRunning) return;
    globalThis.lockInsRunning = true;

    const TEXT = {
        title: 'This horse is locked in',
        body: (name, until, site) => `${name} until ${until}. ${site} opens again after that.`,
        caption: 'Blinkers on',
        soon: (site, minutes) => `Lock-in blocks ${site} in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
    };
    const NOTE_AT = 5; // minutes before
    // Seconds between looks at the calendar while this page is on screen; fewer on a phone, for its data.
    const ASK_EVERY = window.matchMedia('(hover: none)').matches ? 60 : 30;
    const ASK_EVERY_BLOCKED = 30;
    // A look is skipped if there was one this many seconds ago.
    const GAP = { soon: 3, back: 10, usual: 20 };
    const site = location.hostname.replace(/^www\./, '');

    let plan = { list: [], checkedAt: 0 };
    let mine = [];      // the ones that block this site
    let noted = null;   // the start that was announced here
    let asked = 0;      // when this page last asked for a fresh look

    const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };

    function apply() {
        const now = Date.now();
        const [current] = LockIns.under(mine, now); // the one that ends last
        page.screen.set('lockin', current ? { title: TEXT.title, body: TEXT.body(current.name, LockIns.until(current.end, now), site), caption: TEXT.caption } : null);
        if (now - asked >= (current ? ASK_EVERY_BLOCKED : ASK_EVERY) * 1000) visit(GAP.usual);
        if (current || document.visibilityState !== 'visible') return;
        const [next] = LockIns.ahead(mine, now);
        if (next && next.start !== noted && next.start - now <= NOTE_AT * 60000) {
            noted = next.start;
            page.screen.note(TEXT.soon(site, Math.ceil((next.start - now) / 60000)));
        }
    }

    function follow(next) {
        plan = next || { list: [], checkedAt: 0 };
        mine = plan.list.filter(e => LockIns.blocks(e, location.hostname));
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
        chrome.runtime.sendMessage({ type: 'lockinVisit', gap }, () => { void chrome.runtime.lastError; });
    }
    const visit = gap => { if (document.visibilityState === 'visible') ask(gap); };

    chrome.storage.local.get('lockinPlan', result => { follow(result.lockinPlan); visit(page.screen.has('lockin') ? GAP.soon : GAP.usual); });
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.lockinPlan) follow(changes.lockinPlan.newValue); });
    document.addEventListener('visibilitychange', () => {
        wakeForNext();
        if (document.visibilityState === 'visible') {
            // Firefox on a phone sleeps in the background, so what was planned meanwhile is news.
            apply();
            visit(page.screen.has('lockin') ? GAP.soon : GAP.back);
        } else if (location.hostname === 'calendar.google.com') ask(GAP.soon); // perhaps something was just added or deleted
    });
    document.addEventListener('DOMContentLoaded', apply);
    const stop = page.whileVisible(() => {
        if (alive()) apply();
        else stop();
    });
})();
