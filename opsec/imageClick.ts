/*
 * OpSec – clicks on pictures
 * Discord puts a link to the original file over every picture. A normal click doesn't follow it, it shows the picture
 * in Discord – so there is no site to warn about. Middle click and Ctrl / Shift click do open the link.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const isImageClick = (e: MouseEvent, anchor: HTMLAnchorElement) =>
    e.type === "click" && e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey && anchor.dataset.role === "img";

/** Lets Discord open the picture. If nothing took the click, `open` gets it instead of the browser */
export function afterDiscord(e: MouseEvent, open: () => void) {
    window.addEventListener("click", function check(ev) {
        window.removeEventListener("click", check);
        if (ev !== e || ev.defaultPrevented) return;
        ev.preventDefault();
        open();
    });
}
