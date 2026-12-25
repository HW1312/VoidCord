/*
 * HomeOrganizer – divider fix for PinDMs
 * PinDMs renders category headings as <h2 class="… vc-pindms-section-container">. CSS alone can't filter by
 * text content, so a MutationObserver tags headings whose name consists only of dashes/underscores
 * (or similar characters) with its own class. The actual styling lives in ui.css.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPluginEnabled } from "@api/PluginManager";

const HEADER_CLASS = "vc-pindms-section-container";
const DIVIDER_CLASS = "vc-homeorganizer-divider";
/** Only dashes, underscores, equals signs, dots, etc. - at least three characters */
const DIVIDER_RE = /^[\s\-_–—=·.•~]{3,}$/;

let observer: MutationObserver | null = null;
let frame = 0;
/** Live collection: the browser keeps it up to date, reading it doesn't search the document again */
const headers = document.getElementsByClassName(HEADER_CLASS);

function scan() {
    frame = 0;
    for (const el of headers) {
        const text = el.textContent ?? "";
        el.classList.toggle(DIVIDER_CLASS, DIVIDER_RE.test(text));
    }
}

function schedule() {
    if (!frame && headers.length) frame = requestAnimationFrame(scan);
}

export function startDividerFix() {
    // The headings only exist with PinDMs – without it there is nothing to watch
    if (observer || !isPluginEnabled("PinDMs")) return;
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    schedule();
}

export function stopDividerFix() {
    observer?.disconnect();
    observer = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    for (const el of document.querySelectorAll(`.${DIVIDER_CLASS}`)) el.classList.remove(DIVIDER_CLASS);
}
