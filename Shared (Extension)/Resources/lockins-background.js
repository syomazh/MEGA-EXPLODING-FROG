/*
 * Lock-ins, in the background: checks the calendar every few minutes and keeps
 * the plan that pages follow by their own clock. See lockins.js.
 *
 * The calendar's private link stays in storage.local and is only ever sent to
 * Google, to fetch that calendar.
 */
(function () {
    const CALENDAR = 'lockinCalendar';
    const PLAN = 'lockinPlan';
    const MODES = 'lockinModes';
    const ORIGIN = 'https://calendar.google.com/*';
    const PACE = 'lockinPace';
    const MINUTE = 60000;

    const readPace = async () => LockIns.PACES[LockIns.readPace((await chrome.storage.local.get(PACE))[PACE])];

    // One change to the plan at a time.
    let queue = Promise.resolve();
    const inTurn = job => (queue = queue.then(job, job));

    const readCalendar = async () => (await chrome.storage.local.get(CALENDAR))[CALENDAR] || {};
    const readPlan = async () => (await chrome.storage.local.get(PLAN))[PLAN] || { list: [], checkedAt: 0 };

    const readModes = async () => LockIns.readModes((await chrome.storage.sync.get(MODES))[MODES]);

    async function savePlan(list, checkedAt) {
        const plan = await readPlan();
        const now = Date.now();
        const next = { list: list.filter(e => e.end > now), checkedAt };
        if (JSON.stringify(next) !== JSON.stringify(plan)) await chrome.storage.local.set({ [PLAN]: next });
        if (plan.list.some(e => !next.list.some(n => n.id === e.id))) await forgetUse(next.list);
        // Look at the calendar as one begins, in case it was called off since the last look.
        const first = LockIns.ahead(next.list, now)[0];
        if (first) chrome.alarms.create('lockinStart', { when: first.start + 1000 });
        else chrome.alarms.clear('lockinStart');
    }

    /** Drops the minutes counted for lock-ins that are over or gone. */
    async function forgetUse(list) {
        const old = Object.keys(await chrome.storage.local.get(null)).filter(k => k.startsWith('lockinUse:') && !list.some(e => k.startsWith(LockIns.useKey(e, ''))));
        if (old.length) await chrome.storage.local.remove(old);
    }

    const replan = () => inTurn(async () => {
        const { events = [], checkedAt = 0 } = await readCalendar();
        const modes = await readModes();
        await savePlan(LockIns.makePlan(events, modes, (await readPlan()).list, Date.now()), checkedAt);
    });

    /** Resolves to { text }, or { error } when there is no calendar to be had. */
    async function fetchCalendar(url) {
        if (!(await chrome.permissions.contains({ origins: [ORIGIN] }))) return { error: 'permission' };
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 30000);
        try {
            const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal });
            // A mistyped secret gets a 400, a calendar that isn't there a 404. A 429 only means slow down.
            if (response.status >= 400 && response.status < 500 && response.status !== 429) return { error: 'gone' };
            if (!response.ok) return { error: 'offline' };
            const text = await response.text();
            if (!text.startsWith('BEGIN:VCALENDAR')) return { error: 'gone' };
            // Cut off half way, events would seem deleted.
            return text.trimEnd().endsWith('END:VCALENDAR') ? { text } : { error: 'offline' };
        } catch (e) {
            return { error: 'offline' };
        } finally {
            clearTimeout(timer);
        }
    }

    let checking = null;
    /** Reads the calendar unless that was done less than `gap` minutes ago. */
    async function check(gap = 0) {
        // Join a check that is under way, but not one that only decided it was too soon.
        while (checking) if (await checking) return;
        const run = checkNow(gap);
        checking = run;
        try { await run; } finally { if (checking === run) checking = null; }
    }

    /** Resolves to whether it asked Google. */
    async function checkNow(gap) {
        const { url, checkedAt = 0, triedAt = 0, big } = await readCalendar();
        if (!url) return false;
        const since = Date.now() - Math.max(checkedAt, triedAt);
        // A very full calendar is a lot to fetch over and over on a phone.
        if (since >= 0 && since < gap * (big ? 3 : 1) * MINUTE) return false;
        const got = await fetchCalendar(url);
        const now = Date.now();
        await inTurn(async () => {
            const calendar = await readCalendar();
            if (calendar.url !== url) return;
            const modes = await readModes();
            const next = got.error
                ? { ...calendar, error: got.error, triedAt: now }
                : { url, events: LockIns.readCalendar(got.text, now, modes), checkedAt: now, big: got.text.length > 1e6, size: got.text.length };
            await chrome.storage.local.set({ [CALENDAR]: next });
        });
        await replan();
        return true;
    }

    async function connect(url) {
        await inTurn(() => chrome.storage.local.set({ [CALENDAR]: { url } }));
        // A check of the previous link may still be running.
        await checking;
        await check();
    }

    async function disconnect() {
        await inTurn(() => chrome.storage.local.remove(CALENDAR));
        await replan();
    }

    const startNow = (modeId, minutes) => inTurn(async () => {
        const modes = await readModes();
        const start = Date.now();
        const plan = await readPlan();
        const entry = { id: `now@${start}`, start, ...LockIns.rulesOf(modes.find(m => m.id === modeId) || modes[0]), end: start + minutes * MINUTE };
        await savePlan([...plan.list, entry].sort((a, b) => a.start - b.start), plan.checkedAt);
    });

    const jobs = {
        // A page is on screen (lockins-page.js), or the popup was opened. `gap` is in seconds.
        lockinVisit: m => check(m.gap / 60),
        lockinCheck: () => check(),
        lockinConnect: m => connect(m.url),
        lockinDisconnect: () => disconnect(),
        lockinStart: m => startNow(m.mode, m.minutes),
    };
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        const job = message && jobs[message.type];
        if (!job) return;
        job(message).then(() => sendResponse(true), () => sendResponse(false));
        return true;
    });

    chrome.alarms.onAlarm.addListener(alarm => {
        if (alarm.name === 'lockinCheck') checkIfDue();
        if (alarm.name === 'lockinStart') check().then(replan);
    });
    // Only events that start a mode are kept, so with other names to look for, look again.
    const wanted = stored => JSON.stringify(LockIns.readModes(stored).map(LockIns.eventsOf));
    let lookAgain = null;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync' || !changes[MODES]) return;
        replan();
        if (wanted(changes[MODES].oldValue) === wanted(changes[MODES].newValue)) return;
        clearTimeout(lookAgain);
        lookAgain = setTimeout(() => check(), 1000);
    });
    chrome.permissions.onAdded.addListener(() => check());

    const checkIfDue = async () => check((await readPace()).background / 60 - 1);

    // Alarms don't outlive the browser, so make sure of it each time this wakes.
    async function keepTime() {
        const periodInMinutes = (await readPace()).background / 60;
        const alarm = await chrome.alarms.get('lockinCheck');
        if (!alarm || alarm.periodInMinutes !== periodInMinutes) chrome.alarms.create('lockinCheck', { periodInMinutes });
    }
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[PACE]) keepTime(); });
    keepTime();
    checkIfDue();
})();
