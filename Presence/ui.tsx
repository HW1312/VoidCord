/*
 * Presence – settings panel
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ui.css";

import { classNameFactory } from "@api/Styles";
import ErrorBoundary from "@components/ErrorBoundary";
import { chooseFile } from "@utils/web";
import { showToast, useState } from "@webpack/common";

import { Avatar, Badge, Button, confirm, Field, ICONS, Note, Row, Section, Select, Sheet, strokeIcon, TextField, ToggleRow, useListener } from "../_ui";
import { ActivityKind, activePreset, DEFAULT_APP_ID, getPresets, isLive, KINDS, listeners, liveError, Native, newPreset, Preset, savePresets, settings, TimestampMode, updatePreset } from "./index";

const cl = classNameFactory("vc-presence-");
// Lucide sparkles
const SPARK = strokeIcon("M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z", "M20 3v4", "M22 5h-4", "M4 17v2", "M5 18H3");
const HEADER = { title: "Presence", icon: SPARK, iconColor: "purple" } as const;

const TIMESTAMPS: { value: TimestampMode; label: string; }[] = [
    { value: "none", label: "No time" },
    { value: "on", label: "Since turned on" },
    { value: "day", label: "Since midnight" },
    { value: "custom", label: "Own start / end" }
];

const kindLabel = (k: ActivityKind) => KINDS.find(x => x.value === k)?.label ?? "Playing";
const isHttp = (v: string) => /^https?:\/\//i.test(v.trim());

function fileToBase64(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

/** Text field with an upload button next to it: a picked picture is uploaded and its link filled in. */
function PictureField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void; }) {
    const [busy, setBusy] = useState(false);
    const pick = async () => {
        const file = await chooseFile("image/*");
        if (!file) return;
        if (file.size > 8_000_000) return showToast({ text: "Picture is bigger than 8 MB", variant: "critical" });
        setBusy(true);
        try {
            const url = await Native.uploadImage(await fileToBase64(file));
            if (url) onChange(url);
            else showToast({ text: "Upload failed – try again later", variant: "critical" });
        } catch { showToast({ text: "Upload failed – restart Discord fully (quit it from the tray)", variant: "critical" }); }
        finally { setBusy(false); }
    };
    return (
        <Field label={label} hint="A link to a picture, or an asset key of your own Discord application.">
            <div className={cl("picture")}>
                <Avatar src={isHttp(value) ? value.trim() : undefined} fallback={ICONS.image} size={36} square />
                <TextField value={value} placeholder="https://… or asset key" onChange={onChange} />
                <Button small variant="gray" disabled={busy} onClick={() => void pick()}>{busy ? "Uploading…" : "Upload"}</Button>
            </div>
        </Field>
    );
}

function Editor({ preset }: { preset: Preset; }) {
    const set = (patch: Partial<Preset>) => updatePreset(preset.id, patch);
    const text = (key: keyof Preset, placeholder: string, max = 128) =>
        <TextField value={preset[key]} placeholder={placeholder} maxLength={max} onChange={v => set({ [key]: v })} />;

    return (
        <>
            <Section title="Activity">
                <Field label="Kind">
                    <Select<ActivityKind> value={preset.kind} options={KINDS} onChange={v => set({ kind: v })} />
                </Field>
                <Field label="Name" hint={`Shown as "${kindLabel(preset.kind)} …" on your profile.`}>{text("name", "e.g. Minecraft")}</Field>
                <Field label="First line">{text("details", "Details, e.g. Survival on Hypixel")}</Field>
                <Field label="Second line">{text("state", "State, e.g. In a party")}</Field>
                {preset.kind === "1" && <Field label="Stream link" hint="Twitch or YouTube. Discord shows a Watch button for it.">{text("url", "https://twitch.tv/…", 256)}</Field>}
            </Section>

            <Section title="Pictures">
                <PictureField label="Large picture" value={preset.largeImage} onChange={v => set({ largeImage: v })} />
                <Field label="Large picture text">{text("largeText", "Shown when hovering the picture")}</Field>
                <PictureField label="Small picture" value={preset.smallImage} onChange={v => set({ smallImage: v })} />
                <Field label="Small picture text">{text("smallText", "Shown when hovering the small picture")}</Field>
            </Section>

            <Section title="Time">
                <Field label="Timer">
                    <Select<TimestampMode> value={preset.timestamps} options={TIMESTAMPS} onChange={v => set({ timestamps: v })} />
                </Field>
                {preset.timestamps === "custom" && (
                    <div className={cl("pair")}>
                        <Field label="Start"><input type="datetime-local" className="vc-ui-field" value={preset.start} onChange={e => set({ start: e.currentTarget.value })} /></Field>
                        <Field label="End" hint="With an end, Discord shows a countdown."><input type="datetime-local" className="vc-ui-field" value={preset.end} onChange={e => set({ end: e.currentTarget.value })} /></Field>
                    </div>
                )}
            </Section>

            <Section title="Buttons" footer="Up to two buttons with links. You never see your own buttons – only others do.">
                <div className={cl("pair")}>
                    <Field label="Button 1">{text("button1", "Label", 32)}</Field>
                    <Field label="Link">{text("button1Url", "https://…", 512)}</Field>
                </div>
                <div className={cl("pair")}>
                    <Field label="Button 2">{text("button2", "Label", 32)}</Field>
                    <Field label="Link">{text("button2Url", "https://…", 512)}</Field>
                </div>
            </Section>

            <Section title="More" footer="The application ID only matters if you use asset keys of your own Discord application. Without one, Discord shows your pictures through its proxy.">
                <div className={cl("pair")}>
                    <Field label="Party size">{text("partySize", "e.g. 2", 6)}</Field>
                    <Field label="Party max">{text("partyMax", "e.g. 4", 6)}</Field>
                </div>
                <Field label="Application ID (optional)">{text("appId", DEFAULT_APP_ID, 20)}</Field>
            </Section>
        </>
    );
}

function Panel() {
    const s = settings.use(["enabled", "activeId", "presets"]);
    useListener(listeners);
    const presets = getPresets();
    const active = activePreset();
    const [editId, setEditId] = useState(active?.id ?? presets[0]?.id ?? "");
    const editing = presets.find(p => p.id === editId) ?? presets[0];
    const live = isLive();

    const add = () => {
        const p = newPreset({ name: `Preset ${presets.length + 1}` });
        savePresets([...presets, p]);
        setEditId(p.id);
    };
    const duplicate = (p: Preset) => {
        const copy = newPreset({ ...p, name: `${p.name} copy` });
        savePresets([...presets, copy]);
        setEditId(copy.id);
    };
    const remove = async (p: Preset) => {
        if (presets.length === 1) return showToast({ text: "Keep at least one preset", variant: "critical" });
        if (!await confirm({ title: `Delete "${p.name || "preset"}"?`, confirmText: "Delete", destructive: true, icon: ICONS.trash, iconColor: "red" })) return;
        const rest = presets.filter(x => x.id !== p.id);
        savePresets(rest);
        if (s.activeId === p.id) settings.store.activeId = rest[0].id;
        if (editId === p.id) setEditId(rest[0].id);
    };

    const subtitle = !s.enabled ? "Off – nothing is shown"
        : liveError ? liveError
            : active ? `Live: ${kindLabel(active.kind)} ${active.name || "…"}`
                : "Pick a preset to show";

    return (
        <Sheet embedded header={{ ...HEADER, subtitle, live }}>
            <Section title="Show">
                <ToggleRow icon={SPARK} color="purple" title="Show my activity" subtitle="Others see it on your profile and in the member list." checked={s.enabled}
                    onChange={v => { settings.store.enabled = v; }} />
            </Section>

            <Section title="Presets" right={<Button small variant="tinted" icon={ICONS.plus} onClick={add}>New</Button>}>
                {presets.map(p => (
                    <Row key={p.id}
                        leading={<Avatar src={isHttp(p.largeImage) ? p.largeImage.trim() : undefined} fallback={SPARK} size={32} square />}
                        title={<span className={cl("name")}>{p.name || "Unnamed"}{p.id === s.activeId && <Badge color={live ? "green" : "gray"} solid={live}>{live ? "LIVE" : "CHOSEN"}</Badge>}</span>}
                        subtitle={[kindLabel(p.kind), p.details, p.state].filter(Boolean).join(" · ")}
                        onClick={() => setEditId(p.id)}
                        className={p.id === editing?.id ? cl("editing") : undefined}
                        trailing={
                            <div className={cl("actions")}>
                                {p.id !== s.activeId && <Button small variant="tinted" onClick={e => { e.stopPropagation(); settings.store.activeId = p.id; }}>Use</Button>}
                                <Button small variant="gray" icon={ICONS.copy} onClick={e => { e.stopPropagation(); duplicate(p); }} />
                                <Button small variant="gray" icon={ICONS.trash} onClick={e => { e.stopPropagation(); void remove(p); }} />
                            </div>
                        }
                    />
                ))}
            </Section>

            {editing && <Editor key={editing.id} preset={editing} />}

            <Note>
                Everything stays on this PC. Uploaded pictures go to Litterbox (deleted after 72 h, Catbox while Litterbox is down) – only the picture, nothing else. Discord needs activity sharing turned on (Settings → Activity Privacy) for others to see it.
            </Note>
        </Sheet>
    );
}

export const SettingsPanel = ErrorBoundary.wrap(Panel, { noop: true });
