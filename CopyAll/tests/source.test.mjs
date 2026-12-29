import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const ts = createRequire(import.meta.url)("../../Vencord/node_modules/typescript");
const context = { exports: {}, URL };
runInNewContext(ts.transpileModule(readFileSync(new URL("../source.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText, context);
const { fileName, gifOf, isAnimated, typeOf } = context.exports;
const bytes = (text, rest = []) => new Uint8Array([...Buffer.from(text, "latin1"), ...rest]);

test("GIF behind the small video of a GIF site", () => {
    const gif = "https://media.tenor.com/On7kvXhzml4AAAAC/loading-gif.gif";
    assert.equal(gifOf("https://media.tenor.com/On7kvXhzml4AAAPo/loading-gif.mp4"), gif);
    assert.equal(gifOf("https://images-ext-1.discordapp.net/external/Ab-c_1/https/media.tenor.com/On7kvXhzml4AAAPo/loading-gif.mp4"), gif);
    assert.equal(gifOf("https://media2.giphy.com/media/abc123/giphy.mp4"), "https://media2.giphy.com/media/abc123/giphy.gif");
    assert.equal(gifOf("https://cdn.discordapp.com/attachments/1/2/clip.mp4?ex=1"), null);
    assert.equal(gifOf("https://nottenor.com/On7kvXhzml4AAAPo/x.mp4"), null);
});

test("type and movement from the content", () => {
    assert.equal(typeOf(bytes("\x89PNG\r\n")), "png");
    assert.equal(typeOf(bytes("\xff\xd8\xff")), "jpg");
    assert.equal(typeOf(bytes("\0\0\0\x20ftypisom")), "mp4");
    assert.equal(typeOf(bytes("\0\0\0\x14ftypqt  ")), "mov");
    assert.equal(typeOf(bytes("<html>")), null);
    assert.equal(isAnimated(bytes("GIF89a")), true);
    assert.equal(isAnimated(bytes("RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x02")), true);
    assert.equal(isAnimated(bytes("RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x10")), false);
    assert.equal(isAnimated(bytes("RIFF\0\0\0\0WEBPVP8 ")), false);
    assert.equal(isAnimated(bytes("\xff\xd8\xff")), false);
});

test("file names", () => {
    assert.equal(fileName("https://cdn.discordapp.com/attachments/1/2/mein%20Clip.MP4?ex=1", "mp4"), "mein Clip.mp4");
    assert.equal(fileName("https://cdn.discordapp.com/a/..%2F..%2Fevil.exe", "png"), "_.._evil.png");
    assert.equal(fileName("https://cdn.discordapp.com/a/con.png", "png"), "file.png");
    assert.equal(fileName("blob:https://discord.com/1-2", "jpg").endsWith(".jpg"), true);
});
