/*
 * Presence – window, settings panel & title bar button
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ui.css";

import { classNameFactory } from "@api/Styles";
import ErrorBoundary from "@components/ErrorBoundary";
import { chooseFile } from "@utils/web";
import { findComponentByCodeLazy } from "@webpack";
import { showToast, useEffect, useState } from "@webpack/common";

import { Avatar, Badge, Button, confirm, Field, Icon, ICONS, Note, openWindow, Section, Segmented, Select, Sheet, strokeIcon, TextField, ToggleRow, useListener } from "../_ui";
import { ActivityKind, activePreset, DEFAULT_APP_ID, getPresets, getSince, pictureUrls, isLive, KINDS, listeners, liveError, Native, newPreset, Preset, savePresets, settings, TimestampMode, updatePreset } from "./index";

const cl = classNameFactory("vc-presence-");
const HeaderBarIcon = findComponentByCodeLazy(".HEADER_BAR_BADGE_BOTTOM,", 'position:"bottom"');
// Lucide sparkles
const SPARK = strokeIcon("M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z", "M20 3v4", "M22 5h-4", "M4 17v2", "M5 18H3");
const HEADER = { title: "Presence", icon: SPARK, iconColor: "purple" } as const;

type Tab = "text" | "pictures" | "more";
const TABS: { value: Tab; label: string; }[] = [{ value: "text", label: "Text" }, { value: "pictures", label: "Pictures" }, { value: "more", label: "More" }];

const TIMESTAMPS: { value: TimestampMode; label: string; }[] = [
    { value: "none", label: "No time" },
    { value: "on", label: "Since turned on" },
    { value: "day", label: "Since midnight" },
    { value: "custom", label: "Own start / end" }
];

const kindLabel = (k: ActivityKind) => KINDS.find(x => x.value === k)?.label ?? "Playing";

function fileToBase64(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

type PicState = { url?: string; state: "none" | "loading" | "ok" | "broken"; };

/** Resolves a picture link or asset key the way Discord shows it; "broken" when the picture is gone. */
function usePicture(appId: string, image: string): PicState {
    const [pic, setPic] = useState<PicState>({ state: image.trim() ? "loading" : "none" });
    useEffect(() => {
        if (!image.trim()) { setPic({ state: "none" }); return; }
        let alive = true;
        setPic(p => ({ ...p, state: "loading" }));
        const t = setTimeout(() => {
            void pictureUrls(appId, image).then(async urls => {
                for (const url of urls) {
                    const ok = await new Promise<boolean>(resolve => {
                        const img = new Image();
                        img.onload = () => resolve(true);
                        img.onerror = () => resolve(false);
                        img.src = url;
                    });
                    if (!alive) return;
                    if (ok) return setPic({ url, state: "ok" });
                }
                if (alive) setPic({ state: "broken" });
            });
        }, 400);
        return () => { alive = false; clearTimeout(t); };
    }, [appId, image]);
    return pic;
}

/** Link field with an upload button: a picked picture is uploaded and its link filled in. */
function PictureField({ label, value, appId, onChange }: { label: string; value: string; appId: string; onChange(v: string): void; }) {
    const [busy, setBusy] = useState(false);
    const pic = usePicture(appId, value);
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
        <Field label={label} hint={pic.state === "broken" ? "This picture can't be loaded – it may be deleted. Upload it again." : undefined}>
            <div className={cl("picture")}>
                <Avatar src={pic.url} fallback={ICONS.image} size={36} square />
                <TextField value={value} placeholder="Link or asset key" onChange={onChange} />
                <Button small variant="gray" disabled={busy} onClick={() => void pick()}>{busy ? "…" : "Upload"}</Button>
            </div>
        </Field>
    );
}

function Editor({ preset, tab }: { preset: Preset; tab: Tab; }) {
    const set = (patch: Partial<Preset>) => updatePreset(preset.id, patch);
    const text = (key: keyof Preset, placeholder: string, max = 128) =>
        <TextField value={preset[key]} placeholder={placeholder} maxLength={max} onChange={v => set({ [key]: v })} />;

    if (tab === "text") return (
        <div className={cl("form")}>
            <div className={cl("pair")}>
                <Field label="Kind"><Select<ActivityKind> value={preset.kind} options={KINDS} onChange={v => set({ kind: v })} /></Field>
                <Field label="Name">{text("name", `${kindLabel(preset.kind)} …`)}</Field>
            </div>
            <Field label="First line">{text("details", "e.g. Survival on Hypixel")}</Field>
            <Field label="Second line">{text("state", "e.g. In a party")}</Field>
            {preset.kind === "1" && <Field label="Stream link" hint="Twitch or YouTube – Discord adds a Watch button.">{text("url", "https://twitch.tv/…", 256)}</Field>}
            <Field label="Timer"><Select<TimestampMode> value={preset.timestamps} options={TIMESTAMPS} onChange={v => set({ timestamps: v })} /></Field>
            {preset.timestamps === "custom" && (
                <div className={cl("pair")}>
                    <Field label="Start"><input type="datetime-local" className="vc-ui-field" value={preset.start} onChange={e => set({ start: e.currentTarget.value })} /></Field>
                    <Field label="End" hint="With an end Discord counts down."><input type="datetime-local" className="vc-ui-field" value={preset.end} onChange={e => set({ end: e.currentTarget.value })} /></Field>
                </div>
            )}
        </div>
    );

    if (tab === "pictures") return (
        <div className={cl("form")}>
            <PictureField label="Large picture" value={preset.largeImage} appId={preset.appId} onChange={v => set({ largeImage: v })} />
            <Field label="Large picture text">{text("largeText", "Shown when hovering")}</Field>
            <PictureField label="Small picture" value={preset.smallImage} appId={preset.appId} onChange={v => set({ smallImage: v })} />
            <Field label="Small picture text">{text("smallText", "Shown when hovering")}</Field>
            <p className={cl("hint")}>A link to a picture, or an asset key of your own Discord application. Uploads go to Catbox and stay online – only the picture is sent.</p>
        </div>
    );

    return (
        <div className={cl("form")}>
            <div className={cl("pair")}>
                <Field label="Button 1">{text("button1", "Label", 32)}</Field>
                <Field label="Link">{text("button1Url", "https://…", 512)}</Field>
            </div>
            <div className={cl("pair")}>
                <Field label="Button 2">{text("button2", "Label", 32)}</Field>
                <Field label="Link">{text("button2Url", "https://…", 512)}</Field>
            </div>
            <div className={cl("pair")}>
                <Field label="Party size">{text("partySize", "e.g. 2", 6)}</Field>
                <Field label="Party max">{text("partyMax", "e.g. 4", 6)}</Field>
            </div>
            <Field label="Application ID (optional)">{text("appId", DEFAULT_APP_ID, 20)}</Field>
            <p className={cl("hint")}>You never see your own buttons – only others do. The application ID only matters for asset keys of your own Discord application.</p>
        </div>
    );
}

// ---------------------------------------------------------------- Preview

function useNow() {
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    return now;
}

const clock = (ms: number) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = t % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
};

const HEADS: Record<ActivityKind, string> = { 0: "Playing", 1: "Live on", 2: "Listening to", 3: "Watching", 5: "Competing in" };

/** Discord's activity card as others see it on your profile, rebuilt from the preset. */
function Preview({ preset, live }: { preset: Preset; live: boolean; }) {
    const now = useNow();
    const name = preset.name.trim() || "Unnamed";
    const large = usePicture(preset.appId, preset.largeImage).url;
    const small = usePicture(preset.appId, preset.smallImage).url;
    const localTime = (v: string) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : undefined; };

    let start: number | undefined, end: number | undefined;
    if (preset.timestamps === "on") start = live ? getSince() : now;
    else if (preset.timestamps === "day") start = new Date(now).setHours(0, 0, 0, 0);
    else if (preset.timestamps === "custom") { start = localTime(preset.start); end = localTime(preset.end); }

    const size = Number(preset.partySize), max = Number(preset.partyMax);
    const party = size > 0 && max >= size ? ` (${Math.floor(size)} of ${Math.floor(max)})` : "";
    const buttons = [preset.button1, preset.button2].map(b => b.trim()).filter(Boolean).slice(0, 2);
    const streamUrl = preset.kind === "1" && /twitch\.tv|youtu/i.test(preset.url);
    const showBar = !!(start && end && end > start);

    return (
        <aside className={cl("preview")}>
            <span className={cl("preview-label")}>Preview</span>
            <div className={cl("card")}>
                <div className={cl("card-head")}>
                    {preset.kind === "1" ? `Live on ${/youtu/i.test(preset.url) ? "YouTube" : "Twitch"}` : `${HEADS[preset.kind]} ${preset.kind === "0" || preset.kind === "5" ? "" : name}`.trim()}
                </div>
                <div className={cl("card-body")}>
                    <div className={cl("card-art")}>
                        {large
                            ? <img src={large} alt="" draggable={false} />
                            : <span className={cl("card-art-empty")}><Icon path={ICONS.image} size={28} /></span>}
                        {small && <img className={cl("card-small")} src={small} alt="" draggable={false} />}
                    </div>
                    <div className={cl("card-text")}>
                        <span className={cl("card-name")}>{name}</span>
                        {preset.details.trim() && <span>{preset.details.trim()}</span>}
                        {(preset.state.trim() || party) && <span>{preset.state.trim()}{party}</span>}
                        {start && !showBar && <span className={cl("card-time")}>{end ? `${clock(end - now)} left` : `${clock(now - start)} elapsed`}</span>}
                        {!start && end && <span className={cl("card-time")}>{clock(end - now)} left</span>}
                    </div>
                </div>
                {showBar && (
                    <div className={cl("card-bar")}>
                        <div className={cl("card-track")}><div className={cl("card-fill")} style={{ width: `${Math.min(100, Math.max(0, (now - start!) / (end! - start!) * 100))}%` }} /></div>
                        <div className={cl("card-times")}><span>{clock(Math.min(now, end!) - start!)}</span><span>{clock(end! - start!)}</span></div>
                    </div>
                )}
                {(buttons.length > 0 || streamUrl) && (
                    <div className={cl("card-buttons")}>
                        {streamUrl && <span className={cl("card-button")}>Watch</span>}
                        {buttons.map((b, i) => <span key={i} className={cl("card-button")}>{b}</span>)}
                    </div>
                )}
            </div>
            <span className={cl("preview-note")}>{live ? "This is what others see right now." : "Not live – click \u201cUse this preset\u201d and turn it on."}</span>
        </aside>
    );
}

function ChipPicture({ preset }: { preset: Preset; }) {
    return <Avatar src={usePicture(preset.appId, preset.largeImage).url} fallback={SPARK} size={20} square />;
}

function Window({ close }: { close(): void; }) {
    const s = settings.use(["show", "activeId", "presets"]);
    useListener(listeners);
    const presets = getPresets();
    const active = activePreset();
    const [editId, setEditId] = useState(active?.id ?? presets[0]?.id ?? "");
    const [tab, setTab] = useState<Tab>("text");
    const editing = presets.find(p => p.id === editId) ?? presets[0];
    const live = isLive();

    const add = () => {
        const p = newPreset({ name: `Preset ${presets.length + 1}` });
        savePresets([...presets, p]);
        setEditId(p.id);
        setTab("text");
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

    const subtitle = !s.show ? "Off" : liveError ? liveError : active ? `Live: ${kindLabel(active.kind)} ${active.name || "…"}` : "Pick a preset";
    const isActive = editing?.id === s.activeId;

    return (
        <Sheet
            onClose={close}
            height="min(620px, 85vh)"
            header={{ ...HEADER, subtitle, live, actions: <Button small variant={s.show ? "tinted" : "gray"} color={s.show ? "green" : "gray"} onClick={() => { settings.store.show = !s.show; }}>{s.show ? "On" : "Off"}</Button> }}
            top={
                <div className={cl("top")}>
                    <div className={cl("chips")}>
                        {presets.map(p => (
                            <button key={p.id} type="button" className={cl("chip", p.id === editing?.id && "chip-on")} onClick={() => setEditId(p.id)}>
                                <ChipPicture preset={p} />
                                <span>{p.name || "Unnamed"}</span>
                                {p.id === s.activeId && <Badge color={live ? "green" : "gray"} solid={live}>{live ? "LIVE" : "USED"}</Badge>}
                            </button>
                        ))}
                        <button type="button" className={cl("chip")} onClick={add} title="New preset"><Icon path={ICONS.plus} size={14} /></button>
                    </div>
                    <Segmented<Tab> small value={tab} options={TABS} onChange={setTab} />
                </div>
            }
            footer={editing && (
                <div className={cl("foot")}>
                    <Button small variant="gray" icon={ICONS.copy} onClick={() => duplicate(editing)}>Duplicate</Button>
                    <Button small variant="gray" icon={ICONS.trash} onClick={() => void remove(editing)}>Delete</Button>
                    <span className={cl("grow")} />
                    {!isActive && <Button small onClick={() => { settings.store.activeId = editing.id; }}>Use this preset</Button>}
                </div>
            )}
        >
            {editing && (
                <div className={cl("split")}>
                    <Editor key={editing.id} preset={editing} tab={tab} />
                    <Preview preset={editing} live={live && isActive} />
                </div>
            )}
        </Sheet>
    );
}

export function openPresenceWindow() {
    openWindow(close => <Window close={close} />, { size: "large" });
}

// ---------------------------------------------------------------- Settings

function Panel() {
    const s = settings.use(["show", "activeId"]);
    useListener(listeners);
    const active = activePreset();
    const live = isLive();
    return (
        <Sheet embedded header={{ ...HEADER, subtitle: !s.show ? "Off" : live ? `Live: ${kindLabel(active!.kind)} ${active!.name}` : liveError || "Pick a preset", live, actions: <Button icon={SPARK} onClick={openPresenceWindow}>Open</Button> }}>
            <Section>
                <ToggleRow icon={SPARK} color="purple" title="Show my activity" subtitle="The title bar button opens the editor." checked={s.show} onChange={v => { settings.store.show = v; }} />
            </Section>
            <Note>Everything stays on this PC. Others need activity sharing turned on in your Discord settings (Activity Privacy) to see it.</Note>
        </Sheet>
    );
}

export const SettingsPanel = ErrorBoundary.wrap(Panel, { noop: true });

// ---------------------------------------------------------------- Title bar

export function renderTitleBarButton() {
    return (
        <ErrorBoundary key="vc-presence-titlebar" noop>
            <HeaderBarIcon className={cl("btn-titlebar")} onClick={openPresenceWindow} tooltip="Presence"
                icon={() => <Icon path={SPARK} size={20} className="vc-ui-tb-icon" />} />
        </ErrorBoundary>
    );
}
