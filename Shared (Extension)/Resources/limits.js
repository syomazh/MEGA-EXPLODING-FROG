/*
 * What timers.js and lockins-page.js share: hiding parts of a page, and saying
 * how long is left, as a number on the toolbar icon and as short notes.
 *
 * Runs after content.js, screen.js, frog.js and time-left.js, and adds to their `focusPage`.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || page.hider) return;

    const TEXT = {
        partLeft: (what, minutes) => `${what} will hide in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
        andMore: (first, more) => `${first} and ${more} more`,
    };
    const NOTE_AT = { site: [5, 1], part: [1] }; // minutes left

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

    const nothing = document.createDocumentFragment();
    function isSelector(text) {
        try { nothing.querySelector(text); return true; } catch (e) { return false; }
    }

    const followers = [];
    page.onStyle = id => followers.forEach(follow => follow(id));

    /** Hides parts on behalf of one feature. `ending` is what its style ids end with. */
    page.hider = ending => {
        const applied = new Map(); // style id -> the setting it belongs to
        let parts = new Set();     // the items and selectors hidden so far

        // Some items also have a "show" rule as strong as this one, so stay after it.
        function keepLast(id) {
            const mine = document.getElementById(id);
            const setting = applied.get(id);
            const theirs = setting && document.getElementById(setting + 'Style');
            if (mine && theirs && (mine.compareDocumentPosition(theirs) & Node.DOCUMENT_POSITION_FOLLOWING)) theirs.after(mine);
        }
        followers.push(id => { const mine = id.replace(/Style$/, ending); if (applied.has(mine)) keepLast(mine); });

        return {
            /** Hides exactly these from now on. True when something new went. */
            set(items, selectors) {
                const wanted = new Map(items.map(item => [item + ending, { css: cssFor(item), setting: item }]));
                const good = selectors.filter(isSelector);
                if (good.length) wanted.set('picks' + ending, { css: good.map(s => `${s} { display: none !important; }`).join('\n') });

                const added = [...items, ...good].filter(part => !parts.has(part));
                parts = new Set([...items, ...good]);
                if (page.frog) page.frog.hide(added.map(part => (items.includes(part) ? cssFor(part) : `${part} { display: none !important; }`)).join('\n'));

                applied.forEach((setting, id) => { if (!wanted.has(id)) { page.createStyleElement(id, '', setting); applied.delete(id); } });
                wanted.forEach(({ css, setting }, id) => {
                    page.createStyleElement(id, css, setting);
                    applied.set(id, setting);
                    keepLast(id);
                });
                return added.length > 0;
            },
        };
    };

    // --- What is left ---

    // A limit that is still to come: { total: <minutes>, left: <seconds> }, and
    // `site`, which puts minutes into words, or `name` when it is for one part.

    function describe(due, minutes) {
        const site = due.find(l => l.site);
        if (site) return site.site(minutes);
        return TEXT.partLeft(due.length > 1 ? TEXT.andMore(due[0].name, due.length - 1) : due[0].name, minutes);
    }

    // The toolbar number: minutes until the next thing happens (background.js sets it).
    const byWho = new Map();
    let shown = '';
    page.showLeft = (who, limits) => {
        byWho.set(who, limits);
        const ahead = [...byWho.values()].flat().filter(l => l.left > 0);
        const seconds = Math.min(...ahead.map(l => l.left));
        const minutes = Math.ceil(seconds / 60);
        const left = ahead.length
            ? { text: String(minutes), title: describe(ahead.filter(l => l.left - seconds < 1), minutes), soon: seconds <= 60 }
            : { text: '', title: '', soon: false };
        const key = JSON.stringify(left);
        if (key === shown || (!shown && !left.text)) return;
        shown = key;
        chrome.runtime.sendMessage({ type: 'timeLeft', ...left }, () => { void chrome.runtime.lastError; });
    };

    /** A note as the time left passes one of the NOTE_AT marks. The site's own comes first. */
    page.noteIfClose = (limits, elapsed) => {
        const passed = mark => l => l.total > mark && l.left <= mark * 60 && l.left + elapsed > mark * 60;
        for (const [marks, ours] of [[NOTE_AT.site, l => l.site], [NOTE_AT.part, l => !l.site]]) {
            for (const mark of marks) {
                const due = limits.filter(ours).filter(passed(mark));
                // The time-left sign says it already.
                if (due.length && marks === NOTE_AT.site && page.timeLeft.isShown()) continue;
                if (due.length) return page.screen.note(describe(due, mark));
            }
        }
    };

    /** Whether time on this page counts just now. */
    page.isInUse = () => document.visibilityState === 'visible' && !page.screen.has() && !document.getElementById('redd-focus-access-delay');
})();
