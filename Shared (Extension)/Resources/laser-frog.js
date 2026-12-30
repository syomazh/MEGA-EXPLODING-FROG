/*
 * The frog with laser eyes, for the screens that cover a page: content.js (the
 * delay), screen.js (blocked) and popup.js (the wait to unlock).
 *
 * The frog and the glow of its eyes are pictures. The beams are drawn here, so
 * that they can leave the frame and run off the edge of the window. What an <svg> shows outside itself
 * adds nothing to scroll to. icon-creation/make-frog-icons.py makes the pictures
 * and says where its eyes are.
 */
globalThis.laserFrog = function (width) {
    const SIZE = [800, 612];
    const BEAMS = [{ from: [140, 120], thick: 72 }, { from: [323, 109], thick: 91 }];
    const TURN = 149.3; // degrees, clockwise from pointing right: down to the left
    const LONG = 12000; // past the edge of any window, at any size
    // From the middle of a beam to its edge
    const LIGHT = [[0, '#ffede6', 1], [0.1, '#ffb0aa', 0.99], [0.2, '#ff4d4a', 0.95], [0.3, '#ff1a1c', 0.64], [0.5, '#ff080f', 0.34], [0.75, '#ff050d', 0.15], [1, '#ff050d', 0]];

    const make = (tag, attributes, ...children) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attributes).forEach(([k, v]) => el.setAttribute(k, v));
        el.append(...children);
        return el;
    };
    const stops = [...LIGHT.map(([at, ...rest]) => [0.5 - at / 2, ...rest]).reverse(), ...LIGHT.slice(1).map(([at, ...rest]) => [0.5 + at / 2, ...rest])];
    const id = `laser-${Math.random().toString(36).slice(2)}`;
    const picture = name => make('image', { width: SIZE[0], height: SIZE[1], href: chrome.runtime.getURL(`images/frog/${name}.webp`) });
    const [far, near] = BEAMS.map(({ from, thick }) => make('rect', {
        x: 0, y: -thick / 2, width: LONG, height: thick, fill: `url(#${id})`, transform: `translate(${from}) rotate(${TURN})`,
    }));
    const svg = make('svg', { viewBox: `0 0 ${SIZE.join(' ')}`, 'aria-hidden': 'true' },
        make('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, ...stops.map(([offset, colour, opacity]) => make('stop', { offset, 'stop-color': colour, 'stop-opacity': opacity }))),
        // The far beam passes behind the head, and the glow covers where both begin.
        far, picture('frog-laser'), near, picture('frog-laser-eyes'));
    svg.style.cssText = 'display: block; width: 100%; height: auto; overflow: visible;';
    // Shut away from the page, whose styles may say something about every svg.
    const host = document.createElement('div');
    const style = { display: 'block', width: `min(92%, ${width}px)`, margin: '0 auto', padding: '0', border: '0', overflow: 'visible', transform: 'none', 'pointer-events': 'none' };
    Object.entries(style).forEach(([k, v]) => host.style.setProperty(k, v, 'important'));
    host.attachShadow({ mode: 'closed' }).append(svg);
    return host;
};
