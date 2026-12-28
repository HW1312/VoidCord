/*
 * CopyAll – runs in the Electron main process
 * Loads a file (the page isn't allowed to fetch Discord's CDN, CORS) and puts a picture or the file on the clipboard.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "child_process";
import { clipboard, IpcMainInvokeEvent, nativeImage } from "electron";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { basename, join } from "path";
import { promisify } from "util";

/** Only files from Discord and the GIF sites it shows – nothing else is fetched */
const ALLOWED = /(^|\.)(discordapp\.net|discordapp\.com|discord\.com|discord\.media|tenor\.com|giphy\.com)$/i;
const MAX_BYTES = 500 * 1024 * 1024;

export async function fetchFile(_: IpcMainInvokeEvent, url: string): Promise<Uint8Array> {
    const u = new URL(url);
    if (u.protocol !== "https:" || !ALLOWED.test(u.hostname)) throw new Error("This file can't be copied");
    const res = await fetch(u, { redirect: "follow" });
    if (!res.ok) throw new Error(`Couldn't load the file (${res.status})`);
    const size = Number(res.headers.get("content-length") || 0);
    if (size > MAX_BYTES) throw new Error("The file is too big to copy");
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error("The file is too big to copy");
    return buf;
}

/** The last copies stay a day: the file is only read when it's pasted (and uploaded) */
const COPIES = join(tmpdir(), "VoidCord-Copy");

async function removeOldCopies() {
    for (const dir of await readdir(COPIES)) {
        const path = join(COPIES, dir);
        if (Date.now() - (await stat(path)).mtimeMs > 24 * 60 * 60 * 1000) await rm(path, { recursive: true, force: true });
    }
}

/**
 * Puts the file itself on the clipboard, like "Copy" in the Explorer – pasted into Discord it's an upload, pasted into
 * a folder it's the file. Electron can't write files to the clipboard, Windows' own Set-Clipboard can.
 */
export async function writeFileToClipboard(_: IpcMainInvokeEvent, data: Uint8Array, name: string) {
    if (process.platform !== "win32") throw new Error("Files can only be copied on Windows");
    if (!(data instanceof Uint8Array) || typeof name !== "string") throw new Error("Invalid file");
    await mkdir(COPIES, { recursive: true });
    await removeOldCopies().catch(() => { });
    const path = join(await mkdtemp(join(COPIES, "c-")), basename(name));
    await writeFile(path, data);
    await promisify(execFile)(
        join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        ["-NoProfile", "-NonInteractive", "-Sta", "-Command", "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath $env:VC_COPY_FILE"],
        { env: { ...process.env, VC_COPY_FILE: path }, windowsHide: true, timeout: 15_000 }
    );
}

/** png = PNG bytes (the page converts any format to PNG first) */
export function writeImage(_: IpcMainInvokeEvent, png: Uint8Array) {
    const img = nativeImage.createFromBuffer(Buffer.from(png));
    if (img.isEmpty()) throw new Error("Couldn't read the picture");
    clipboard.writeImage(img);
}
