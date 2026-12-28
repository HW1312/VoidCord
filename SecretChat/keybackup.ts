/*
 * SecretChat – copy of the keyring outside of Discord (main process)
 * Discord's local storage can be lost (reinstall, reset, broken database). The copy lies in Vencord's data folder and
 * only ever grows: a key that is in it is never removed, also when the new state doesn't have it.
 * Not locked with a password, like the keyring in Discord's own storage.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { copyFile, mkdir, open, readFile, rename } from "fs/promises";
import { dirname } from "path";

type Saved = { keys: { id: string; }[]; [field: string]: unknown; };

const parse = (text: string): Saved => {
    const v = JSON.parse(text);
    if (!Array.isArray(v?.keys)) throw new Error("Not a key backup");
    return v;
};

const isMissing = (e: any) => e?.code === "ENOENT";

/** The newest readable copy. null = there is none yet */
export async function readBackup(file: string): Promise<Saved | null> {
    let failure: unknown;
    for (const f of [file, `${file}.old`]) {
        try {
            return parse(await readFile(f, "utf8"));
        } catch (e) {
            if (!isMissing(e)) failure = e;
        }
    }
    if (failure) throw failure;
    return null;
}

let queue: Promise<unknown> = Promise.resolve();

/** One after the other: two writes at once could lose the keys of the first */
export function writeBackup(file: string, json: string) {
    const run = queue.then(() => write(file, parse(json)));
    queue = run.catch(() => { });
    return run;
}

async function write(file: string, next: Saved) {
    await mkdir(dirname(file), { recursive: true });
    let old: Saved | null = null;
    try {
        old = await readBackup(file);
    } catch {
        // Unreadable: keep it for a rescue by hand instead of overwriting it
        for (const f of [file, `${file}.old`]) await rename(f, `${f}.broken-${Date.now()}`).catch(() => { });
    }
    const ids = new Set(next.keys.map(k => k.id));
    const merged = { ...next, keys: [...next.keys, ...(old?.keys ?? []).filter(k => !ids.has(k.id))] };

    // Complete on the disk before it replaces the last one, so a crash or power cut never leaves half a file
    const tmp = `${file}.tmp`;
    const handle = await open(tmp, "w", 0o600);
    try {
        await handle.writeFile(JSON.stringify(merged));
        await handle.sync();
    } finally {
        await handle.close();
    }
    if (old) await copyFile(file, `${file}.old`).catch(e => { if (!isMissing(e)) throw e; });
    await rename(tmp, file);
}
