/*
 * The puzzle that unlocks the settings (lock-popup.js): a photo of a frog in
 * 3 × 3 pieces with one missing, to put back by sliding. Pieces can be dragged,
 * tapped, or moved with the arrow keys.
 *
 * at[place] = piece. The last piece is the gap.
 */
globalThis.FrogPuzzle = (function () {
    const SIDE = 3;
    const GAP = SIDE * SIDE - 1;
    const MOVES = 18;            // how far from solved it starts, always, so that no draw is easier than another
    const KEEP_FOR = 3600000;    // so one that is almost done can't be kept for later
    const STORED = 'lockPuzzle'; // in storage.local: the popup closes easily, and it goes on where it was
    const SA3 = ['CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0'];
    const SA4 = ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0'];
    const FROGS = {
        common: { name: 'Common frog', by: 'Charles J. Sharp', licence: SA3, page: 29084739 },
        masked: { name: 'Masked tree frog', by: 'Charles J. Sharp', licence: SA3, page: 25023315 },
        dart: { name: 'Blue poison dart frog', by: 'H. Zell', licence: SA3, page: 82460602 },
        horned: { name: 'Argentine horned frog', by: 'Max', licence: SA4, page: 3159039 },
        bullfrog: { name: 'Indian bullfrog', by: 'Danielnasika1', licence: SA4, page: 95787269 },
    };

    const pick = list => list[Math.floor(Math.random() * list.length)];
    const row = place => Math.floor(place / SIDE);
    const column = place => place % SIDE;
    const isSolved = at => at.every((piece, place) => piece === place);
    const nextTo = place => [
        column(place) > 0 && place - 1, column(place) < SIDE - 1 && place + 1,
        row(place) > 0 && place - SIDE, row(place) < SIDE - 1 && place + SIDE,
    ].filter(p => p !== false);

    /** One of the arrangements that take exactly MOVES moves to solve. */
    function shuffled() {
        const gap = String(GAP);
        const start = [...Array(GAP + 1).keys()].join('');
        const seen = new Set([start]);
        let edge = [start];
        for (let move = 0; move < MOVES; move++) {
            const next = [];
            for (const state of edge) {
                const from = state.indexOf(gap);
                for (const to of nextTo(from)) {
                    const pieces = [...state];
                    pieces[from] = pieces[to];
                    pieces[to] = gap;
                    const moved = pieces.join('');
                    if (seen.has(moved)) continue;
                    seen.add(moved);
                    next.push(moved);
                }
            }
            edge = next;
        }
        return [...pick(edge)].map(Number);
    }

    const forget = () => chrome.storage.local.remove(STORED);

    async function load() {
        const old = (await chrome.storage.local.get(STORED))[STORED];
        const age = old ? Date.now() - old.since : -1;
        const isWhole = old && FROGS[old.frog] && Array.isArray(old.at) && [...old.at].sort().join() === [...Array(GAP + 1).keys()].join();
        if (isWhole && age >= 0 && age < KEEP_FOR && !isSolved(old.at)) return old;
        const puzzle = { frog: pick(Object.keys(FROGS)), at: shuffled(), since: Date.now() };
        chrome.storage.local.set({ [STORED]: puzzle });
        return puzzle;
    }

    /** Resolves to { board, peek, frog }: the puzzle, and a button that shows the photo while it is held. */
    async function make(whenSolved) {
        const puzzle = await load();
        const { at } = puzzle;
        const picture = `url("images/puzzle/${puzzle.frog}.webp")`;
        const board = document.createElement('div');
        board.className = 'puzzle';
        board.setAttribute('role', 'group');
        board.setAttribute('aria-label', 'Sliding puzzle');
        let done = false;
        let letGo = null; // ends the drag that is going on

        const put = (tile, place, dx = 0, dy = 0) => {
            tile.style.transform = `translate(calc(${column(place) * 100}% + ${dx}px), calc(${row(place) * 100}% + ${dy}px))`;
        };
        const tiles = [...Array(GAP).keys()].map(piece => {
            const tile = document.createElement('button');
            tile.type = 'button';
            tile.className = 'puzzle-piece';
            tile.style.backgroundImage = picture;
            tile.style.backgroundPosition = `${column(piece) * 100 / (SIDE - 1)}% ${row(piece) * 100 / (SIDE - 1)}%`;
            // Keyboards and screen readers click without a pointer.
            tile.addEventListener('click', e => { if (e.detail === 0) push(at.indexOf(piece)); });
            tile.addEventListener('pointerdown', e => drag(e, tile, at.indexOf(piece)));
            return tile;
        });
        const settle = () => at.forEach((piece, place) => {
            if (piece === GAP) return;
            put(tiles[piece], place);
            tiles[piece].setAttribute('aria-label', `Piece ${piece + 1}, in place ${place + 1}`);
        });

        /** What moves when the piece in `place` is pushed at the gap, the nearest to it first; null if nothing. */
        function lineFrom(place) {
            const gap = at.indexOf(GAP);
            const sideways = row(place) === row(gap);
            if (place === gap || (!sideways && column(place) !== column(gap))) return null;
            const way = Math.sign(place - gap);
            const step = way * (sideways ? 1 : SIDE);
            const places = [];
            for (let p = gap + step; p !== place + step; p += step) places.push(p);
            return { gap, places, x: sideways ? -way : 0, y: sideways ? 0 : -way };
        }

        function push(place) {
            if (done) return;
            const line = lineFrom(place);
            if (line) {
                let gap = line.gap;
                line.places.forEach(p => { at[gap] = at[p]; at[p] = GAP; gap = p; });
                done = isSolved(at);
                if (done) forget();
                else chrome.storage.local.set({ [STORED]: puzzle });
            }
            settle();
            if (done) setTimeout(() => { show(true); whenSolved(FROGS[puzzle.frog]); }, 160);
        }

        function drag(e, tile, place) {
            if (done || e.button) return;
            if (letGo) letGo();
            tile.setPointerCapture(e.pointerId);
            const line = lineFrom(place);
            const moving = line ? line.places.map(p => [tiles[at[p]], p]) : [];
            const size = tile.getBoundingClientRect().width;
            const from = [e.clientX, e.clientY];
            let most = 0;
            let along = 0;
            moving.forEach(([t]) => t.classList.add('is-dragged'));
            const move = m => {
                if (!m.buttons) return end(true);
                const [dx, dy] = [m.clientX - from[0], m.clientY - from[1]];
                most = Math.max(most, Math.hypot(dx, dy));
                if (!line) return;
                along = Math.max(0, Math.min(size, dx * line.x + dy * line.y));
                moving.forEach(([t, p]) => put(t, p, along * line.x, along * line.y));
            };
            const stop = new AbortController();
            const end = take => {
                stop.abort();
                letGo = null;
                moving.forEach(([t]) => t.classList.remove('is-dragged'));
                if (take && (most < 7 || along > size / 4)) push(place);
                else settle();
            };
            letGo = () => end(false);
            const on = (type, what) => tile.addEventListener(type, what, { signal: stop.signal });
            on('pointermove', move);
            on('pointerup', () => end(true));
            on('pointercancel', () => end(false));
            on('lostpointercapture', () => end(false));
        }

        board.append(...tiles);
        settle();
        board.addEventListener('keydown', e => {
            const gap = at.indexOf(GAP);
            const from = { ArrowLeft: column(gap) < SIDE - 1 && gap + 1, ArrowRight: column(gap) > 0 && gap - 1, ArrowUp: row(gap) < SIDE - 1 && gap + SIDE, ArrowDown: row(gap) > 0 && gap - SIDE }[e.key];
            if (from === undefined) return;
            e.preventDefault();
            if (from !== false) push(from);
        });

        const whole = document.createElement('div');
        whole.className = 'puzzle-whole';
        whole.style.backgroundImage = picture;
        const show = on => { if (on) board.append(whole); else if (!done) whole.remove(); };
        const peek = document.createElement('button');
        peek.type = 'button';
        peek.className = 'lockin-link puzzle-peek';
        peek.textContent = 'Hold to see the photo';
        peek.addEventListener('pointerdown', () => show(true));
        ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup'].forEach(type => peek.addEventListener(type, () => show(false)));
        peek.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); show(true); } });
        peek.addEventListener('contextmenu', e => e.preventDefault());

        return { board, peek };
    }

    const linkTo = page => `https://commons.wikimedia.org/wiki/Special:Redirect/page/${page}`;
    return { make, forget, linkTo };
})();
