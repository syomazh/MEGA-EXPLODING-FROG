/*
 * The lock in the popup. The padlock locks the settings of every site; from then
 * on the popup is nothing but a way to unlock them, whatever page it is opened
 * on: a wait, a password or a puzzle (lock-puzzle.js). What is stored is in
 * settings-lock.js.
 */
document.addEventListener('DOMContentLoaded', function () {
    const TEXT = {
        title: 'Lock all settings?',
        about: 'This covers every site. The popup then only shows how to unlock them.',
        how: 'To unlock',
        ways: { wait: 'Wait', password: 'Password', puzzle: 'Puzzle' },
        wait: 'Wait',
        seconds: 'seconds',
        password: 'Password',
        again: 'Again',
        ifForgotten: 'If you forget it, unlocking takes 24 hours.',
        missing: 'Type a password first.',
        different: 'The two are not the same.',
        puzzle: 'Put a photo of a frog back together. It takes a few minutes.',
        accept: 'Lock',
        cancel: 'Not now',
        open: 'Unlock',
        wrong: 'That is not it.',
        forgot: 'I forgot it',
        forgotTitle: 'Forgot the password',
        opens: when => `Your settings unlock at ${when}, without the password. Open this again then.`,
        remember: 'I remember it now',
        words: 'What did you come here for?',
        fix: 'Fix the frog',
        locksAgain: left => `Locks again in ${left}. `,
        stay: 'Keep unlocked',
    };
    let lock = {};
    let closeDialog = null;
    let leave = null;   // takes the unlock screen away
    let timer = null;   // of the line that counts down to locking again

    /** h('p', { className: 'x' }, 'text', child) */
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
    const main = (text, onclick) => h('button', { type: 'button', className: 'lock-start-primary-btn', onclick }, text);
    const link = (text, onclick) => h('button', { type: 'button', className: 'lockin-link', onclick }, text);
    const passwordField = name => h('input', { type: 'password', className: 'shadcn-input', placeholder: name, 'aria-label': name, autocomplete: 'off' });
    const onEnter = (el, what) => el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); what(); } });

    // --- Locking ---

    function askToLock() {
        let how = TEXT.ways[lock.how] ? lock.how : 'wait';
        const wait = h('input', { type: 'number', className: 'shadcn-input compact-seconds-input', inputMode: 'numeric', min: 5, max: 600, value: SettingsLock.seconds(lock.wait), 'aria-label': 'Seconds to wait' });
        const first = passwordField(TEXT.password);
        const again = passwordField(TEXT.again);
        const note = h('p', { className: 'lockin-quiet', role: 'status' }, TEXT.ifForgotten);
        const complain = (text, field) => { note.className = 'lockin-problem'; note.textContent = text; field.focus(); };
        const details = {
            wait: [h('label', { className: 'lock-wait' }, TEXT.wait, wait, TEXT.seconds)],
            password: [first, again, note],
            puzzle: [h('p', {}, TEXT.puzzle)],
        };
        const box = h('div', { className: 'lock-details' });
        const choices = Object.entries(TEXT.ways).map(([way, name]) => h('button', { type: 'button', onclick: () => choose(way) }, name));
        function choose(way) {
            how = way;
            choices.forEach((c, i) => c.setAttribute('aria-pressed', String(Object.keys(TEXT.ways)[i] === way)));
            box.replaceChildren(...details[way]);
        }
        choose(how);

        let busy = false;
        async function accept() {
            if (busy) return;
            if (how === 'password' && !first.value) return complain(TEXT.missing, first);
            if (how === 'password' && first.value !== again.value) return complain(TEXT.different, again);
            busy = true;
            const next = { on: true, how, wait: SettingsLock.seconds(wait.value), ...(how === 'password' && await SettingsLock.secret(first.value)) };
            await FrogPuzzle.forget();
            await SettingsLock.save(next);
        }
        [wait, first, again].forEach(el => onEnter(el, accept));

        const yes = main(TEXT.accept, accept);
        const overlay = h('div', { className: 'edit-dialog-overlay lock-start-overlay', onclick: e => { if (e.target === overlay) closeDialog(); } },
            h('div', { className: 'lock-start-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lock-start-title' },
                h('h3', { id: 'lock-start-title' }, TEXT.title),
                h('p', { className: 'lock-start-message' }, TEXT.about),
                h('p', { className: 'lock-how' }, TEXT.how),
                h('div', { className: 'lock-ways', role: 'group', 'aria-label': TEXT.how }, choices),
                box, yes, h('button', { type: 'button', className: 'lock-start-secondary-btn', onclick: () => closeDialog() }, TEXT.cancel)));
        const behind = document.querySelectorAll('#popup-content, footer');
        behind.forEach(el => { el.inert = true; });
        document.body.classList.add('modal-open', 'lock-dialog-open');
        document.body.append(overlay);
        closeDialog = () => {
            closeDialog = null;
            overlay.remove();
            behind.forEach(el => { el.inert = false; });
            document.body.classList.remove('modal-open', 'lock-dialog-open');
        };
        yes.focus();
    }

    // --- Unlocking ---

    // "Banana until 11:00 PM", as in the rest of the popup (lockins-popup.js)
    const lockinLine = h('p', { className: 'unlock-lockin', hidden: true });
    let plan = [];
    function drawLockin() {
        lockinLine.textContent = LockIns.line(plan, Date.now());
        lockinLine.hidden = !lockinLine.textContent;
    }
    const readPlan = stored => { plan = (stored && stored.list) || []; drawLockin(); };
    chrome.storage.local.get('lockinPlan').then(({ lockinPlan }) => readPlan(lockinPlan));
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.lockinPlan) readPlan(changes.lockinPlan.newValue); });
    setInterval(drawLockin, 20000);

    /** Everything else in the popup makes way for this. `onleave` stops what is going on in it. */
    function screen(title, content, onleave) {
        if (leave) leave();
        const heading = h('h3', { className: 'unlock-title' }, title);
        const el = h('div', { className: 'unlock-screen' }, heading, lockinLine, content);
        document.body.classList.add('is-unlocking');
        document.body.append(el);
        leave = () => {
            leave = null;
            el.remove();
            document.body.classList.remove('is-unlocking');
            if (onleave) onleave();
        };
        return { el, heading };
    }

    /** Open for a few minutes; then it is locked again, without asking. */
    async function unlock() {
        await FrogPuzzle.forget();
        const { forgotAt, ...rest } = lock;
        await SettingsLock.save({ ...rest, openUntil: Date.now() + SettingsLock.OPEN_FOR });
    }
    /** Off for good. How it was locked is kept for next time, but not the password. */
    const turnOff = () => SettingsLock.save({ on: false, how: lock.how, wait: lock.wait });

    /** `opened`: the popup was opened just now, rather than locked while it was open. */
    function askToUnlock(opened) {
        if (lock.how === 'puzzle') puzzleScreen();
        else if (lock.how !== 'password') waitScreen(opened);
        else if (!lock.forgotAt) passwordScreen();
        else if (Date.now() >= lock.forgotAt + SettingsLock.FORGOT_WAIT) turnOff();
        else forgotScreen();
    }

    /** The words to wait with are a setting of the site, shared with the delay before it opens. */
    async function readWords() {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const host = URL.canParse(tab && tab.url) ? new URL(tab.url).hostname : '';
        const site = Object.keys(platformHostnames).find(p => platformHostnames[p].includes(host)) || host;
        const stored = await chrome.storage.sync.get([`${site}WaitText`, 'waitText']);
        return String(stored[`${site}WaitText`] ?? stored.waitText ?? '').trim();
    }

    /** Starts by itself when the popup is opened. Otherwise it would unlock right after locking. */
    function waitScreen(opened) {
        let left = SettingsLock.seconds(lock.wait);
        let ticking = null;
        const count = h('span', { id: 'delay-time' }, String(left));
        const picture = h('div', { id: 'delay-picture' });
        picture.append(laserFrog(200));
        const start = () => {
            button.remove();
            ticking = setInterval(() => {
                left -= 1;
                if (left >= 0) count.textContent = left;
                else { clearInterval(ticking); unlock(); }
            }, 1000);
        };
        const button = main(TEXT.open, start);
        const { heading } = screen(TEXT.words, [picture, h('p', { className: 'delay-time-wrapper', role: 'timer' }, count), button], () => clearInterval(ticking));
        readWords().then(words => { if (words) heading.textContent = words; });
        if (opened) start();
    }

    function passwordScreen() {
        const field = passwordField(TEXT.password);
        const problem = h('p', { className: 'lockin-problem', role: 'status' });
        const enter = async () => {
            if (await SettingsLock.isPassword(lock, field.value)) return unlock();
            problem.textContent = TEXT.wrong;
            field.select();
        };
        onEnter(field, enter);
        screen(TEXT.password, [field, problem, main(TEXT.open, enter), h('p', {}, link(TEXT.forgot, () => SettingsLock.save({ ...lock, forgotAt: Date.now() })))]);
        field.focus();
    }

    function forgotScreen() {
        const when = LockIns.until(lock.forgotAt + SettingsLock.FORGOT_WAIT, Date.now());
        const remember = () => { const { forgotAt, ...rest } = lock; SettingsLock.save(rest); };
        screen(TEXT.forgotTitle, [h('p', {}, TEXT.opens(when)), h('p', {}, link(TEXT.remember, remember))]);
    }

    function puzzleScreen() {
        // Shown at once, and filled when the puzzle has been read: nothing else may show meanwhile.
        const { el, heading } = screen(TEXT.fix, []);
        const under = h('div', { className: 'puzzle-under' });
        FrogPuzzle.make(frog => {
            const out = (text, href) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
            heading.textContent = frog.name;
            under.replaceChildren(h('p', { className: 'lockin-quiet' }, 'Photo: ', out(frog.by, FrogPuzzle.linkTo(frog.page)), ', ', out(...frog.licence)));
            const yes = main(TEXT.open, unlock);
            el.append(yes);
            yes.focus();
        }).then(({ board, peek }) => {
            under.append(peek);
            el.append(board, under);
        });
    }

    // --- The line that says when it locks again ---

    function drawLine() {
        clearInterval(timer);
        const old = document.querySelector('.lock-again');
        if (old) old.remove();
        const header = document.querySelector('.popup-sticky-header');
        if (!header || !SettingsLock.timeLeft(lock)) return;
        const words = h('span', {});
        const tick = () => {
            const left = Math.ceil(SettingsLock.timeLeft(lock) / 1000);
            words.textContent = TEXT.locksAgain(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
        };
        tick();
        timer = setInterval(tick, 1000);
        header.append(h('p', { className: 'lock-again' }, words, link(TEXT.stay, turnOff)));
    }

    document.getElementById('settings-lock-btn').addEventListener('click', askToLock);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && closeDialog) { e.preventDefault(); closeDialog(); } });
    let opened = true;
    SettingsLock.follow((isLocked, now) => {
        lock = now;
        if (isLocked) {
            if (closeDialog) closeDialog();
            askToUnlock(opened);
        } else if (leave) leave();
        drawLine();
        opened = false;
        document.body.classList.remove('lock-unknown');
    });
});
