/*
 * Fun mode: click anything on the page and a frog comes and blows it up.
 * Nothing is saved, so a reload brings it all back. Started by holding Pick… in
 * the popup for three seconds (fun-popup.js), ended by Esc, its × or leaving
 * the page. Until it is started this only waits for that one message.
 */
(function () {
    const page = globalThis.focusPage;
    if (!page || !page.frog || page.funMode) return;
    page.funMode = true;

    const AT_ONCE = 5;   // frogs
    const IN_LINE = 20;  // things waiting for one
    const TNT = 1 / 32;
    const TEXT = { name: 'Fun mode', stop: 'Stop' };

    let on = null; // { cover, outline, tag }
    let out = 0;
    let line = [];
    const called = new WeakSet();

    const important = (el, style) => Object.entries(style).forEach(([k, v]) => el.style.setProperty(k, v, 'important'));

    /** What is under the pointer: the innermost thing, or what is around it when that isn't much bigger: a video's whole card. */
    function thingAt(x, y) {
        const layer = page.getUiLayer();
        let el = document.elementsFromPoint(x, y).find(e => !(layer && layer.contains(e)) && !on.cover.contains(e) && !on.tag.contains(e));
        const area = e => { const r = e.getBoundingClientRect(); return r.width * r.height; };
        const isPage = e => !e || e === document.body || e === document.documentElement;
        while (!isPage(el) && !isPage(el.parentElement) && area(el.parentElement) <= area(el) * 1.5) el = el.parentElement;
        // Not everything there is at once.
        return isPage(el) || area(el) > innerWidth * innerHeight * 0.9 || called.has(el) ? null : el;
    }

    function point(event) {
        if (!on) return;
        const el = event && event.pointerType !== 'touch' ? thingAt(event.clientX, event.clientY) : null;
        if (!el) { important(on.outline, { display: 'none' }); return; }
        const r = el.getBoundingClientRect();
        important(on.outline, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    }

    function call(event) {
        event.preventDefault();
        event.stopPropagation();
        if (page.screen.has()) return stop();
        const el = thingAt(event.clientX, event.clientY);
        if (!el || line.length >= IN_LINE) return;
        called.add(el);
        line.push(el);
        point(null);
        next();
    }

    function next() {
        while (line.length && out < AT_ONCE) {
            const el = line.shift();
            // It leaves a hole, so that nothing moves while the other frogs are on their way.
            const sent = page.frog.send(el, () => important(el, { visibility: 'hidden', opacity: '0', 'pointer-events': 'none' }), () => { out -= 1; next(); }, TNT);
            if (sent) out += 1;
            else called.delete(el);
        }
    }

    function onKey(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        stop();
    }

    function start() {
        if (on || page.screen.has()) return !!on;
        const everywhere = { all: 'initial', position: 'fixed', inset: '0', display: 'block', 'pointer-events': 'auto', cursor: 'crosshair', 'z-index': '2147483645' };
        const cover = document.createElement('div');
        important(cover, everywhere);
        cover.addEventListener('pointermove', point);
        cover.addEventListener('pointerleave', () => point(null));
        cover.addEventListener('click', call);
        ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick', 'contextmenu'].forEach(t => cover.addEventListener(t, e => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); }));

        const outline = document.createElement('div');
        important(outline, { all: 'initial', position: 'fixed', display: 'none', 'box-sizing': 'border-box', border: '2px dashed #d33', 'pointer-events': 'none', 'z-index': '2147483646' });

        const tag = document.createElement('div');
        important(tag, { all: 'initial', position: 'fixed', top: '12px', right: '12px', display: 'block', 'z-index': '2147483647' });
        const root = tag.attachShadow({ mode: 'closed' });
        const style = document.createElement('style');
        style.textContent = `
            div { display: flex; align-items: center; height: 34px; padding: 0 3px 0 12px; border: 1px solid #a2a9b1; background: #f8f9fa; color: #202122;
                box-shadow: 0 2px 7px rgba(0, 0, 0, 0.18); font: 17px/20px "Linux Libertine", Georgia, Times, "Source Serif 4", serif; cursor: default; white-space: nowrap; }
            button { width: 32px; height: 30px; margin: 0 0 0 2px; padding: 0; border: 0; background: none; color: #54595d; font: 20px/1 sans-serif; cursor: pointer; }
            button:hover { background: #dadde3; color: #202122; }
            .dark { border-color: #72777d; background: #202122; color: #eaecf0; }
            .dark button { color: #a2a9b1; }
            .dark button:hover { background: #404244; color: #eaecf0; }`;
        const box = document.createElement('div');
        box.classList.toggle('dark', page.isDark());
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = '×';
        close.title = TEXT.stop;
        close.setAttribute('aria-label', `${TEXT.stop} ${TEXT.name.toLowerCase()}`);
        close.addEventListener('click', e => { e.stopPropagation(); stop(); });
        box.append(TEXT.name, close);
        root.append(style, box);

        on = { cover, outline, tag };
        (page.getUiLayer() || document.body).append(cover, outline, tag);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('scroll', hideOutline, { capture: true, passive: true });
        return true;
    }
    const hideOutline = () => point(null);

    /** Frogs that are out finish what they came for. */
    function stop() {
        if (!on) return;
        Object.values(on).forEach(el => el.remove());
        on = null;
        line = [];
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('scroll', hideOutline, true);
        page.releaseUiLayerIfEmpty();
    }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message && message.type === 'funMode') sendResponse({ active: start() });
    });
})();
