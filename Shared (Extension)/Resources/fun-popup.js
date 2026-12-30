/*
 * The way into fun mode (fun-mode.js): hold Pick… for three seconds. A shorter
 * press is an ordinary click.
 */
(function () {
    const HOLD = 3000;
    const HINT = 1000; // from here it says that it noticed
    const TEXT = 'Keep holding…';
    let held = null; // { button, text, timers }
    let started = false;

    const pickButton = event => event.target.closest && event.target.closest('button[id$="AddElementButton"]');

    function letGo() {
        if (!held) return;
        held.timers.forEach(clearTimeout);
        if (held.button.textContent === TEXT) held.button.textContent = held.text;
        held = null;
    }

    function start() {
        started = true;
        letGo();
        chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
            if (!tabs || !tabs[0]) return;
            chrome.tabs.sendMessage(tabs[0].id, { type: 'funMode' }, response => {
                void chrome.runtime.lastError;
                if (response && response.active) window.close();
            });
        });
    }

    document.addEventListener('pointerdown', event => {
        const button = pickButton(event);
        started = false;
        letGo();
        if (!button || event.button !== 0 || button.classList.contains('active')) return;
        held = { button, text: button.textContent, timers: [setTimeout(() => { button.textContent = TEXT; }, HINT), setTimeout(start, HOLD)] };
    }, true);
    ['pointerup', 'pointercancel', 'blur'].forEach(type => window.addEventListener(type, letGo, true));
    // The click at the end of a long press isn't one.
    document.addEventListener('click', event => {
        if (!started || !pickButton(event)) return;
        started = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    // On a phone a long press opens a menu, which would end it.
    document.addEventListener('contextmenu', event => { if (held && pickButton(event)) event.preventDefault(); }, true);
})();
