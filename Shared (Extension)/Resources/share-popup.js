/*
 * Settings from one device to another, as text to copy and paste, or a code to
 * scan. In the popup's settings, and in the calendar panel (lockins-popup.js).
 *
 * The text is "frog1." and then everything below as JSON, compressed, in
 * base64url:  { settings: { <key in storage.sync>: <value> }, calendar: "<secret address>" }
 *
 * What is pasted is only taken after a look at what it is, key by key. A site
 * in it replaces that site's settings here; other sites stay as they are. So
 * does a site whose settings are locked on this device: pasting is no way
 * around the lock.
 */
globalThis.SettingsShare = (function () {
    const TEXT = {
        copy: 'Copy my settings',
        copied: 'Copied',
        withCalendar: 'Include my Google Calendar. Leave it out if this is for someone else: it lets them read your calendar.',
        copyHelp: 'Paste this on the other device, in the settings under “Other devices”. Or scan the code with your phone’s camera and copy the text.',
        tooLong: 'Paste this on the other device, in the settings under “Other devices”. It is too long for a code to scan.',
        paste: 'Paste settings here',
        bad: 'That isn’t complete. Copy the whole text again; it starts with frog1.',
        nothing: 'There is nothing in it that this device can use.',
        has: list => `This has ${list}.`,
        replaces: 'It replaces what you have here for those. Everything else stays as it is.',
        locked: sites => `Settings are locked for ${sites} on this device, so that stays as it is.`,
        use: 'Use these settings',
        done: 'Done. This device has those settings now.',
        undo: 'Undo',
        undone: 'Undone. Everything is as it was.',
        full: 'There is no room for all of that, so nothing was changed.',
        modes: n => `${n} lock-in ${n === 1 ? 'mode' : 'modes'}`,
        calendar: 'a Google Calendar',
        general: 'general settings',
    };
    const START = 'frog1.';
    const LARGEST = 500000; // characters, unpacked
    const NAMES = { youtube: 'YouTube', facebook: 'Facebook', x: 'X', instagram: 'Instagram', linkedin: 'LinkedIn', whatsapp: 'WhatsApp', google: 'Google', reddit: 'Reddit' };

    // --- What a key may hold ---

    const text = most => v => (typeof v === 'string' && v.length <= most ? v : undefined);
    const yesNo = v => (typeof v === 'boolean' ? v : undefined);
    const number = (least, most) => v => (Number.isFinite(Number(v)) && v !== '' && v !== null && Number(v) >= least && Number(v) <= most ? v : undefined);
    const status = v => (typeof v === 'boolean' || /^[A-Za-z]{1,12}$/.test(v) ? v : undefined);
    const nothing = document.createDocumentFragment();
    const isSelector = s => { try { nothing.querySelector(s); return typeof s === 'string' && s.length < 2000; } catch (e) { return false; } };

    function picks(list) {
        if (!Array.isArray(list)) return undefined;
        const good = list.slice(0, 300).map(p => (typeof p === 'string' ? { selector: p } : p || {})).filter(p => isSelector(p.selector))
            .map(({ selector, name, enabled }) => ({ selector, ...(typeof name === 'string' && { name: name.slice(0, 200) }), ...(typeof enabled === 'boolean' && { enabled }) }));
        return good.length ? good : undefined;
    }
    function timers(rules) {
        const minutes = n => Number.isInteger(n) && n > 0 && n <= 1440;
        const { site, items, picks, names } = rules && typeof rules === 'object' ? rules : {};
        const some = (of, ok) => Object.fromEntries(Object.entries(of && typeof of === 'object' ? of : {}).filter(([k, v]) => ok(k, v)));
        const good = {
            site: minutes(site) ? site : 0,
            ...(rules && rules.redirect === true && { redirect: true }),
            items: some(items, (k, v) => elementsThatCanBeHidden.includes(k) && minutes(v)),
            picks: some(picks, (k, v) => isSelector(k) && minutes(v)),
            names: some(names, (k, v) => elementsThatCanBeHidden.includes(k) && typeof v === 'string' && v.length < 200),
        };
        return good.site || Object.keys(good.items).length || Object.keys(good.picks).length ? good : undefined;
    }

    const GENERAL = {
        themePreference: v => (['system', 'light', 'dark'].includes(v) ? v : undefined),
        frogAnimations: yesNo,
        manualCssSelectorsEnabled: yesNo,
        waitText: text(1000),
        waitTime: number(0, 86400),
        lockinModes: v => LockIns.cleanModes(v),
    };
    // What comes after the site's name in a key
    const OF_SITE = {
        GrayscaleStatus: yesNo,
        AccessDelayStatus: yesNo,
        AccessDelaySeconds: number(0, 86400),
        RedirectStatus: yesNo,
        RedirectUrl: text(2000),
        RedirectAllPages: yesNo,
        CustomHiddenElements: picks,
        Timers: timers,
        ShowTimeLeft: yesNo,
        WaitText: text(1000),
        WaitTime: number(0, 86400),
        RememberSettings: yesNo,
        SettingsLocked: yesNo,
    };

    /** { site, clean } for a key that is a setting (`site` only when it is about one), or null. */
    function about(key) {
        if (Object.hasOwn(GENERAL, key)) return { clean: GENERAL[key] };
        const ending = Object.keys(OF_SITE).find(e => key.endsWith(e) && key.length > e.length);
        if (ending) return { site: key.slice(0, -ending.length), clean: OF_SITE[ending] };
        const item = key.replace(/Status$/, '');
        const platform = item !== key && platformsWeTarget.find(p => item === p || (item.startsWith(p) && elementsThatCanBeHidden.includes(item)));
        return platform ? { site: platform, clean: status } : null;
    }

    function clean(settings) {
        const good = {};
        Object.entries(settings && typeof settings === 'object' ? settings : {}).forEach(([key, value]) => {
            const what = about(key);
            const v = what ? what.clean(value) : undefined;
            if (v !== undefined) good[key] = v;
        });
        return good;
    }

    const isCalendar = address => {
        try {
            const { protocol, hostname, pathname } = new URL(address);
            return protocol === 'https:' && hostname === 'calendar.google.com' && /^\/calendar\/ical\/.+\.ics$/.test(pathname);
        } catch (e) { return false; }
    };

    // --- Text ---

    async function squeeze(bytes, stream, most = Infinity) {
        const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
        const parts = [];
        let size = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
            size += value.length;
            if (size > most) { reader.cancel(); throw new Error('too much'); }
            parts.push(value);
        }
    }
    async function pack(what) {
        const bytes = await squeeze(new TextEncoder().encode(JSON.stringify(what)), new CompressionStream('deflate-raw'));
        let s = '';
        bytes.forEach(b => { s += String.fromCharCode(b); });
        return START + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    /** { settings, calendar }, or null when the text isn't whole. */
    async function unpack(shared) {
        const packed = /frog1\.([\w-]+)/.exec(shared.replace(/\s+/g, ''));
        if (!packed) return null;
        try {
            const bytes = Uint8Array.from(atob(packed[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
            const what = JSON.parse(new TextDecoder().decode(await squeeze(bytes, new DecompressionStream('deflate-raw'), LARGEST)));
            return { settings: clean(what.settings), calendar: isCalendar(what.calendar) ? what.calendar : null };
        } catch (e) { return null; }
    }
    const isShared = shared => /frog1\./.test(shared);

    // --- Taking them over ---

    const send = message => new Promise(done => chrome.runtime.sendMessage(message, ok => { void chrome.runtime.lastError; done(ok); }));
    const readCalendar = async () => ((await chrome.storage.local.get('lockinCalendar')).lockinCalendar || {}).url || null;
    const setCalendar = async address => {
        if (address === await readCalendar()) return;
        await send(address ? { type: 'lockinConnect', url: address } : { type: 'lockinDisconnect' });
    };

    /** What would change here: { set, remove, sites, locked, calendar }. */
    function plan({ settings, calendar }, here) {
        const isLocked = site => here[`${site}SettingsLocked`] === true;
        const siteOf = key => (about(key) || {}).site;
        const sites = [...new Set(Object.keys(settings).map(siteOf).filter(Boolean))];
        const locked = sites.filter(isLocked);
        const open = sites.filter(s => !isLocked(s));
        const anyLock = Object.keys(here).some(k => k.endsWith('SettingsLocked') && here[k] === true);
        const set = Object.fromEntries(Object.entries(settings).filter(([key]) => {
            const site = siteOf(key);
            // The wait before unlocking belongs to the lock.
            return site ? open.includes(site) : !(anyLock && (key === 'waitTime' || key === 'waitText'));
        }));
        const remove = Object.keys(here).filter(key => open.includes(siteOf(key)) && !(key in set));
        return { set, remove, sites: open, locked, calendar };
    }

    /** Resolves to a function that puts everything back, or null when it didn't fit. */
    async function take({ set, remove, calendar }) {
        const before = await chrome.storage.sync.get(null);
        const oldCalendar = await readCalendar();
        const touched = [...new Set([...remove, ...Object.keys(set)])];
        const back = async () => {
            const gone = touched.filter(k => !(k in before));
            if (gone.length) await chrome.storage.sync.remove(gone);
            await chrome.storage.sync.set(Object.fromEntries(touched.filter(k => k in before).map(k => [k, before[k]])));
        };
        try {
            if (remove.length) await chrome.storage.sync.remove(remove);
            await chrome.storage.sync.set(set);
        } catch (e) {
            await back().catch(() => {});
            return null;
        }
        // Not waited for: it fetches the calendar, which can take a while.
        if (calendar) setCalendar(calendar);
        return async () => { await back(); if (calendar) setCalendar(oldCalendar); };
    }

    // --- In the popup ---

    function h(tag, props, ...children) {
        const el = document.createElement(tag);
        Object.entries(props || {}).forEach(([k, v]) => {
            if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
            else if (k in el) el[k] = v;
            else el.setAttribute(k, v);
        });
        el.append(...children.flat().filter(Boolean));
        return el;
    }
    const quiet = words => h('p', { className: 'lockin-quiet' }, words);
    const nameOf = site => NAMES[site] || site.replace(/^www\./, '');
    const andSo = list => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]);
    const few = names => (names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more sites`] : names);

    // The rest of the popup shows what it read when it opened.
    let stale = false;
    document.addEventListener('click', e => { if (stale && e.target.closest('#faq-close-btn, .lockin-panel .cancel-btn')) location.reload(); });

    /** The text to copy, and the code. */
    function copyPart() {
        const box = h('div', { className: 'feature-panel lockin-share' });
        (async () => {
            const settings = clean(await chrome.storage.sync.get(null));
            const calendar = await readCalendar();
            const withCalendar = h('input', { type: 'checkbox', checked: true, onchange: () => draw() });
            const choice = calendar && h('label', { className: 'share-choice' }, withCalendar, h('span', {}, TEXT.withCalendar));
            async function draw() {
                const shared = await pack({ settings, ...(calendar && withCalendar.checked && { calendar }) });
                const code = QrCode.svg(shared);
                if (code) { code.setAttribute('role', 'img'); code.setAttribute('aria-label', 'QR code'); }
                const button = h('button', { type: 'button', className: 'feature-panel-done', onclick: () => navigator.clipboard.writeText(shared).then(() => { button.textContent = TEXT.copied; }) }, TEXT.copy);
                box.replaceChildren(...[choice, button, quiet(code ? TEXT.copyHelp : TEXT.tooLong), code].filter(Boolean));
            }
            draw();
        })();
        return box;
    }

    /** Where to paste it. `given` is text that was pasted elsewhere already. */
    function pastePart(given) {
        const field = h('textarea', { className: 'settings-text-input settings-textarea', rows: 2, value: given || '', placeholder: TEXT.paste, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': TEXT.paste, oninput: () => look() });
        const below = h('div', { className: 'share-found', role: 'status' });
        async function look() {
            const shared = field.value;
            if (!shared.trim()) return below.replaceChildren();
            const got = await unpack(shared);
            const here = await chrome.storage.sync.get(null);
            if (field.value !== shared) return;
            if (!got) return below.replaceChildren(h('p', { className: 'lockin-problem' }, TEXT.bad));
            const next = plan(got, here);
            const locked = next.locked.length > 0 && quiet(TEXT.locked(andSo(few(next.locked.map(nameOf)))));
            const list = [
                ...few(next.sites.map(nameOf)),
                next.set.lockinModes && TEXT.modes(next.set.lockinModes.length),
                Object.keys(next.set).some(k => k !== 'lockinModes' && Object.hasOwn(GENERAL, k)) && TEXT.general,
                next.calendar && TEXT.calendar,
            ].filter(Boolean);
            if (!list.length) return below.replaceChildren(...[quiet(TEXT.nothing), locked].filter(Boolean));
            const use = h('button', { type: 'button', className: 'feature-panel-done', onclick: () => {
                // Must be asked for straight from the click. The settings come over whatever the answer.
                if (next.calendar) (async () => chrome.permissions.request({ origins: ['https://calendar.google.com/*'] }))().catch(() => false);
                use.disabled = true;
                finish(next);
            } }, TEXT.use);
            below.replaceChildren(...[h('p', {}, TEXT.has(andSo(list))), quiet(TEXT.replaces), locked, use].filter(Boolean));
        }
        async function finish(next) {
            const back = await take(next);
            if (!back) return below.replaceChildren(h('p', { className: 'lockin-problem' }, TEXT.full));
            stale = true;
            field.value = '';
            const undo = h('button', { type: 'button', className: 'lockin-link', onclick: async () => { undo.disabled = true; await back(); below.replaceChildren(h('p', {}, TEXT.undone)); } }, TEXT.undo);
            below.replaceChildren(h('p', {}, TEXT.done), undo);
        }
        if (given) look();
        return h('div', { className: 'share-paste' }, field, below);
    }

    document.addEventListener('DOMContentLoaded', () => {
        const place = document.getElementById('share-place');
        if (!place) return;
        const box = h('div', {});
        const open = h('button', { type: 'button', className: 'lockin-link', 'aria-expanded': 'false', onclick: () => {
            const show = !box.firstChild;
            open.setAttribute('aria-expanded', String(show));
            box.replaceChildren(...(show ? [copyPart()] : []));
        } }, TEXT.copy);
        place.append(open, box, pastePart());
    });

    return { copyPart, pastePart, isShared, pack, unpack, plan };
})();
