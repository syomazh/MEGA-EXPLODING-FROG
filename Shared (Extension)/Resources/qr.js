/*
 * A QR code for some text, as an SVG element: QrCode.svg(text). Bytes, the
 * lowest error correction, whichever size fits. Follows ISO/IEC 18004.
 */
globalThis.QrCode = (function () {
    // Per version 1 to 40, for error correction level L
    const EC_PER_BLOCK = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
    const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];

    /** Codewords that fit beside the fixed patterns. */
    function capacity(version) {
        let bits = (16 * version + 128) * version + 64;
        if (version >= 2) {
            const n = Math.floor(version / 7) + 2;
            bits -= (25 * n - 10) * n - 55;
            if (version >= 7) bits -= 36;
        }
        return Math.floor(bits / 8);
    }

    function multiply(x, y) {
        let z = 0;
        for (let i = 7; i >= 0; i--) {
            z = (z << 1) ^ ((z >>> 7) * 0x11d);
            z ^= ((y >>> i) & 1) * x;
        }
        return z;
    }
    function divisor(degree) {
        const result = new Array(degree).fill(0);
        result[degree - 1] = 1;
        let root = 1;
        for (let i = 0; i < degree; i++) {
            for (let j = 0; j < degree; j++) {
                result[j] = multiply(result[j], root);
                if (j + 1 < degree) result[j] ^= result[j + 1];
            }
            root = multiply(root, 2);
        }
        return result;
    }
    function remainder(data, by) {
        const result = new Array(by.length).fill(0);
        data.forEach(byte => {
            const factor = byte ^ result.shift();
            result.push(0);
            by.forEach((c, i) => { result[i] ^= multiply(c, factor); });
        });
        return result;
    }

    function codewords(bytes) {
        let version = 1;
        const room = v => capacity(v) - EC_PER_BLOCK[v - 1] * BLOCKS[v - 1];
        const lengthBits = v => (v < 10 ? 8 : 16);
        while (version <= 40 && 4 + lengthBits(version) + bytes.length * 8 > room(version) * 8) version++;
        if (version > 40) return null;

        const bits = [];
        const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
        put(4, 4);
        put(bytes.length, lengthBits(version));
        bytes.forEach(b => put(b, 8));
        put(0, Math.min(4, room(version) * 8 - bits.length));
        put(0, (8 - (bits.length % 8)) % 8);
        const data = [];
        for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
        for (let pad = 0xec; data.length < room(version); pad ^= 0xec ^ 0x11) data.push(pad);

        // Split into blocks, the first ones a byte shorter, then deal them out in turn.
        const total = capacity(version);
        const count = BLOCKS[version - 1];
        const ec = EC_PER_BLOCK[version - 1];
        const short = count - (total % count);
        const length = Math.floor(total / count) - ec;
        const by = divisor(ec);
        const parts = [];
        for (let i = 0, at = 0; i < count; i++) {
            const part = data.slice(at, at += length + (i < short ? 0 : 1));
            parts.push({ part, check: remainder(part, by) });
        }
        const out = [];
        for (let i = 0; i <= length; i++) parts.forEach(p => { if (i < p.part.length) out.push(p.part[i]); });
        for (let i = 0; i < ec; i++) parts.forEach(p => out.push(p.check[i]));
        return { version, out };
    }

    /** Rows of true (dark) and false, or null when the text is too long. */
    function modules(text) {
        const made = codewords([...new TextEncoder().encode(text)]);
        if (!made) return null;
        const { version, out } = made;
        const size = version * 4 + 17;
        const grid = Array.from({ length: size }, () => new Array(size).fill(false));
        const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
        const set = (x, y, dark) => { grid[y][x] = !!dark; fixed[y][x] = true; };

        for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
        [[3, 3], [size - 4, 3], [3, size - 4]].forEach(([cx, cy]) => {
            for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
                const x = cx + dx, y = cy + dy, far = Math.max(Math.abs(dx), Math.abs(dy));
                if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, far !== 2 && far !== 4);
            }
        });
        if (version > 1) {
            const n = Math.floor(version / 7) + 2;
            const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
            const places = [6];
            for (let at = size - 7; places.length < n; at -= step) places.splice(1, 0, at);
            places.forEach((cx, i) => places.forEach((cy, j) => {
                if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
                for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }));
        }
        function drawFormat(mask) {
            const data = (1 << 3) | mask; // level L
            let rem = data;
            for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
            const bits = ((data << 10) | rem) ^ 0x5412;
            const bit = i => (bits >>> i) & 1;
            for (let i = 0; i <= 5; i++) set(8, i, bit(i));
            set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
            for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
            for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
            for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
            set(8, size - 8, true);
        }
        drawFormat(0);
        if (version >= 7) {
            let rem = version;
            for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
            const bits = (version << 12) | rem;
            for (let i = 0; i < 18; i++) {
                const a = size - 11 + (i % 3), b = Math.floor(i / 3);
                set(a, b, (bits >>> i) & 1);
                set(b, a, (bits >>> i) & 1);
            }
        }

        // The data, in two-wide columns that snake up and down from the right
        let n = 0;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let step = 0; step < size; step++) {
                const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    if (fixed[y][x]) continue;
                    grid[y][x] = n < out.length * 8 && ((out[n >>> 3] >>> (7 - (n & 7))) & 1) === 1;
                    n++;
                }
            }
        }

        const MASKS = [
            (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
            (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
            (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
        ];
        const applyMask = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[m](x, y) === 0) grid[y][x] = !grid[y][x]; };

        /** How hard to scan: long runs, solid squares, finder look-alikes and too much of one shade. */
        function penalty() {
            let score = 0, dark = 0;
            const columns = grid[0].map((v, x) => grid.map(row => row[x]));
            [grid, columns].forEach(lines => lines.forEach(line => {
                const text = line.map(v => (v ? '1' : '0')).join('');
                (text.match(/0{5,}|1{5,}/g) || []).forEach(run => { score += run.length - 2; });
                for (let i = 0; i + 11 <= size; i++) {
                    const s = text.slice(i, i + 11);
                    if (s === '10111010000' || s === '00001011101') score += 40;
                }
            }));
            for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
                if (grid[y][x]) dark++;
                if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
            }
            return score + Math.floor(Math.abs(dark / (size * size) - 0.5) * 20) * 10;
        }
        let best = 0, least = Infinity;
        for (let m = 0; m < 8; m++) {
            applyMask(m); drawFormat(m);
            const score = penalty();
            if (score < least) { least = score; best = m; }
            applyMask(m);
        }
        applyMask(best); drawFormat(best);
        return grid;
    }

    function svg(text) {
        const grid = modules(text);
        if (!grid) return null;
        const size = grid.length + 8; // four light modules around it
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        el.setAttribute('viewBox', `0 0 ${size} ${size}`);
        el.setAttribute('shape-rendering', 'crispEdges');
        const add = (d, fill) => { const p = document.createElementNS(el.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill); el.append(p); };
        add(`M0 0h${size}v${size}H0z`, '#fff');
        add(grid.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join(''), '#000');
        return el;
    }

    return { modules, svg };
})();
