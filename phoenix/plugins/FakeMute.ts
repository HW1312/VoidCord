// @description Others see you as muted or deafened while you can still talk and hear. Buttons next to Mute.
// @version 1.0.3
// @author 5406
// @permissions gateway gateway-send discord
// @platform windows-x86_64, linux-x86_64, macos

/*
 * FakeMute for Discord Phoenix (Sunbird) – port of the VoidCord Vencord plugin.
 *
 * Phoenix sends your voice state (gateway op 4) whenever you join, leave, mute or deafen. This
 * plugin rewrites that frame on its way out, so the server stores you as muted / deafened while
 * your client keeps sending and playing audio.
 *
 * Phoenix only sends op 4 on a change, so after flipping a switch the plugin makes Phoenix send
 * it again by toggling deafen twice (you may hear Discord's deafen sounds).
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { errorText, glyph, ICON_PATHS, later, TINT_DANGER } from "./_shared";

const settings = phoenix.settings.define({
    fakeMute: {
        type: "switch",
        title: "Fake mute",
        description: "Others see you as muted, but can still hear you",
        default: false,
        onChange: () => onModeChange()
    },
    fakeDeafen: {
        type: "switch",
        title: "Fake deafen",
        description: "Others see you as deafened, but you can still hear them",
        default: false,
        onChange: () => onModeChange()
    },
    healOnJoin: {
        type: "switch",
        title: "Keep hearing people who join",
        description: "With fake deafen, Discord can stop sending you the audio of people already in the call when someone joins. Sends your state again after a join to fix that.",
        default: true
    },
    showButtons: {
        type: "switch",
        title: "Buttons next to Mute",
        description: "Fake mute and fake deafen buttons in the account row at the bottom left",
        default: true,
        onChange: on => (on ? addButtons() : removeButtons())
    }
});

// ---------------------------------------------------------------- Voice state sent to the server

/** The voice channel Phoenix last told the server about, null when not in voice */
let voiceChannelId: string | null = null;

phoenix.gateway.onSend(4, state => {
    voiceChannelId = state.channel_id ?? null;
    if (!state.channel_id) return;

    const { fakeMute, fakeDeafen } = settings;
    if (!fakeMute && !fakeDeafen) return;

    // On Discord, deafened always means muted too
    state.self_mute = state.self_mute || fakeMute || fakeDeafen;
    state.self_deaf = state.self_deaf || fakeDeafen;
    phoenix.log.info(`Sent voice state as ${state.self_deaf ? "deafened" : state.self_mute ? "muted" : "normal"}`);
    return state;
});

let resending = false;
/** phoenix.discord.voice came with Sunbird after v0.8.4; false once it turned out to be missing or failing */
let canToggle = typeof phoenix.discord.voice === "function";

/** Makes Phoenix send its voice state again, which our onSend hook then rewrites */
async function resendVoiceState() {
    if (!voiceChannelId || resending) return;
    if (!canToggle) {
        phoenix.ui.toast("Click your real Mute twice (or rejoin) so others see the change");
        return;
    }
    resending = true;
    try {
        // Deafen and back: Discord restores the mute state from before, whatever it was
        await phoenix.discord.voice("toggleDeafen");
        await phoenix.sleep(150);
        await phoenix.discord.voice("toggleDeafen");
    } catch (e) {
        canToggle = false;
        phoenix.log.warn(`Could not send the voice state again: ${errorText(e)}`);
        phoenix.ui.toast("Click your real Mute twice (or rejoin) so others see the change");
    } finally {
        resending = false;
    }
}

function onModeChange() {
    updateButtons();
    resendVoiceState();
}

// ---------------------------------------------------------------- Heal after someone joins

let myId: string | null = null;
phoenix.discord.me().then(me => { myId = me?.id ?? null; }).catch(() => { });
phoenix.onAccountSwitch(id => { myId = id; });

/** Who is in which voice channel, to tell a join from a mute toggle */
const channelOf = new Map<string, string | null>();
let cancelHeal: (() => void) | null = null;

interface VoiceStatePayload {
    user_id?: string;
    channel_id?: string | null;
}

const voiceStateUpdate = phoenix.gateway.voiceStateUpdate as Phoenix.Sig<VoiceStatePayload> | undefined;
if (voiceStateUpdate) {
    phoenix.on(voiceStateUpdate, state => {
        const userId = state?.user_id;
        if (!userId) return;
        const before = channelOf.get(userId) ?? null;
        const now = state.channel_id ?? null;
        channelOf.set(userId, now);

        const joinedMine = userId !== myId && now !== null && now === voiceChannelId && before !== now;
        if (!joinedMine || !settings.fakeDeafen || !settings.healOnJoin) return;

        cancelHeal?.();
        cancelHeal = later(800, () => {
            cancelHeal = null;
            resendVoiceState();
        });
    });
} else {
    phoenix.log.info("This Phoenix build has no VOICE_STATE_UPDATE hook – healing after joins is off");
}

// ---------------------------------------------------------------- Buttons

let muteButton: Phoenix.ButtonRemover | null = null;
let deafButton: Phoenix.ButtonRemover | null = null;

function addButtons() {
    if (muteButton || !settings.showButtons) return;
    muteButton = phoenix.ui.addAccountButton({
        icon: glyph(ICON_PATHS.mic, true),
        label: "Fake mute",
        priority: 1,
        onPress() { settings.fakeMute = !settings.fakeMute; onModeChange(); }
    });
    deafButton = phoenix.ui.addAccountButton({
        icon: glyph(ICON_PATHS.headphones, true),
        label: "Fake deafen",
        priority: 0,
        onPress() { settings.fakeDeafen = !settings.fakeDeafen; onModeChange(); }
    });
    updateButtons();
}

function removeButtons() {
    muteButton?.();
    deafButton?.();
    muteButton = deafButton = null;
}

function updateButtons() {
    muteButton?.update({
        label: settings.fakeMute ? "Fake mute is on" : "Fake mute",
        tint: settings.fakeMute ? TINT_DANGER : null
    });
    deafButton?.update({
        label: settings.fakeDeafen ? "Fake deafen is on" : "Fake deafen",
        tint: settings.fakeDeafen ? TINT_DANGER : null
    });
}

addButtons();

phoenix.onUnload(() => {
    cancelHeal?.();
    // The hook is gone now: send the real state again so nobody keeps seeing a fake one
    if (settings.fakeMute || settings.fakeDeafen) resendVoiceState();
});
