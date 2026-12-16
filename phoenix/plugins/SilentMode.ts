// @description One switch to go quiet: no typing, silent messages, no reply pings, calls without ringing, invisible, no activity
// @version 1.0.1
// @author 5406
// @permissions discord gateway-send
// @platform desktop

/*
 * SilentMode for Discord Phoenix (Sunbird) – port of the VoidCord Vencord plugin.
 *
 * Works on what Phoenix sends to Discord:
 * - API requests (typing, sending, ringing, deleting) through phoenix.discord.onRequest
 * - your presence (gateway op 3) through phoenix.gateway.onSend
 * - your saved status, switched to Invisible while Silent Mode is on and back afterwards
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { errorText, gibberish, glyph, ICON_PATHS, TINT_ON } from "./_shared";

const settings = phoenix.settings.define({
    active: {
        type: "switch",
        title: "Silent Mode",
        description: "The master switch. The button next to Mute does the same.",
        default: false,
        onChange: () => onActiveChange()
    },
    typing: { type: "switch", title: "Hide typing", description: "Nobody sees that you are typing", default: true },
    messages: { type: "switch", title: "Silent messages", description: "Every message is sent without a push notification or sound", default: true },
    replyPing: { type: "switch", title: "No reply pings", description: "Replies don't ping the person you reply to", default: true },
    calls: { type: "switch", title: "Calls without ringing", description: "Starting a DM or group call doesn't ring anyone (ringing one person on purpose still works)", default: true },
    deletes: { type: "switch", title: "Overwrite before deleting", description: "Your messages are edited to gibberish right before they are deleted, so message loggers keep the gibberish", default: true },
    invisible: {
        type: "switch",
        title: "Appear invisible",
        description: "Sets your status to Invisible and brings back the old one afterwards",
        default: true,
        onChange: () => applyStatus()
    },
    activity: { type: "switch", title: "Hide activity", description: "Your game and app activity isn't shared (your custom status stays)", default: true },
    showButton: {
        type: "switch",
        title: "Button next to Mute",
        description: "A Silent Mode button in the account row at the bottom left",
        default: true,
        onChange: on => (on ? addButton() : removeButton())
    }
});

type Feature = "typing" | "messages" | "replyPing" | "calls" | "deletes" | "invisible" | "activity";
const on = (feature: Feature) => settings.active && settings[feature];

function onActiveChange() {
    updateButton();
    applyStatus();
}

// ---------------------------------------------------------------- Requests to Discord

const SUPPRESS_NOTIFICATIONS = 1 << 12;
const NO_CONTENT = { response: { status: 204, body: "" } } as const;

interface MessageBody {
    flags?: number;
    message_reference?: unknown;
    allowed_mentions?: Record<string, unknown>;
}

// Typing indicator: answer it ourselves, nothing reaches Discord
phoenix.discord.onRequest({ method: "POST", pathSuffix: "/typing" }, () => {
    if (on("typing")) return NO_CONTENT;
});

// Sending a message: silent flag and no reply ping
phoenix.discord.onRequest({ method: "POST", pathPrefix: "/channels/", pathSuffix: "/messages" }, req => {
    if (!on("messages") && !on("replyPing")) return;
    const body = req.json<MessageBody>();
    if (!body || typeof body !== "object") return;

    if (on("messages")) body.flags = (body.flags ?? 0) | SUPPRESS_NOTIFICATIONS;
    if (on("replyPing") && body.message_reference) {
        // Without allowed_mentions Discord pings the replied user, so keep its defaults minus that ping
        body.allowed_mentions = { parse: ["users", "roles", "everyone"], ...body.allowed_mentions, replied_user: false };
    }
    return { body };
});

/*
 * Starting a call: Phoenix joins the call (op 4) and rings right after. Only that automatic ring is
 * dropped – it must come shortly after joining and name no recipients, so "Ring" on one person
 * later still goes through.
 */
const AUTO_RING_WINDOW = 15_000;
const joinedAt = new Map<string, number>();

phoenix.gateway.onSend(4, state => {
    if (state.channel_id) joinedAt.set(state.channel_id, Date.now());
});

phoenix.discord.onRequest({ method: "POST", pathSuffix: "/call/ring" }, req => {
    if (!on("calls")) return;
    const channelId = req.path.match(/^\/channels\/(\d+)\/call\/ring/)?.[1];
    if (!channelId) return;

    const joined = joinedAt.get(channelId);
    joinedAt.delete(channelId);
    if (joined === undefined || Date.now() - joined > AUTO_RING_WINDOW) return;

    const recipients = req.json<{ recipients?: unknown[] }>()?.recipients;
    if (Array.isArray(recipients) && recipients.length) return;
    return NO_CONTENT;
});

// Deleting a message: edit it to gibberish first. Fails quietly on other people's messages.
const MESSAGE_PATH = /^\/channels\/(\d+)\/messages\/(\d+)$/;

phoenix.discord.onRequest({ method: "DELETE", pathPrefix: "/channels/" }, async req => {
    if (!on("deletes")) return;
    const match = req.path.split("?")[0].match(MESSAGE_PATH);
    if (!match) return;

    const [, channelId, messageId] = match;
    try {
        await phoenix.discord.patch(`/channels/${channelId}/messages/${messageId}`, { content: gibberish() });
    } catch (e) {
        // Deleting still matters more than the overwrite
        phoenix.log.warn(`Could not overwrite the message before deleting it: ${errorText(e)}`);
    }
});

// ---------------------------------------------------------------- Presence

interface Activity { type?: number }
interface PresencePayload { status?: string; activities?: Activity[]; [key: string]: unknown }

const CUSTOM_STATUS = 4;

phoenix.gateway.onSend<PresencePayload>(3, presence => {
    if (!presence || typeof presence !== "object") return;
    if (on("invisible")) presence.status = "invisible";
    if (on("activity") && Array.isArray(presence.activities)) {
        presence.activities = presence.activities.filter(a => a?.type === CUSTOM_STATUS);
    }
    return presence;
});

/*
 * The saved status: Discord shows what the account settings say, so Silent Mode sets Invisible
 * there and remembers the old one. Phoenix then sends a fresh presence, which the hook above sees.
 */
const SAVED_STATUS = "savedStatus";

async function setStatus(status: string) {
    const res = await phoenix.discord.patch("/users/@me/settings", { status });
    if (!res.ok) throw new Error(`status ${res.status}`);
}

let statusBusy: Promise<void> = Promise.resolve();

function applyStatus() {
    statusBusy = statusBusy.then(async () => {
        try {
            const saved = phoenix.storage.get<string>(SAVED_STATUS);
            if (on("invisible")) {
                if (saved) return;
                const res = await phoenix.discord.get("/users/@me/settings");
                const current = res.ok ? res.json<{ status?: string }>().status : undefined;
                if (!current || current === "invisible") return;
                phoenix.storage.set(SAVED_STATUS, current);
                await setStatus("invisible");
            } else if (saved) {
                phoenix.storage.delete(SAVED_STATUS);
                // Only if nobody changed the status in the meantime
                const res = await phoenix.discord.get("/users/@me/settings");
                if (res.ok && res.json<{ status?: string }>().status === "invisible") await setStatus(saved);
            }
        } catch (e) {
            phoenix.log.warn(`Could not change your status: ${errorText(e)}`);
        }
    });
}

// ---------------------------------------------------------------- Button

let button: Phoenix.ButtonRemover | null = null;

function addButton() {
    if (button || !settings.showButton) return;
    button = phoenix.ui.addAccountButton({
        icon: glyph(ICON_PATHS.moon),
        label: "Silent Mode",
        priority: 2,
        onPress() {
            settings.active = !settings.active;
            onActiveChange();
            phoenix.ui.toast(settings.active ? "Silent Mode on" : "Silent Mode off");
        }
    });
    updateButton();
}

function removeButton() {
    button?.();
    button = null;
}

function updateButton() {
    button?.update({
        label: settings.active ? "Silent Mode is on" : "Silent Mode",
        tint: settings.active ? TINT_ON : null
    });
}

addButton();
applyStatus();

phoenix.onUnload(() => {
    // Turned off while active: bring the old status back
    const saved = phoenix.storage.get<string>(SAVED_STATUS);
    if (saved) {
        phoenix.storage.delete(SAVED_STATUS);
        setStatus(saved).catch(() => { });
    }
});
