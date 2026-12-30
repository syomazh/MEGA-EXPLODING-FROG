/*
 * What this extension puts over a page: the full block screen and the short
 * note near the bottom. timers.js and lockins-page.js both use it, through
 * `focusPage`, so that only one of each shows at a time.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || page.screen) return;

    const NOTE_SECONDS = 6;
    const FIRST = ['lockin', 'timer', 'redirect']; // whose words show when more than one blocks

    // --- Blocking ---

    const wanted = new Map(); // who -> { title, body, caption, to }
    let screen = null;

    // --- Going somewhere else instead ---

    // At once the first time. For someone who comes straight back there is a
    // countdown on a covered page: the popup only shows the settings of the site
    // it is opened on, and there would be no getting to them otherwise.
    const WENT = 'wentFrom';    // storage.local: { <site>: [<ms>, ...] }
    const STRAIGHT_BACK = 10000; // ms
    const COUNTDOWN = 5;        // seconds
    const TEXT = {
        title: where => `Taking you to ${where}`,
        body: `To change this, open ${chrome.runtime.getManifest().name} now. The countdown waits while it is open.`,
    };
    const bare = host => host.replace(/^(www|m)\./, '');
    const hostOf = href => bare(new URL(href).hostname);
    let going = null; // { href, left: <seconds, or null when there is no countdown>, timer }

    // The popup holds a line open to the page it is about for as long as it is open (timers-popup.js).
    let popups = 0;
    chrome.runtime.onConnect.addListener(port => {
        if (port.name !== 'popup') return;
        popups += 1;
        port.onDisconnect.addListener(() => { popups -= 1; });
    });

    /** Whether this is the page to go to, or one below it. */
    function isThere(href) {
        const to = new URL(href);
        const path = to.pathname.replace(/\/$/, '');
        if (hostOf(href) !== bare(location.hostname) || (!path && !to.search)) return false;
        const here = new URLSearchParams(location.search);
        return (location.pathname.replace(/\/$/, '') === path || location.pathname.startsWith(`${path}/`))
            && [...to.searchParams].every(([k, v]) => here.get(k) === v);
    }

    function stay() {
        if (going) clearInterval(going.timer);
        going = null;
    }

    function goTo(href) {
        if (going && going.href === href) return;
        stay();
        const mine = going = { href, left: null, timer: null };
        chrome.storage.local.get(WENT, result => {
            if (going !== mine) return;
            const now = Date.now();
            const recent = Object.entries(result[WENT] || {}).map(([site, times]) => [site, times.filter(t => now - t < STRAIGHT_BACK)]).filter(([, times]) => times.length);
            const times = (recent.find(([site]) => site === page.site) || [])[1] || [];
            const leave = () => {
                chrome.storage.local.set({ [WENT]: { ...Object.fromEntries(recent), [page.site]: [...times, Date.now()].slice(-3) } });
                location.replace(href);
            };
            // Going to a page of the same site leaves its settings in reach, so that only has to stop going round in circles.
            const wait = hostOf(href) === bare(location.hostname) ? times.length > 2 : times.length > 0;
            if (!wait) return leave();
            mine.left = COUNTDOWN;
            mine.timer = setInterval(() => {
                if (document.visibilityState !== 'visible' || popups > 0) return;
                mine.left -= 1;
                if (mine.left > 0) return update();
                clearInterval(mine.timer);
                leave();
            }, 1000);
            update();
        });
    }

    const stopKeys = e => { if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.key)) e.stopImmediatePropagation(); };
    const stopMedia = e => { if (e.target && e.target.pause) e.target.pause(); };

    function makeScreen() {
        const host = document.createElement('div');
        host.id = 'focus-timer-block';
        host.setAttribute('role', 'dialog');
        const box = { position: 'fixed', inset: '0', display: 'block', margin: '0', padding: '0', 'z-index': '2147483647', 'pointer-events': 'auto' };
        Object.keys(box).forEach(k => host.style.setProperty(k, box[k], 'important'));
        const root = host.attachShadow({ mode: 'closed' });
        const style = document.createElement('style');
        style.textContent = `
            .page { position: absolute; inset: 0; box-sizing: border-box; overflow-y: auto; padding: max(24px, 10vh) max(20px, calc(50vw - 30rem)) 24px;
                background: #fff; color: #202122; font: 16px/1.6 sans-serif; text-align: left; }
            h1 { margin: 0 0 12px; padding: 0 0 6px; border-bottom: 1px solid #a2a9b1; font: 400 clamp(1.75rem, 5vw, 2.5rem)/1.3 "Linux Libertine", Georgia, Times, "Source Serif 4", serif; }
            p { margin: 0 0 24px; }
            figure { box-sizing: border-box; width: min(100%, 420px); margin: 0 auto; padding: 4px; border: 1px solid #c8ccd1; background: #f8f9fa; text-align: center; }
            figure div { padding: 24px 0; border: 1px solid #c8ccd1; background: #fff; }
            figcaption { padding: 6px 4px 4px; font-size: 14px; }
            .dark { background: #101418; color: #eaecf0; }
            .dark h1 { border-color: #72777d; }
            .dark figure { border-color: #54595d; background: #202122; }
            .dark figure div { border-color: #54595d; background: #101418; }`;
        const sheet = document.createElement('div');
        sheet.className = 'page';
        const title = document.createElement('h1');
        const body = document.createElement('p');
        const figure = document.createElement('figure');
        const picture = document.createElement('div');
        const caption = document.createElement('figcaption');
        picture.append(laserFrog(385));
        figure.append(picture, caption);
        sheet.append(title, body, figure);
        root.append(style, sheet);
        return { host, root, sheet, title, body, caption };
    }

    function update() {
        const words = wanted.get(FIRST.find(who => wanted.has(who)));
        if (!words) {
            if (!screen) return;
            stay();
            screen.host.remove();
            screen = null;
            page.releaseUiLayerIfEmpty();
            page.createStyleElement('siteTimer', '');
            ['keydown', 'keypress', 'keyup'].forEach(t => window.removeEventListener(t, stopKeys, true));
            document.removeEventListener('play', stopMedia, true);
            return;
        }
        if (!screen) {
            const mine = makeScreen();
            screen = mine;
            const covered = () => { mine.sheet.style.visibility = ''; mine.covered = true; if (screen === mine) update(); };
            // It blocks from now on, but may show only once the frog's bomb goes off (frog.js).
            if (page.frog && page.frog.block(mine.root, covered)) mine.sheet.style.visibility = 'hidden';
            else covered();
            page.createStyleElement('siteTimer', 'html, body { overflow: hidden !important; }');
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            ['keydown', 'keypress', 'keyup'].forEach(t => window.addEventListener(t, stopKeys, true));
            document.addEventListener('play', stopMedia, true);
        }
        document.querySelectorAll('video, audio').forEach(m => { if (!m.paused) m.pause(); });
        // Not before the frog is done with the page
        if (words.to && screen.covered) goTo(words.to);
        else stay();
        const counting = going && going.left !== null;
        const shown = words.to ? { title: TEXT.title(hostOf(words.to)), body: counting ? TEXT.body : '', caption: counting ? String(going.left) : words.caption } : words;
        ['title', 'body', 'caption'].forEach(k => { if (screen[k].textContent !== shown[k]) screen[k].textContent = shown[k]; });
        screen.host.setAttribute('aria-label', shown.title);
        screen.sheet.classList.toggle('dark', page.isDark());
        // Last in the layer, so it also covers the delay screen.
        const parent = page.getUiLayer() || document.body || document.documentElement;
        if (screen.host.parentNode !== parent || screen.host.nextSibling) parent.append(screen.host);
    }

    // --- The note ---

    let note = null;
    function showNote(text) {
        if (note) note.remove();
        const host = document.createElement('div');
        host.id = 'focus-timer-note';
        host.setAttribute('role', 'status');
        const box = { position: 'fixed', inset: '0', display: 'block', margin: '0', padding: '0', 'z-index': '2147483646', 'pointer-events': 'none' };
        Object.keys(box).forEach(k => host.style.setProperty(k, box[k], 'important'));
        const root = host.attachShadow({ mode: 'closed' });
        const style = document.createElement('style');
        const above = page.timeLeft && page.timeLeft.isShown(); // the time-left sign is in that corner
        style.textContent = `
            div { position: absolute; right: 20px; bottom: ${above ? 100 : 20}px; box-sizing: border-box; max-width: calc(100% - 32px); padding: 7px 12px;
                border: 1px solid #a2a9b1; border-radius: 2px; background: #f8f9fa; color: #202122; font: 14px/1.4 sans-serif;
                opacity: 0; animation: note ${NOTE_SECONDS}s ease-in-out; }
            .dark { border-color: #72777d; background: #202122; color: #eaecf0; }
            @media (max-width: 600px) { div { right: auto; left: 50%; transform: translateX(-50%); bottom: ${above ? 144 : 76}px; width: max-content; } }
            @keyframes note { 0%, 100% { opacity: 0; } 10%, 85% { opacity: 0.95; } }`;
        const line = document.createElement('div');
        line.textContent = text;
        line.classList.toggle('dark', page.isDark());
        root.append(style, line);
        (page.getUiLayer() || document.body || document.documentElement).append(host);
        note = host;
        setTimeout(() => {
            host.remove();
            if (note === host) note = null;
            page.releaseUiLayerIfEmpty();
        }, NOTE_SECONDS * 1000);
    }

    page.screen = {
        /**
         * words: { title, body, caption } to block the page on behalf of `who`, or
         * null to stop. With an address as `to`, it goes there instead, and that
         * page itself stays open.
         */
        set(who, words) {
            const href = words && words.to ? page.resolveRedirectTarget(words.to) : null;
            if (href && isThere(href)) words = null;
            else if (words) words = { ...words, to: href };
            if (words) wanted.set(who, words);
            else wanted.delete(who);
            update();
        },
        has: who => (who ? wanted.has(who) : wanted.size > 0),
        note: showNote,
    };
})();
