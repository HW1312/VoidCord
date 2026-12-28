/*
 * CopyAll – which file belongs to a picture, GIF or video
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Discord's proxy for other sites: images-ext-1.discordapp.net/external/<signature>/https/<host>/<path> */
function unproxied(u: URL) {
    const m = u.hostname.endsWith(".discordapp.net") && /^\/external\/[^/]+\/(?:[^/]*\/)?(https?)\/(.+)$/.exec(u.pathname);
    try {
        return m ? new URL(`${m[1]}://${m[2]}`) : u;
    } catch {
        return u;
    }
}

/** GIF sites play their GIFs as small videos. The real GIF lies next to it (null = no GIF site) */
export function gifOf(src: string) {
    const u = unproxied(new URL(src));
    if (/(^|\.)tenor\.com$/i.test(u.hostname)) {
        // /<id>AAAPo/name.mp4 – the last five characters are the format, AAAAC is the full GIF
        const m = /^(?:\/m)?\/([\w-]+)[\w-]{5}\/([^/]+)\.\w+$/.exec(u.pathname);
        return m ? `https://media.tenor.com/${m[1]}AAAAC/${m[2]}.gif` : null;
    }
    if (/(^|\.)giphy\.com$/i.test(u.hostname)) {
        const gif = u.pathname.replace(/\/[^/]+\.(mp4|webp|gif)$/i, "/giphy.gif");
        return gif.endsWith("/giphy.gif") ? `https://${u.hostname}${gif}` : null;
    }
    return null;
}

const TYPES: [string, (b: Uint8Array, text: (from: number, to: number) => string) => boolean][] = [
    ["png", (_, t) => t(1, 4) === "PNG"],
    ["jpg", b => b[0] === 0xff && b[1] === 0xd8],
    ["gif", (_, t) => t(0, 4) === "GIF8"],
    ["webp", (_, t) => t(0, 4) === "RIFF" && t(8, 12) === "WEBP"],
    ["avif", (_, t) => t(4, 8) === "ftyp" && /^avi[fs]/.test(t(8, 12))],
    ["mov", (_, t) => t(4, 8) === "ftyp" && t(8, 10) === "qt"],
    ["mp4", (_, t) => t(4, 8) === "ftyp"],
    ["webm", b => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3]
];

/** From the content: links often have no or the wrong ending. null = no picture or video */
export function typeOf(b: Uint8Array) {
    const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
    return TYPES.find(([, is]) => is(b, text))?.[0] ?? null;
}

/** Pictures that move lose that as a normal picture on the clipboard */
export function isAnimated(b: Uint8Array) {
    const type = typeOf(b);
    if (type === "gif") return true;
    const head = String.fromCharCode(...b.subarray(0, 256));
    // WebP: animation flag of the extended header. PNG: animation chunk before the data. AVIF: image sequence
    return type === "webp" ? head.slice(12, 16) === "VP8X" && !!(b[20] & 2)
        : type === "png" ? head.includes("acTL")
            : type === "avif" && head.slice(8, 12) === "avis";
}

/** File name from the link, with the ending that fits the content */
export function fileName(src: string, type: string) {
    let name = "";
    try {
        name = decodeURIComponent(unproxied(new URL(src)).pathname.split("/").pop() ?? "");
    } catch { }
    name = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 80);
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name = "";
    return `${name || "file"}.${type}`;
}
