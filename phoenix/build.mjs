/*
 * Builds the VoidCord plugin pack for Sunbird (Discord Phoenix).
 *
 *   node phoenix/build.mjs           type-check, bundle every plugin, write dist/index.json
 *   node phoenix/build.mjs --types   download the newest phoenix.d.ts from Sunbird first
 *
 * Each plugins/<Name>.ts becomes dist/<Name>.js. The `// @` lines at the top of the source
 * (description, version, author, permissions, platform) are copied to the top of the bundle,
 * where Sunbird reads them. Files starting with "_" are shared code, not plugins.
 *
 * dist/index.json is a Sunbird plugin repository index. `node build.mjs --release` (project root)
 * uploads it as external.json with the bundles to the GitHub release, so the repository
 * "HW1312/VoidCord" in Sunbird (which the VoidCord installer adds) offers updates whenever a
 * plugin's @version goes up. Bump @version on every change you release.
 *
 *   node phoenix/build.mjs --deploy  also copy the bundles into your running Sunbird and reload them
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const pluginsDir = join(here, "plugins");
const distDir = join(here, "dist");

// esbuild and TypeScript come from the Vencord checkout next to this folder
const vencordRequire = createRequire(join(root, "Vencord", "package.json"));
const esbuild = vencordRequire("esbuild");
const tscBin = vencordRequire.resolve("typescript/bin/tsc");

const TYPES_URL = "https://raw.githubusercontent.com/sunbird-tools/sunbird/main/crates/runtime/phoenix.d.ts";

if (process.argv.includes("--types")) {
    const res = await fetch(TYPES_URL);
    if (!res.ok) throw new Error(`Could not download phoenix.d.ts (${res.status})`);
    const header = [
        "// Type reference for the Sunbird plugin API, copied unchanged from",
        "// https://github.com/sunbird-tools/sunbird/blob/main/crates/runtime/phoenix.d.ts",
        "// (EUPL-1.2). Refresh it with: node phoenix/build.mjs --types",
        "",
        ""
    ].join("\n");
    writeFileSync(join(here, "phoenix.d.ts"), header + await res.text());
    console.log("phoenix.d.ts updated");
}

/** The `// @key value` lines that open a source file */
function readBanner(source) {
    const lines = [];
    const meta = {};
    for (const raw of source.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (!line.startsWith("//")) break;
        const tag = line.slice(2).trim();
        if (!tag.startsWith("@")) continue;
        lines.push(`// ${tag}`);
        const space = tag.indexOf(" ");
        const key = space === -1 ? tag.slice(1) : tag.slice(1, space);
        meta[key] = space === -1 ? "" : tag.slice(space + 1).trim();
    }
    return { banner: lines.join("\n"), meta };
}

// ---------------------------------------------------------------- Type check

console.log("Type-checking…");
try {
    execFileSync(process.execPath, [tscBin, "-p", join(here, "tsconfig.json")], { stdio: "inherit" });
} catch {
    console.error("Type errors – nothing was built.");
    process.exit(1);
}

// ---------------------------------------------------------------- Bundle

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

const index = [];
const entries = readdirSync(pluginsDir).filter(f => f.endsWith(".ts") && !f.startsWith("_")).sort();

for (const file of entries) {
    const name = file.slice(0, -3);
    const source = readFileSync(join(pluginsDir, file), "utf8");
    const { banner, meta } = readBanner(source);
    for (const key of ["description", "version", "author"]) {
        if (!meta[key]) throw new Error(`${file}: missing // @${key}`);
    }

    const outfile = join(distDir, `${name}.js`);
    await esbuild.build({
        entryPoints: [join(pluginsDir, file)],
        outfile,
        bundle: true,
        format: "iife",
        target: "es2020",
        charset: "utf8",
        legalComments: "none",
        banner: { js: banner + "\n" },
        logLevel: "warning"
    });

    const bytes = readFileSync(outfile);
    const entry = {
        name,
        description: meta.description,
        url: `${name}.js`,
        sha256: createHash("sha256").update(bytes).digest("hex")
    };
    if (meta.platform) entry.platform = meta.platform.split(",").map(s => s.trim());
    index.push(entry);
    console.log(`  ${name} ${meta.version}  (${bytes.length} bytes)`);
}

writeFileSync(join(distDir, "index.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`Built ${index.length} plugin(s) into phoenix/dist`);

// ---------------------------------------------------------------- Deploy (development)

/*
 * --deploy copies the bundles into the running Sunbird's plugin folder and reloads them through
 * its local debug shell. Only plugins already installed there are replaced; install a new one
 * once with "+ File" in Settings → Sunbird.
 */
if (process.argv.includes("--deploy")) {
    const sunbirdDir = join(process.env.LOCALAPPDATA ?? "", "Discord", "phoenix", "sunbird");
    const pluginDir = join(sunbirdDir, "plugins");
    let token;
    try {
        token = readFileSync(join(sunbirdDir, "debug-shell-token"), "utf8").trim();
    } catch {
        console.error("Sunbird's debug shell token was not found – is Discord running through Sunbird?");
        process.exit(1);
    }

    const installed = new Set(readdirSync(pluginDir));
    for (const { name } of index) {
        if (!installed.has(`${name}.js`)) {
            console.log(`  ${name}: not installed in Sunbird yet, skipped`);
            continue;
        }
        writeFileSync(join(pluginDir, `${name}.js`), readFileSync(join(distDir, `${name}.js`)));
        console.log(`  ${name}: copied`);
    }

    const res = await fetch("http://127.0.0.1:4242/plugins/reload-all", {
        method: "POST",
        headers: { "X-Sunbird-Token": token }
    }).catch(e => ({ ok: false, status: e.message }));
    console.log(res.ok ? "Reloaded Sunbird plugins" : `Reload failed (${res.status})`);
}
