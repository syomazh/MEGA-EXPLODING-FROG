/*
 * What this extension puts over a page: the full block screen and the short
 * note near the bottom. timers.js and lockins-page.js both use it, through
 * `focusPage`, so that only one of each shows at a time.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || page.screen) return;

    const PICTURE = 'images/mascot.svg';
    const NOTE_SECONDS = 6;
    const FIRST = ['lockin', 'timer']; // whose words show when both block

    // --- Blocking ---

    const wanted = new Map(); // who -> { title, body, caption }
    let screen = null;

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
            figure { box-sizing: border-box; width: min(100%, 260px); margin: 0 auto; padding: 4px; border: 1px solid #c8ccd1; background: #f8f9fa; text-align: center; }
            figure div { padding: 24px 0; border: 1px solid #c8ccd1; background: #fff; }
            img { display: inline-block; width: 140px; height: auto; }
            figcaption { padding: 6px 4px 4px; font-size: 14px; }
            .dark { background: #101418; color: #eaecf0; }
            .dark h1 { border-color: #72777d; }
            .dark figure { border-color: #54595d; background: #202122; }
            .dark figure div { border-color: #54595d; background: #101418; }
            .dark img { filter: invert(1); }`;
        const sheet = document.createElement('div');
        sheet.className = 'page';
        const title = document.createElement('h1');
        const body = document.createElement('p');
        const figure = document.createElement('figure');
        const picture = document.createElement('div');
        const img = document.createElement('img');
        img.src = chrome.runtime.getURL(PICTURE);
        img.alt = '';
        const caption = document.createElement('figcaption');
        picture.append(img);
        figure.append(picture, caption);
        sheet.append(title, body, figure);
        root.append(style, sheet);
        return { host, root, sheet, title, body, caption };
    }

    function update() {
        const words = wanted.get(FIRST.find(who => wanted.has(who)));
        if (!words) {
            if (!screen) return;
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
            // It blocks from now on, but may show only once the frog's bomb goes off (frog.js).
            if (page.frog && page.frog.block(mine.root, () => { mine.sheet.style.visibility = ''; })) mine.sheet.style.visibility = 'hidden';
            page.createStyleElement('siteTimer', 'html, body { overflow: hidden !important; }');
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            ['keydown', 'keypress', 'keyup'].forEach(t => window.addEventListener(t, stopKeys, true));
            document.addEventListener('play', stopMedia, true);
        }
        document.querySelectorAll('video, audio').forEach(m => { if (!m.paused) m.pause(); });
        ['title', 'body', 'caption'].forEach(k => { if (screen[k].textContent !== words[k]) screen[k].textContent = words[k]; });
        screen.host.setAttribute('aria-label', words.title);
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
        style.textContent = `
            div { position: absolute; right: 20px; bottom: 20px; box-sizing: border-box; max-width: calc(100% - 32px); padding: 7px 12px;
                border: 1px solid #a2a9b1; border-radius: 2px; background: #f8f9fa; color: #202122; font: 14px/1.4 sans-serif;
                opacity: 0; animation: note ${NOTE_SECONDS}s ease-in-out; }
            .dark { border-color: #72777d; background: #202122; color: #eaecf0; }
            @media (max-width: 600px) { div { right: auto; left: 50%; transform: translateX(-50%); bottom: 76px; width: max-content; } }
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
        /** words: { title, body, caption } to block the page on behalf of `who`, or null to stop. */
        set(who, words) {
            if (words) wanted.set(who, words);
            else wanted.delete(who);
            update();
        },
        has: who => (who ? wanted.has(who) : wanted.size > 0),
        note: showNote,
    };
})();
