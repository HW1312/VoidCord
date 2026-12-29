import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import * as path from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("../../Vencord/node_modules/typescript");

function load(file, modules, globals = {}) {
    const code = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const context = { exports: {}, console, Uint8Array, ...globals, require: name => modules[name] ?? assert.fail(`Unexpected import: ${name}`) };
    runInNewContext(code, context);
    return context.exports;
}
const backup = load("keybackup.ts", { "fs/promises": fsp, path });
const key = (id, extra = {}) => ({ id, name: id, kind: "private", key: "AAAA", ...extra });
const ids = v => Array.from(v.keys, k => k.id).sort();

test("backup never loses a key, survives broken files and parallel writes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vc-keys-"));
    const file = path.join(dir, "sub", "keys.json");
    try {
        assert.equal(await backup.readBackup(file), null);
        await backup.writeBackup(file, JSON.stringify({ keys: [key("a"), key("b")] }));
        await backup.writeBackup(file, JSON.stringify({ keys: [] }));
        assert.deepEqual(ids(await backup.readBackup(file)), ["a", "b"]);
        await Promise.all(["c", "d", "e"].map(id => backup.writeBackup(file, JSON.stringify({ keys: [key(id)] }))));
        assert.deepEqual(ids(await backup.readBackup(file)), ["a", "b", "c", "d", "e"]);
        // main file broken → the one before
        writeFileSync(file, "{half");
        assert.ok(ids(await backup.readBackup(file)).includes("a"));
        await backup.writeBackup(file, JSON.stringify({ keys: [key("f")] }));
        assert.ok(ids(await backup.readBackup(file)).includes("a"));
        // both broken → kept, not overwritten
        writeFileSync(file, "x");
        writeFileSync(`${file}.old`, "y");
        await assert.rejects(backup.readBackup(file));
        await backup.writeBackup(file, JSON.stringify({ keys: [key("g")] }));
        assert.equal(readdirSync(path.dirname(file)).filter(f => f.includes(".broken-")).length, 2);
        await assert.rejects(backup.writeBackup(file, "{}"));
        assert.deepEqual(ids(await backup.readBackup(file)), ["g"]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** store.ts with a fake database and a fake backup */
function store({ db, dbFails, file, fileFails } = {}) {
    const io = { db, file, writes: 0 };
    const s = load("store.ts", {
        "@api/DataStore": {
            get: async () => { if (dbFails) throw new Error("db"); return io.db && structuredClone(io.db); },
            set: async (_, v) => { io.writes++; io.db = JSON.parse(JSON.stringify(v)); }
        },
        "@utils/Logger": { Logger: class { error() { } warn() { } } },
        "@webpack/common": { ChannelStore: { getChannel: () => null }, showToast() { }, useEffect() { }, useReducer() { } },
        "./crypto": { fromB64: t => new Uint8Array(Buffer.from(t, "base64")), toB64: b => Buffer.from(b).toString("base64"), keyIdOf: async k => `k${k[0]}`, keyFingerprint: async () => "", safetyCode: async () => "" }
    }, {
        TextDecoder, TextEncoder,
        VencordNative: { pluginHelpers: { "Unter das OS": {
            readKeyBackup: async () => { if (fileFails) throw new Error("file"); return io.file ?? null; },
            writeKeyBackup: async json => { io.file = JSON.parse(json); }
        } } }
    });
    return { s, io };
}

test("nothing removes a key: archive, chat gone, archive and use again", async () => {
    const { s, io } = store({ db: { keys: [key("a"), key("b")], channels: { 1: "a" }, rooms: { 2: { channelId: "2", keyId: "b", name: "r" } } } });
    await s.loadState();
    await s.archiveKey("a");
    assert.equal(s.getKey("a").archived, true);
    assert.ok(s.getKeyBytes("a"), "old messages stay readable");
    assert.equal(s.state.channels[1], undefined);
    await s.dropRoom("2", true);
    assert.deepEqual(ids(io.db), ["a", "b"]);
    assert.deepEqual(ids(io.file), ["a", "b"]);
    await s.setChannelKey("1", "a");
    assert.ok(!s.getKey("a").archived);
});

test("lost or incomplete storage is filled from the backup", async () => {
    const file = { keys: [key("a"), key("b")], channels: { 1: "a" } };
    let { s, io } = store({ file });
    await s.loadState();
    assert.deepEqual(ids(s.state), ["a", "b"]);
    assert.equal(s.state.channels[1], "a");
    assert.deepEqual(ids(io.db), ["a", "b"]);
    ({ s } = store({ db: { keys: [key("c")], channels: {} }, file }));
    await s.loadState();
    assert.deepEqual(ids(s.state), ["a", "b", "c"]);
    ({ s } = store({ dbFails: true, file }));
    await s.loadState();
    assert.deepEqual(ids(s.state), ["a", "b"]);
});

test("a failed start never overwrites the saved keys", async () => {
    const { s, io } = store({ db: { keys: [key("a")] }, dbFails: true });
    await assert.rejects(s.loadState());
    await assert.rejects(s.save());
    await assert.rejects(s.addKey(new Uint8Array(32).fill(9), { name: "n", kind: "group" }));
    assert.equal(io.writes, 0);
    const broken = store({ db: { keys: [key("a")] }, fileFails: true });
    await broken.s.loadState();
    assert.deepEqual(ids(broken.s.state), ["a"]);
});
