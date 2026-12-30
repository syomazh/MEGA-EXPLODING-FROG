/*
 * The frog: when time runs out for a part of the page, it walks up, leaves a
 * bomb, and the part goes with the explosion. When the whole site is blocked,
 * the page goes. limits.js and screen.js say when; what is hidden or blocked
 * never depends on this, only the moment it is seen to go.
 *
 * Not for what is already due when a page loads, in a tab in the background,
 * for people who ask for less motion, or with "Frog and bombs" turned off
 * (storage.sync frogAnimations: false).
 *
 * The pictures are made in animation-creation, where preview.html shows them.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || page.frog) return;

    const AT_ONCE = 3;          // frogs
    const LOADING = 3000;       // ms after the page starts that don't count as being on it
    const LONGEST = 7000;       // ms that anything may be kept on show for this
    const FUSE = 1100;
    const TNT = 1 / 64;
    const STRIP = { frames: 12, width: 400, height: 238, step: 0.105, frame: 45 }; // step: how far it gets in a frame, in frogs

    // Width beside height, and width beside the frog's
    const BOMBS = { round: [240 / 196, 0.42], 'little-boy': [400 / 120, 0.8], cutaway: [400 / 121, 0.8], tnt: [200 / 222, 0.42] };
    // hides: how far into it the part is covered. ratio and size are for the see-through ones, which may be bigger than the part.
    const BOOMS = {
        'boom-fireball': { ms: 1870, hides: 0.3, ratio: 480 / 270, size: 1.5 },
        'boom-supernova': { ms: 2520, hides: 0.2, ratio: 480 / 270, size: 1.7 },
        'boom-mushroom': { ms: 2520, hides: 0.35, ratio: 320 / 224, size: 1.5 },
        'nuke-wide': { ms: 3100, hides: 0 },
        'nuke-tall': { ms: 2310, hides: 0 },
        'nuke-flash': { ms: 3410, hides: 0 },
    };

    const began = Date.now();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let wanted = true;
    chrome.storage.sync.get('frogAnimations', result => { wanted = result.frogAnimations !== false; });
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'sync' && changes.frogAnimations) wanted = changes.frogAnimations.newValue !== false; });

    const canShow = () => wanted && !calm.matches && document.visibilityState === 'visible' && document.readyState === 'complete' && Date.now() - began > LOADING;
    const any = list => list[Math.floor(Math.random() * list.length)];
    const wait = ms => new Promise(done => setTimeout(done, ms));

    function boomFor({ width, height }) {
        const shape = width / height;
        if (width < 160 || height < 90) return 'boom-fireball';
        if (shape < 0.75) return 'nuke-tall';
        if (shape < 2.2) return any(['nuke-wide', 'boom-fireball', 'boom-supernova', 'boom-mushroom']);
        return any(['boom-fireball', 'boom-supernova']);
    }
    const bombFor = tnt => (Math.random() < tnt ? 'tnt' : any(['round', 'little-boy', 'cutaway']));

    // --- Drawing ---

    function put(parent, box, style) {
        const el = document.createElement('div');
        el.style.position = 'absolute';
        Object.entries(box).forEach(([k, v]) => { el.style[k] = `${v}px`; });
        Object.assign(el.style, style);
        parent.append(el);
        return el;
    }

    // The same address twice would carry on where the first one was, so each gets its own.
    let plays = 0;
    async function picture(name) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = `${chrome.runtime.getURL(`images/frog/${name}.webp`)}?${++plays}`;
        Object.assign(img.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover' });
        await Promise.race([img.decode(), wait(2000).then(() => { throw new Error('slow'); })]);
        return img;
    }

    const running = new Set(); // what to do to end each one now
    document.addEventListener('visibilitychange', () => { if (document.hidden) running.forEach(end => end()); });

    /**
     * One frog, one bomb, one explosion in `layer`, around `box`. Calls `gone`
     * when it is covered, or at once if it can't be shown, and `after` at the end.
     */
    async function show(layer, box, boomName, gone, after = () => {}, tnt = TNT) {
        let over = false;
        const end = () => {
            if (over) return;
            over = true;
            running.delete(end);
            gone();
            layer.remove();
            after();
        };
        if (document.hidden) return end();
        running.add(end);
        try {
            const bombName = bombFor(tnt);
            const [walk, bombPicture, spark] = await Promise.all([picture('frog-walk'), picture(`bomb-${bombName}`),
                bombName === 'round' ? picture('bomb-round-spark') : bombName === 'tnt' ? picture('bomb-tnt') : null]);

            // Along the bottom of the box, from the nearer side of the window and off the other.
            const width = Math.max(90, Math.min(210, box.width * 0.5));
            const height = width * STRIP.height / STRIP.width;
            const middle = box.left + box.width / 2;
            const toRight = middle < innerWidth / 2;
            const top = Math.max(0, Math.min(innerHeight - height - 4, box.top + box.height - height * 0.8));
            const from = toRight ? -width : innerWidth;
            const to = toRight ? innerWidth : -width;
            const way = Math.abs(middle - width / 2 - from);
            // Faster when it has far to go, but its feet always stay where they are put.
            const frame = Math.max(22, Math.min(STRIP.frame, 2000 * STRIP.step * width / Math.max(way, 1)));
            const speed = STRIP.step * width / frame;

            // A thin light edge, so that a dark frog shows on a dark page.
            const edge = { filter: 'drop-shadow(0 0 1px rgba(207, 212, 218, 0.9))' };
            const frog = put(layer, { left: 0, top, width, height }, { overflow: 'hidden', ...edge });
            Object.assign(walk.style, { right: 'auto', width: `${STRIP.frames * 100}%`, objectFit: 'fill' });
            frog.append(walk);
            walk.animate({ transform: ['translateX(0)', 'translateX(-100%)'] }, { duration: frame * STRIP.frames, iterations: Infinity, easing: `steps(${STRIP.frames})` });
            const flip = toRight ? ' scaleX(-1)' : '';
            frog.animate({ transform: [`translateX(${from}px)${flip}`, `translateX(${to}px)${flip}`] }, { duration: Math.abs(to - from) / speed, fill: 'forwards' })
                .onfinish = () => frog.remove();
            await wait(way / speed);
            if (over) return;

            const [ratio, share] = BOMBS[bombName];
            const wide = width * share;
            const bomb = put(layer, { left: middle - wide / 2, top: top + height - wide / ratio, width: wide, height: wide / ratio }, { transformOrigin: '50% 100%', ...edge });
            bomb.append(bombPicture);
            if (spark) bomb.append(spark);
            if (bombName === 'round') {
                spark.style.transformOrigin = '85.6% 18%';
                spark.animate({ transform: ['scale(1)', 'scale(0.8) rotate(20deg)', 'scale(1.15) rotate(-15deg)', 'scale(1)'] }, { duration: 240, iterations: Infinity });
            } else if (bombName === 'tnt') {
                // As in the game: it blinks white, then swells just before it goes.
                spark.style.filter = 'brightness(0) invert(1)';
                spark.animate({ opacity: [0, 0.75] }, { duration: 360, iterations: Infinity, easing: 'steps(2, jump-none)' });
                bomb.animate({ transform: ['scale(1)', 'scale(1.3)'] }, { duration: 260, delay: FUSE - 260, fill: 'forwards', easing: 'ease-in' });
            } else bomb.animate({ transform: ['rotate(0)', 'rotate(-3deg)', 'rotate(3deg)', 'rotate(0)'] }, { duration: 160, iterations: Infinity, delay: FUSE / 2 });
            layer.append(frog); // it walks in front of what it left
            await wait(FUSE);
            if (over) return;

            const boom = BOOMS[boomName];
            const places = boom.ratio ? around(box, boom) : [box];
            const pictures = await Promise.all(places.map(() => picture(boomName)));
            if (over) return;
            const blasts = pictures.map((img, i) => { const el = put(layer, places[i], { overflow: 'hidden' }); el.append(img); return el; });
            bomb.remove();
            await wait(boom.ms * boom.hides);
            gone();
            await wait(boom.ms * (1 - boom.hides) - (boom.ratio ? 0 : 500));
            blasts.forEach(el => el.animate({ opacity: [1, 0] }, { duration: boom.ratio ? 1 : 500, fill: 'forwards' }));
            // The frog may still be on its way out.
            await wait(Math.max(500, Math.abs(to - from) / speed - way / speed - FUSE - boom.ms));
        } catch (e) { /* the page doesn't let it load: do without */ }
        end();
    }

    /** Where the see-through ones go: one over the box, or a row of them along a thin strip. */
    function around(box, { ratio, size }) {
        const height = Math.max(box.height * size, 90, box.width / ratio / 4);
        const count = box.width / box.height < 2.5 ? 1 : Math.min(6, Math.ceil(box.width / (height * ratio * 0.62)));
        const width = Math.max(height * ratio, box.width / count * 1.4);
        return Array.from({ length: count }, (_, i) => ({
            left: box.left + box.width * (i + 0.5) / count - width / 2, top: box.top + box.height / 2 - width / ratio / 2, width, height: width / ratio,
        }));
    }

    // --- Parts of the page ---

    /** The part of an element that is on screen, or null when that is next to nothing. */
    function onScreen(el) {
        const r = el.getBoundingClientRect();
        const left = Math.max(0, r.left);
        const top = Math.max(0, r.top);
        const width = Math.min(innerWidth, r.right) - left;
        const height = Math.min(innerHeight, r.bottom) - top;
        return width >= 20 && height >= 12 && getComputedStyle(el).visibility === 'visible' ? { left, top, width, height } : null;
    }

    /** Keeps an element as it is, whatever the page's styles say, until the function it returns is called. */
    function hold(el) {
        const keep = { display: getComputedStyle(el).display, visibility: 'visible' };
        const before = Object.keys(keep).map(k => [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
        Object.entries(keep).forEach(([k, v]) => el.style.setProperty(k, v, 'important'));
        return () => before.forEach(([k, value, priority]) => {
            if (value) el.style.setProperty(k, value, priority);
            else el.style.removeProperty(k);
        });
    }

    /** What some CSS is about to hide. */
    function hiddenBy(css) {
        const found = new Set();
        for (const [, selector, rule] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            if (!/display\s*:\s*none|visibility\s*:\s*hidden/.test(rule)) continue;
            try { document.querySelectorAll(selector).forEach(el => found.add(el)); } catch (e) { /* not for this browser */ }
        }
        return [...found];
    }

    let waiting = []; // { el, box, let go }
    let frogs = 0;

    /** Sends one frog to an element. Calls `release` once, when it is covered, and `after` when it is all over. */
    function attack(el, box, later, release, after, tnt) {
        let done = false;
        const gone = () => {
            if (done) return;
            done = true;
            clearTimeout(limit);
            release();
        };
        const limit = setTimeout(gone, LONGEST);
        const host = document.createElement('div');
        host.className = 'focus-frog';
        const fixed = { position: 'fixed', inset: '0', display: 'block', margin: '0', padding: '0', 'z-index': '2147483647', 'pointer-events': 'none' };
        Object.entries(fixed).forEach(([k, v]) => host.style.setProperty(k, v, 'important'));
        const layer = document.createElement('div');
        host.attachShadow({ mode: 'closed' }).append(layer);
        (page.getUiLayer() || document.body).append(host);

        // Stay with the part while the page scrolls.
        const start = el.getBoundingClientRect();
        let [dx, dy, scrolled] = [0, 0, scrollY];
        const follow = () => {
            if (!host.isConnected) return;
            if (!done) {
                const now = el.getBoundingClientRect();
                [dx, dy, scrolled] = [now.left - start.left, now.top - start.top, scrollY];
            }
            layer.style.transform = `translate(${dx}px, ${dy + (done ? scrolled - scrollY : 0)}px)`;
            requestAnimationFrame(follow);
        };
        requestAnimationFrame(follow);
        wait(later).then(() => show(layer, box, boomFor(box), gone, () => {
            host.remove();
            page.releaseUiLayerIfEmpty();
            after();
        }, tnt));
    }

    function sendFrogs() {
        const all = waiting;
        waiting = [];
        const outer = all.filter(a => !all.some(b => b !== a && b.el !== a.el && b.el.contains(a.el)));
        const chosen = outer.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height).slice(0, AT_ONCE - frogs);
        // Each frog's part takes what is inside it along; the rest goes with the first explosion.
        const rest = all.filter(a => !chosen.some(c => c.el.contains(a.el)));
        chosen.forEach((target, i) => {
            const mine = all.filter(a => target.el.contains(a.el));
            frogs++;
            attack(target.el, target.box, i * 250, () => mine.concat(rest.splice(0)).forEach(a => a.release()), () => { frogs--; });
        });
        if (!chosen.length) rest.forEach(a => a.release());
    }

    page.frog = {
        /** Call just before `css` hides something. */
        hide(css) {
            if (!css || !canShow() || frogs >= AT_ONCE) return;
            const here = hiddenBy(css).map(el => ({ el, box: onScreen(el) })).filter(a => a.box && !waiting.some(w => w.el === a.el)).slice(0, 100);
            if (!here.length) return;
            here.forEach(a => { a.release = hold(a.el); });
            // Several parts may be due at the same moment.
            if (!waiting.length) setTimeout(sendFrogs, 30);
            waiting.push(...here);
        },

        /** For fun mode, which was asked for, so no settings apply. False when the element isn't on screen. */
        send(el, gone, after, tnt) {
            const box = onScreen(el);
            if (!box) return false;
            attack(el, box, 0, gone, after, tnt);
            return true;
        },

        /** Plays over the whole window, inside `root`. False when it won't; otherwise calls `gone` when the page is covered. */
        block(root, gone) {
            if (!canShow()) return false;
            const layer = put(root, {}, { inset: '0', overflow: 'hidden', pointerEvents: 'none' });
            let done = false;
            const once = () => { if (!done) { done = true; clearTimeout(limit); gone(); } };
            const limit = setTimeout(once, LONGEST);
            show(layer, { left: 0, top: 0, width: innerWidth, height: innerHeight }, 'nuke-flash', once);
            return true;
        },
    };
})();
