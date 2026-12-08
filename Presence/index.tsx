/*
 * Presence – Vencord Userplugin
 * A fully custom activity on your profile: pick the kind (Playing, Streaming, Listening, Watching, Competing), the
 * name, two text lines, pictures, timestamps, buttons and party size. Several presets, one of them live.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType, type PluginNative } from "@utils/types";
import { ApplicationAssetUtils, FluxDispatcher } from "@webpack/common";

import { titleBarSlot } from "../_ui";
import { openPresenceWindow, renderTitleBarButton, SettingsPanel } from "./ui";

const logger = new Logger("Presence");
export const Native = VencordNative.pluginHelpers.Presence as PluginNative<typeof import("./native")>;
const socketId = "Presence";

/** Any valid application is enough for Discord to proxy outside pictures; the name shown is always the preset's. */
export const DEFAULT_APP_ID = "1528896038163710112";

export type ActivityKind = "0" | "1" | "2" | "3" | "5";
export type TimestampMode = "none" | "on" | "day" | "custom";

export interface Preset {
    id: string;
    kind: ActivityKind;
    appId: string;
    name: string;
    details: string;
    state: string;
    /** Twitch or YouTube link, only for Streaming */
    url: string;
    largeImage: string;
    largeText: string;
    smallImage: string;
    smallText: string;
    timestamps: TimestampMode;
    /** Custom timestamps as "YYYY-MM-DDTHH:mm" (datetime-local), empty = none */
    start: string;
    end: string;
    button1: string;
    button1Url: string;
    button2: string;
    button2Url: string;
    partySize: string;
    partyMax: string;
}

export const KINDS: { value: ActivityKind; label: string; }[] = [
    { value: "0", label: "Playing" },
    { value: "1", label: "Streaming" },
    { value: "2", label: "Listening to" },
    { value: "3", label: "Watching" },
    { value: "5", label: "Competing in" }
];

export function newPreset(partial: Partial<Preset> = {}): Preset {
    return {
        id: Math.random().toString(36).slice(2, 10),
        kind: "0", appId: "", name: "", details: "", state: "", url: "",
        largeImage: "", largeText: "", smallImage: "", smallText: "",
        timestamps: "on", start: "", end: "",
        button1: "", button1Url: "", button2: "", button2Url: "",
        partySize: "", partyMax: "",
        ...partial
    };
}

export const settings = definePluginSettings({
    panel: {
        type: OptionType.COMPONENT,
        component: () => <SettingsPanel />
    },
    // Not "enabled": that key is Vencord's own on/off switch for the whole plugin.
    show: {
        type: OptionType.BOOLEAN,
        description: "Show the activity",
        default: false,
        hidden: true,
        onChange: () => { enabledAt = Date.now(); schedule(); }
    },
    activeId: {
        type: OptionType.STRING,
        description: "Preset that is live",
        default: "",
        hidden: true,
        onChange: () => { enabledAt = Date.now(); schedule(); }
    },
    presets: {
        type: OptionType.CUSTOM,
        default: [] as Preset[],
        hidden: true,
        onChange: () => schedule()
    }
});

// ---------------------------------------------------------------- Presets

export const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

export const getPresets = (): Preset[] => settings.store.presets as Preset[];
export const activePreset = () => getPresets().find(p => p.id === settings.store.activeId);

/** Settings proxies must not be written back as they are – always a plain copy. */
export function savePresets(next: Preset[]) {
    settings.store.presets = JSON.parse(JSON.stringify(next));
    notify();
}

export function updatePreset(id: string, patch: Partial<Preset>) {
    savePresets(getPresets().map(p => p.id === id ? { ...p, ...patch } : p));
}

// ---------------------------------------------------------------- Activity

let running = false;
let enabledAt = Date.now();
let timer: ReturnType<typeof setTimeout> | undefined;
let version = 0;
let lastSignature: string | undefined;
export let liveError = "";
const assetCache = new Map<string, string>();

const isAppId = (v: string) => /^\d{17,20}$/.test(v);
const isHttp = (v: string) => /^https?:\/\/\S+$/i.test(v);
const isStreamUrl = (v: string) => /^https?:\/\/(www\.)?(twitch\.tv|youtube\.com|youtu\.be)\/\S+$/i.test(v);
const cut = (v: string, n = 128) => v.trim().slice(0, n);

/** Discord's asset id for a picture: outside links are proxied ("mp:external/…"), anything else is an asset key. */
async function assetId(appId: string, image: string): Promise<string | undefined> {
    const key = `${appId}:${image}`;
    const hit = assetCache.get(key);
    if (hit) return hit;
    const id = (await ApplicationAssetUtils.fetchAssetIds(appId, [image]))[0];
    if (id) assetCache.set(key, id);
    return id || undefined;
}

/**
 * Links to try for showing a picture in the editor, best first: the one Discord builds itself (getAssetImage – its
 * media proxy for outside links, with the right parameters for WebP/GIF, or the app's CDN for asset keys), then the
 * plain link. The plain link only loads from hosts Vencord allows, e.g. Catbox.
 */
export async function pictureUrls(appIdInput: string, image: string): Promise<string[]> {
    const appId = isAppId(appIdInput.trim()) ? appIdInput.trim() : DEFAULT_APP_ID;
    const value = image.trim();
    if (!value) return [];
    const urls: string[] = [];
    const id = await assetId(appId, value).catch(() => undefined);
    if (id) {
        try {
            const url = ApplicationAssetUtils.getAssetImage(appId, id, 160);
            if (url) urls.push(url);
        } catch { /* Fall back to building it ourselves. */ }
        urls.push(id.startsWith("mp:") ? `https://media.discordapp.net/${id.slice(3)}` : `https://cdn.discordapp.com/app-assets/${appId}/${id}.png`);
    }
    if (/^https:\/\/\S+$/i.test(value)) urls.push(value);
    return [...new Set(urls)];
}

const localTime = (v: string) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : undefined; };

export async function buildActivity(p: Preset, since: number) {
    const name = cut(p.name);
    if (!name) return null;
    const appId = isAppId(p.appId.trim()) ? p.appId.trim() : DEFAULT_APP_ID;
    const type = Number(p.kind);
    const activity: Record<string, unknown> = { application_id: appId, name, type, flags: 1 };
    if (cut(p.details)) activity.details = cut(p.details);
    if (cut(p.state)) activity.state = cut(p.state);
    if (type === 1 && isStreamUrl(p.url.trim())) activity.url = p.url.trim();

    const start = localTime(p.start), end = localTime(p.end);
    if (p.timestamps === "on") activity.timestamps = { start: since };
    else if (p.timestamps === "day") activity.timestamps = { start: new Date().setHours(0, 0, 0, 0) };
    else if (p.timestamps === "custom" && (start || end)) activity.timestamps = { ...(start ? { start } : {}), ...(end ? { end } : {}) };

    const assets: Record<string, string> = {};
    if (p.largeImage.trim()) {
        const id = await assetId(appId, p.largeImage.trim());
        if (id) { assets.large_image = id; if (cut(p.largeText)) assets.large_text = cut(p.largeText); }
    }
    if (p.smallImage.trim()) {
        const id = await assetId(appId, p.smallImage.trim());
        if (id) { assets.small_image = id; if (cut(p.smallText)) assets.small_text = cut(p.smallText); }
    }
    if (Object.keys(assets).length) activity.assets = assets;

    const buttons = [[p.button1, p.button1Url], [p.button2, p.button2Url]]
        .map(([label, url]) => [cut(label, 32), url.trim()])
        .filter(([label, url]) => label && isHttp(url));
    if (buttons.length) {
        activity.buttons = buttons.map(b => b[0]);
        activity.metadata = { button_urls: buttons.map(b => b[1]) };
    }

    const size = Number(p.partySize), max = Number(p.partyMax);
    if (size > 0 && max >= size) activity.party = { id: `presence-${p.id}`, size: [Math.floor(size), Math.floor(max)] };
    return activity;
}

async function apply() {
    const v = ++version;
    let activity: Record<string, unknown> | null = null;
    let error = "";
    try {
        const preset = settings.store.show ? activePreset() : undefined;
        if (preset) {
            activity = await buildActivity(preset, enabledAt);
            if (!activity) error = "Give the preset a name first.";
        }
    } catch (e) {
        logger.error("Could not build the activity", e);
        error = "A picture could not be loaded – check the links.";
    }
    if (v !== version || !running) return;
    liveError = error;
    const signature = JSON.stringify(activity);
    if (signature !== lastSignature) {
        FluxDispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity, socketId });
        lastSignature = signature;
    }
    notify();
}

/** Edits come in keystroke by keystroke – wait a moment, then send once. */
export function schedule(delay = 400) {
    if (!running) return;
    clearTimeout(timer);
    timer = setTimeout(() => void apply(), delay);
}

/** When the activity was turned on – the start of the "Since turned on" timer. */
export const getSince = () => enabledAt;

export const isLive = () => running && settings.store.show && !!activePreset() && !liveError;

export default definePlugin({
    name: "Presence",
    description: "Fully custom activity on your profile: kind, name, text, pictures, time, buttons – with presets.",
    about: "Put exactly the activity you want on your profile: Playing, Streaming, Listening, Watching or Competing, with your own name, two text lines, pictures, a timer, up to two buttons and a party size. Save several presets and switch between them.",
    authors: [{ name: "5406", id: 1062070744558870548n }],
    tags: ["Activity", "Customisation", "Fun"],
    settings,

    patches: [
        {
            // Left side of the title bar (next to Back/Forward & Inbox): append the button at the end
            find: '?"BACK_FORWARD_NAVIGATION":',
            replacement: {
                match: /(leading:.{0,2500}?)\]\}\),title:/,
                replace: "$1,$self.renderTitleBarButton()]}),title:"
            }
        }
    ],

    renderTitleBarButton: titleBarSlot("Presence", renderTitleBarButton),

    toolboxActions: {
        "Presence": () => openPresenceWindow(),
        "Presence: toggle": () => { settings.store.show = !settings.store.show; }
    },

    start() {
        running = true;
        enabledAt = Date.now();
        lastSignature = undefined;
        if (!getPresets().length) savePresets([newPreset({ name: "My activity" })]);
        if (!activePreset()) settings.store.activeId = getPresets()[0].id;
        schedule(0);
    },

    stop() {
        running = false;
        clearTimeout(timer);
        version++;
        lastSignature = undefined;
        FluxDispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity: null, socketId });
    }
});
