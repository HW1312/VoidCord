/*
 * Shared helpers for the VoidCord plugins on Sunbird.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** VoidCord's white accent and a red for "faking it", as 32-bit ARGB for Sunbird's `tint` */
export const TINT_ON = 0xffffffff;
export const TINT_DANGER = 0xfff23f43;

/**
 * A filled 24×24 glyph for Phoenix buttons. `struck` cuts a slash through it, the way Discord
 * draws its own "off" icons.
 */
export function glyph(path: string, struck = false): string {
    const mask = struck
        ? '<defs><mask id="cut"><rect width="24" height="24" fill="#fff"/><path d="M3 3 21 21" stroke="#000" stroke-width="5" stroke-linecap="round"/></mask></defs>'
        : "";
    const line = struck ? '<path d="M3 3 21 21" stroke="#000" stroke-width="2" stroke-linecap="round"/>' : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${mask}<g${struck ? ' mask="url(#cut)"' : ""}><path fill="#000" fill-rule="evenodd" d="${path}"/></g>${line}</svg>`;
}

export const ICON_PATHS = {
    mic: "M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z",
    headphones: "M12 3a9 9 0 0 0-9 9v7a2 2 0 0 0 2 2h3v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h3a2 2 0 0 0 2-2v-7a9 9 0 0 0-9-9Z",
    moon: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"
} as const;

/** A few random lowercase words, used to overwrite a message before it is deleted */
export function gibberish(): string {
    const letters = "abcdefghijklmnopqrstuvwxyz";
    const words: string[] = [];
    const count = 3 + Math.floor(Math.random() * 5);
    for (let i = 0; i < count; i++) {
        let word = "";
        const length = 2 + Math.floor(Math.random() * 7);
        for (let j = 0; j < length; j++) word += letters[Math.floor(Math.random() * letters.length)];
        words.push(word);
    }
    return words.join(" ");
}

/** An error as readable text (Sunbird's log shows Error objects as `{}`) */
export function errorText(e: unknown): string {
    if (e instanceof Error) return e.message || String(e);
    if (typeof e === "string") return e;
    try { return JSON.stringify(e); } catch { return String(e); }
}

/** Runs `fn` after `ms` (QuickJS has no setTimeout). The returned function cancels it. */
export function later(ms: number, fn: () => void): () => void {
    let cancelled = false;
    phoenix.sleep(ms).then(() => { if (!cancelled) fn(); });
    return () => { cancelled = true; };
}
