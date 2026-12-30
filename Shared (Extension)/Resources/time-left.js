/*
 * The time-left sign: a small box in the corner that says how many minutes are
 * left until the whole site is blocked, with a frog on it unless "Frog and
 * bombs" is off. timers.js and lockins-page.js say how long that is.
 *
 * Each site has its own switch, in the popup under Time limit (timers-popup.js):
 * storage.sync `${site}ShowTimeLeft`. It comes back with every page, and only
 * its × puts it away.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || page.timeLeft) return;

    const KEY = `${page.site}ShowTimeLeft`;
    const site = location.hostname.replace(/^www\./, '');
    const TEXT = {
        left: minutes => `${minutes} min left`,
        until: minutes => `${minutes} min left until ${site} is blocked`,
        hide: 'Hide until the next page',
    };

    const byWho = new Map(); // who -> seconds
    let wanted = false;
    let withFrog = true;
    let putAway = false;
    let sign = null;

    function make() {
        const host = document.createElement('div');
        host.id = 'focus-time-left';
        // `all` first: undoes whatever the page says about every div.
        const box = { all: 'initial', position: 'fixed', inset: 'auto', right: '0', bottom: '0', display: 'block', width: 'auto', height: 'auto', margin: '0', padding: '0', border: '0', 'z-index': '2147483645', 'pointer-events': 'none' };
        Object.entries(box).forEach(([k, v]) => host.style.setProperty(k, v, 'important'));
        const root = host.attachShadow({ mode: 'closed' });
        const style = document.createElement('style');
        style.textContent = `
            .sign { position: relative; width: max-content; margin: 0 20px 20px 0; color: #202122; pointer-events: auto; }
            .frog { padding-top: 26px; }
            img { position: absolute; z-index: 1; left: 11px; top: 0; width: 66px; height: auto; pointer-events: none; filter: drop-shadow(0 1px 0.8px rgba(0, 0, 0, 0.4)); }
            .box { box-sizing: border-box; display: flex; align-items: center; gap: 2px; height: 34px; padding: 0 3px 0 12px; border: 1px solid #a2a9b1;
                background: #f8f9fa; box-shadow: 0 2px 7px rgba(0, 0, 0, 0.18); white-space: nowrap; }
            .frog .box { height: 43px; }
            .time { font: 17px/20px "Linux Libertine", Georgia, Times, "Source Serif 4", serif; cursor: default; }
            .frog .time { align-self: flex-end; padding-bottom: 4px; }
            button { width: 28px; height: 28px; margin: 0; padding: 0; border: 0; background: none; color: #54595d; font: 20px/1 sans-serif; cursor: pointer; }
            button:hover { background: #dadde3; color: #202122; }
            button:focus-visible { outline: 2px solid #3366cc; outline-offset: -2px; }
            .dark { color: #eaecf0; }
            .dark .box { border-color: #72777d; background: #202122; }
            .dark button { color: #a2a9b1; }
            .dark button:hover { background: #404244; color: #eaecf0; }
            @media (hover: none) { button { width: 34px; height: 32px; font-size: 22px; } }
            /* Above the bar that many sites have at the bottom on a phone */
            @media (max-width: 600px) { .sign { margin: 0 12px 64px 0; } }`;
        const el = document.createElement('div');
        el.className = 'sign';
        el.setAttribute('role', 'note');
        const frog = document.createElement('img');
        frog.src = chrome.runtime.getURL('images/frog/frog-sign.webp');
        frog.alt = '';
        const boxEl = document.createElement('div');
        boxEl.className = 'box';
        const time = document.createElement('span');
        time.className = 'time';
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = '×';
        close.title = TEXT.hide;
        close.setAttribute('aria-label', TEXT.hide);
        close.addEventListener('click', () => { putAway = true; draw(); });
        // The page has no business with clicks on this.
        ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach(t => el.addEventListener(t, e => e.stopPropagation()));
        boxEl.append(time, close);
        el.append(boxEl);
        root.append(style, el);
        return { host, el, frog, time };
    }

    function draw() {
        const seconds = Math.min(...byWho.values());
        const covered = page.screen.has() || document.getElementById('redd-focus-access-delay');
        if (!wanted || putAway || covered || !(seconds > 0 && seconds < Infinity)) {
            if (sign) sign.host.remove();
            sign = null;
            return;
        }
        if (!sign) sign = make();
        const minutes = Math.ceil(seconds / 60);
        if (sign.time.textContent !== TEXT.left(minutes)) {
            sign.time.textContent = TEXT.left(minutes);
            sign.time.title = TEXT.until(minutes);
        }
        sign.el.classList.toggle('dark', page.isDark());
        sign.el.classList.toggle('frog', withFrog);
        if (withFrog && !sign.frog.isConnected) sign.el.prepend(sign.frog);
        else if (!withFrog && sign.frog.isConnected) sign.frog.remove();
        // Beside the body rather than in it: some sites clear out what they don't know there.
        if (!sign.host.isConnected) document.documentElement.append(sign.host);
    }

    page.timeLeft = {
        /** Seconds until `who` blocks the whole site, or null when it won't. */
        set(who, seconds) {
            if (seconds === null) byWho.delete(who);
            else byWho.set(who, seconds);
            draw();
        },
        isShown: () => !!sign,
    };

    chrome.storage.sync.get([KEY, 'frogAnimations'], result => {
        wanted = result[KEY] === true;
        withFrog = result.frogAnimations !== false;
        draw();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        if (changes[KEY]) {
            wanted = changes[KEY].newValue === true;
            putAway = false; // just turned on, so show it
        }
        if (changes.frogAnimations) withFrog = changes.frogAnimations.newValue !== false;
        if (changes[KEY] || changes.frogAnimations) draw();
    });
})();
