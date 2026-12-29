/*
 * CopyAll – finds a free spot for the floating button
 * Discord (and other plugins) put their own buttons and badges on pictures and videos: download / favorite at the
 * top right, "GIF" / file name at the top left, ALT and the player at the bottom. The button takes the first corner
 * where nothing of that is.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const BUTTON = 28;
const INSET = 6;
/** Distance to other buttons */
const GAP = 4;

export type Kind = "code" | "image" | "gif" | "video";

type Corner = "tl" | "tr" | "bl" | "br";

/** Videos have their player at the bottom, everything else is usually free at the bottom right */
const CORNERS: Record<Kind, Corner[]> = {
    image: ["br", "bl", "tl", "tr"],
    gif: ["br", "bl", "tl", "tr"],
    video: ["tl", "tr"],
    code: ["tr", "br"]
};

const OBSTACLES = 'button, [role="button"], a, [class*="hoverButton"], [class*="altText"], [class*="gifTag"], [class*="metadata"], [class*="videoControls"]';

/** What's on the element, except things that cover most of it (the clickable picture itself) */
function obstaclesOn(el: Element, r: DOMRect) {
    const out: DOMRect[] = [];
    const message = el.closest('[id^="chat-messages-"]');
    for (const o of message?.querySelectorAll(OBSTACLES) ?? []) {
        if (o.contains(el)) continue;
        const b = o.getBoundingClientRect();
        if (!b.width || !b.height || b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom) continue;
        if (b.width * b.height > r.width * r.height * 0.5) continue;
        out.push(b);
    }
    return out;
}

/** Position of the button in the window */
export function findSpot(el: Element, kind: Kind) {
    const r = el.getBoundingClientRect();
    const obstacles = obstaclesOn(el, r);
    const hit = (x: number, y: number) => obstacles.find(b =>
        x < b.right + GAP && x + BUTTON > b.left - GAP && y < b.bottom + GAP && y + BUTTON > b.top - GAP);

    for (const c of CORNERS[kind]) {
        const x = c[1] === "l" ? r.left + INSET : r.right - BUTTON - INSET;
        const y = c[0] === "t" ? r.top + INSET : r.bottom - BUTTON - INSET;
        // A corner that is scrolled out of view doesn't help
        if (y < 0 || y + BUTTON > window.innerHeight) continue;
        if (!hit(x, y)) return { x, y };
    }

    // Every corner is taken: at the top, left of what's in the right corner, or below it if it's a full bar
    let x = r.right - BUTTON - INSET;
    const y = r.top + INSET;
    for (let b = hit(x, y); b && b.left - GAP - BUTTON >= r.left; b = hit(x, y)) x = b.left - GAP - BUTTON;
    const bar = hit(x, y);
    return bar ? { x: r.right - BUTTON - INSET, y: Math.min(bar.bottom + GAP, r.bottom - BUTTON - INSET) } : { x, y };
}
