// SPDX-License-Identifier: GPL-3.0-or-later
import type { IpcMainInvokeEvent } from "electron";

// Fixed hosts; only the picture is sent. Litterbox deletes it after 72 hours, Catbox (permanent) is the fallback
// while Litterbox is down. Discord needs a public link to show a picture in an activity.
const HOSTS = [
    { url: "https://litterbox.catbox.moe/resources/internals/api.php", fields: { reqtype: "fileupload", time: "72h" } },
    { url: "https://catbox.moe/user/api.php", fields: { reqtype: "fileupload" } }
];

function imageType(image: Buffer): "jpg" | "png" | "gif" | "webp" | null {
    if (image.length < 100 || image.length > 8_000_000) return null;
    if (image[0] === 0xFF && image[1] === 0xD8 && image[2] === 0xFF) return "jpg";
    if (image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return "png";
    if (image.subarray(0, 6).toString("latin1") === "GIF89a" || image.subarray(0, 6).toString("latin1") === "GIF87a") return "gif";
    if (image.subarray(0, 4).toString("latin1") === "RIFF" && image.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
    return null;
}

/** Only links of our own uploads: HTTPS, Litterbox or Catbox, random short file name with a picture extension. */
function safeUrl(value: string): string | null {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && (url.hostname === "litter.catbox.moe" || url.hostname === "files.catbox.moe")
            && !url.username && !url.password && !url.port && !url.search && !url.hash
            && /^\/[a-z0-9]{4,16}\.(?:jpg|png|gif|webp)$/i.test(url.pathname) ? url.href : null;
    } catch { return null; }
}

/** Uploads one picture (base64) and returns its public link, or null. The picture is checked to really be one. */
export async function uploadImage(_event: IpcMainInvokeEvent, data: unknown): Promise<string | null> {
    if (typeof data !== "string" || data.length > 11_000_000) return null;
    const image = Buffer.from(data, "base64");
    const type = imageType(image);
    if (!type) return null;
    const mime = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" }[type];
    for (const host of HOSTS) {
        try {
            const form = new FormData();
            for (const [name, value] of Object.entries(host.fields)) form.set(name, value);
            form.set("fileToUpload", new Blob([new Uint8Array(image)], { type: mime }), `picture.${type}`);
            const response = await fetch(host.url, { method: "POST", body: form, signal: AbortSignal.timeout(20000), redirect: "error" });
            const url = response.ok ? safeUrl((await response.text()).trim()) : null;
            if (url) return url;
        } catch { /* Try the next host. */ }
    }
    return null;
}
