/*
 * The lock on the settings: one for every site. This file says what is stored
 * and whether it is locked; lock-popup.js is the padlock in the popup.
 *
 * settingsLock in storage.sync:
 *   on         locked, except until openUntil
 *   how        what unlocking takes: 'wait', 'password' or 'puzzle'
 *   wait       seconds, for 'wait'
 *   salt, hash of the password; it is never stored itself
 *   openUntil  unlocked for a few minutes, and locked again after this
 *   forgotAt   when "I forgot it" was clicked; a day later it opens without
 *
 * It slows you down, no more: taking the extension away takes the lock too.
 */
globalThis.SettingsLock = (function () {
    const KEY = 'settingsLock';
    const OPEN_FOR = 5 * 60000;
    const FORGOT_WAIT = 24 * 3600000;

    /** Milliseconds until it locks again by itself, or 0. */
    function timeLeft(lock, now = Date.now()) {
        const left = lock && lock.on ? (lock.openUntil || 0) - now : 0;
        // More than it ever gets means that the clock was turned back.
        return left > 0 && left <= OPEN_FOR ? left : 0;
    }
    const isOn = lock => !!lock && lock.on === true && !timeLeft(lock);

    const seconds = value => Math.min(600, Math.max(5, Math.round(Number(value)) || 10));

    /** It used to be a lock, and a wait, for each site. One locked site locks everything, with the longest wait. */
    async function fromEachSite() {
        const all = await chrome.storage.sync.get(null);
        if (all[KEY]) return all[KEY];
        const LOCKED = /.SettingsLocked$/;
        const WAIT = /.WaitTime$|^waitTime$/;
        const old = Object.keys(all).filter(k => LOCKED.test(k) || WAIT.test(k));
        if (!old.length) return {};
        const locked = old.filter(k => LOCKED.test(k) && all[k] === true).map(k => k.replace(/SettingsLocked$/, ''));
        const waits = locked.length
            ? locked.map(site => all[`${site}WaitTime`] ?? all.waitTime ?? 10)
            : old.filter(k => WAIT.test(k)).map(k => all[k]);
        const lock = { on: locked.length > 0, how: 'wait', wait: Math.max(...(waits.length ? waits : [10]).map(seconds)) };
        await chrome.storage.sync.set({ [KEY]: lock });
        await chrome.storage.sync.remove(old);
        return lock;
    }

    const read = async () => (await chrome.storage.sync.get(KEY))[KEY] || fromEachSite();
    const save = lock => chrome.storage.sync.set({ [KEY]: lock });

    /** Calls tell(isLocked, lock) now and whenever that changes, also when it locks again by itself. */
    function follow(tell) {
        let timer = null;
        let told = '';
        const say = lock => {
            // Reading it can also save it (fromEachSite), and then it comes twice.
            const news = JSON.stringify([isOn(lock), lock]);
            if (news === told) return;
            told = news;
            clearTimeout(timer);
            const left = timeLeft(lock);
            if (left) timer = setTimeout(() => say(lock), left + 50);
            tell(isOn(lock), lock);
        };
        read().then(say, () => say({}));
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'sync' && changes[KEY]) say(changes[KEY].newValue || {});
        });
    }

    const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
    async function hashOf(password, salt) {
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
        const from = Uint8Array.from(atob(salt), c => c.charCodeAt(0));
        return base64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: from, iterations: 210000 }, key, 256));
    }
    async function secret(password) {
        const salt = base64(crypto.getRandomValues(new Uint8Array(16)));
        return { salt, hash: await hashOf(password, salt) };
    }
    const isPassword = async (lock, password) => await hashOf(password, lock.salt) === lock.hash;

    return { KEY, FORGOT_WAIT, OPEN_FOR, isOn, timeLeft, seconds, read, save, follow, secret, isPassword };
})();
