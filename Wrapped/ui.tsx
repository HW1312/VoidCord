/*
 * Wrapped – dashboard window, settings panel & title bar button
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ui.css";

import { classNameFactory } from "@api/Styles";
import ErrorBoundary from "@components/ErrorBoundary";
import { saveFile } from "@utils/web";
import { findComponentByCodeLazy } from "@webpack";
import { GuildStore, IconUtils, showToast, useEffect, useMemo, UserStore, useState } from "@webpack/common";

import { Avatar, Button, confirm, Empty, Icon, ICONS as UI, openWindow, Row, Section, Segmented, Select, Sheet, Stats, strokeIcon, ToggleRow } from "../_ui";
import { cancelBackfill, clearAllTime, getBackfill, onBackfillChange, runBackfill } from "./backfill";
import { settings } from "./index";
import { aggregate, combine, fmtDuration, fmtHours, fmtNum, Period, PERIODS, top } from "./stats";
import { exportJson, flushStats, getStats, isLoaded, onStatsChange, resetStats } from "./store";
import { userName } from "./tracker";

const cl = classNameFactory("vc-wrapped-");
const HeaderBarIcon = findComponentByCodeLazy(".HEADER_BAR_BADGE_BOTTOM,", 'position:"bottom"');

const ICONS = {
    chart: strokeIcon("M3 3v16a2 2 0 0 0 2 2h16", "M18 17V9", "M13 17V5", "M8 17v-3"),
    voice: strokeIcon("M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"),
    message: strokeIcon("M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"),
    game: strokeIcon("M6 11h4", "M8 9v4", "M15 12h.01", "M18 10h.01", "M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z")
};

// ---------------------------------------------------------------- Hooks & labels

function useStats() {
    const [version, setVersion] = useState(0);
    useEffect(() => onStatsChange(() => setVersion(v => v + 1)), []);
    return { stats: getStats(), version };
}

function useBackfill() {
    const [, setTick] = useState(0);
    useEffect(() => onBackfillChange(() => setTick(t => t + 1)), []);
    return getBackfill();
}

const cachedName = (id: string) => getStats().names[id];
const userLabel = (id: string) => userName(UserStore.getUser(id)) ?? cachedName(id) ?? "Unknown user";
const placeLabel = (id: string) => id === "@me" ? "Direct messages" : GuildStore.getGuild(id)?.name ?? cachedName(id) ?? "Unknown server";
const dateLong = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function UserPic({ id }: { id: string; }) {
    const user = UserStore.getUser(id);
    let src: string | undefined;
    try { src = user ? user.getAvatarURL(undefined, 64, false) : IconUtils.getDefaultAvatarURL(id); } catch { /* ignore */ }
    return <Avatar src={src} />;
}

function PlacePic({ id }: { id: string; }) {
    const g = GuildStore.getGuild(id);
    let src: string | undefined;
    try { if (g?.icon) src = IconUtils.getGuildIconURL({ id, icon: g.icon, size: 64 }); } catch { /* ignore */ }
    return <Avatar src={src} fallback={id === "@me" ? ICONS.message : undefined} square />;
}

/** One plain list: picture, name, value on the right. */
function List({ title, items, empty }: { title: string; items: { id: string; pic: React.ReactNode; name: string; sub?: string; value: string; }[]; empty: string; }) {
    return (
        <Section title={title}>
            {items.map(i => <Row key={i.id} leading={i.pic} title={i.name} subtitle={i.sub} trailing={<span className={cl("value")}>{i.value}</span>} />)}
            {!items.length && <Row dim title={<span className={cl("empty")}>{empty}</span>} />}
        </Section>
    );
}

// ---------------------------------------------------------------- Dashboard

function Dashboard({ period }: { period: Period; }) {
    const { version } = useStats();
    const agg = useMemo(() => aggregate(period), [period, version]);
    const games = top(agg.games, 5);
    const people = top(agg.voiceWith, 5);
    const dms = combine(agg.dmSent, agg.dmReceived, 5);
    const places = combine(agg.msgPlaces, agg.voicePlaces, 5);
    const hasData = agg.messages + agg.voice + agg.active > 0;
    const hours = (v: string) => <>{v}<span className={cl("unit")}>h</span></>;

    if (!isLoaded()) return <Empty icon={ICONS.chart} title="Loading…" />;
    if (!hasData) return <Empty icon={ICONS.chart} title="Nothing tracked in this period yet" hint="Stats are collected while Discord is open – check back in a few days." />;

    return (
        <>
            <Stats items={[
                { value: hours(fmtHours(agg.voice)), label: "in voice", color: "green" },
                { value: fmtNum(agg.messages), label: "messages sent", color: "blue" },
                { value: hours(fmtHours(agg.active)), label: "active on Discord", color: "orange" },
                { value: <span className={cl("game")}>{games[0]?.[0] ?? "–"}</span>, label: games[0] ? `top game · ${fmtDuration(games[0][1])}` : "no games tracked", color: "pink", title: games[0]?.[0] }
            ]} />
            <List title="People in voice" empty="No voice time with others yet."
                items={people.map(([id, secs]) => ({ id, pic: <UserPic id={id} />, name: userLabel(id), value: fmtDuration(secs) }))} />
            <List title="DMs" empty="No DMs yet."
                items={dms.map(d => ({ id: d.id, pic: <UserPic id={d.id} />, name: userLabel(d.id), sub: `${fmtNum(d.a)} sent · ${fmtNum(d.b)} received`, value: fmtNum(d.a + d.b) }))} />
            <List title="Servers" empty="No server activity yet."
                items={places.map(p => ({ id: p.id, pic: <PlacePic id={p.id} />, name: placeLabel(p.id), sub: p.b ? `${fmtDuration(p.b)} in voice` : undefined, value: `${fmtNum(p.a)} msgs` }))} />
            <List title="Games" empty="No games tracked yet."
                items={games.map(([name, secs]) => ({ id: name, pic: <Avatar fallback={ICONS.game} square />, name, value: fmtDuration(secs) }))} />
        </>
    );
}

function WrappedWindow({ close }: { close(): void; }) {
    const { stats } = useStats();
    const [period, setPeriod] = useState<Period>("30");
    return (
        <Sheet
            onClose={close}
            height="min(720px, 85vh)"
            header={{ title: "Wrapped", subtitle: `Since ${dateLong(stats.since)} · stored only on this device`, icon: ICONS.chart, iconColor: "purple" }}
            top={<Segmented<Period> value={period} options={PERIODS.map(p => ({ value: p.id, label: p.label }))} onChange={setPeriod} />}
        >
            <ErrorBoundary noop>
                <Dashboard period={period} />
            </ErrorBoundary>
        </Sheet>
    );
}

export function openWrappedModal() {
    void flushStats();
    openWindow(close => <WrappedWindow close={close} />, { size: "medium" });
}

// ---------------------------------------------------------------- Settings

function exportData() {
    const json = exportJson(getBackfill().result);
    const filename = `wrapped-${new Date().toISOString().slice(0, 10)}.json`;
    const data = new TextEncoder().encode(json);
    if (IS_DISCORD_DESKTOP) DiscordNative.fileManager.saveWithDialog(data, filename);
    else saveFile(new File([data], filename, { type: "application/json" }));
}

async function confirmReset() {
    const ok = await confirm({ title: "Reset Wrapped?", body: "All tracked statistics and the all-time count will be deleted.", confirmText: "Reset", destructive: true, icon: UI.trash, iconColor: "red" });
    if (!ok) return;
    Promise.all([resetStats(), clearAllTime()])
        .then(() => showToast({ text: "Wrapped was reset", variant: "success" }))
        .catch(() => showToast({ text: "Reset failed", variant: "critical" }));
}

/** All-time message count from Discord's search, as one row. */
function AllTimeRow() {
    const bf = useBackfill();
    const data = bf.result;
    const total = data ? data.guilds.reduce((a, g) => a + g.mine, 0) + data.dms.reduce((a, d) => a + d.mine, 0) : 0;
    const subtitle = bf.running ? `${bf.done} / ${bf.total}${bf.waiting ? ` · waiting ${bf.waiting}s` : ""}`
        : bf.error ? bf.error
            : data ? `${fmtNum(total)} messages · counted ${dateLong(data.at)}`
                : "Counts every message you ever sent, slowly, via Discord's search.";
    return (
        <Row title="All-time messages" subtitle={subtitle}
            trailing={bf.running
                ? <Button small variant="gray" onClick={cancelBackfill}>Stop</Button>
                : <Button small variant="gray" onClick={() => void runBackfill()}>{data ? "Count again" : "Count"}</Button>} />
    );
}

const TOGGLES = [
    { key: "trackMessages", label: "Messages", icon: ICONS.message, color: "blue" },
    { key: "trackVoice", label: "Voice time", icon: ICONS.voice, color: "green" },
    { key: "trackActive", label: "Active time", icon: UI.clock, color: "orange" },
    { key: "trackGames", label: "Games", icon: ICONS.game, color: "pink" }
] as const;

function Panel() {
    const s = settings.use(["trackMessages", "trackVoice", "trackActive", "trackGames", "idleMinutes"]);
    return (
        <Sheet
            embedded
            header={{ title: "Wrapped", subtitle: "Your Discord stats, stored only on this device", icon: ICONS.chart, iconColor: "purple", actions: <Button icon={ICONS.chart} onClick={openWrappedModal}>Open</Button> }}
        >
            <Section title="Track">
                {TOGGLES.map(t => <ToggleRow key={t.key} icon={t.icon} color={t.color} title={t.label} checked={s[t.key]} onChange={v => settings.store[t.key] = v} />)}
                <Row title="Idle after" subtitle="Active time stops counting without input."
                    trailing={<Select<number> value={s.idleMinutes} options={[2, 5, 10, 15, 30].map(m => ({ value: m, label: `${m} min` }))} onChange={v => settings.store.idleMinutes = v} />} />
            </Section>
            <Section title="Data">
                <AllTimeRow />
                <Row title="Export or reset" trailing={
                    <div className={cl("buttons")}>
                        <Button small variant="gray" icon={UI.download} onClick={exportData}>Export</Button>
                        <Button small variant="destructive" icon={UI.trash} onClick={confirmReset}>Reset</Button>
                    </div>
                } />
            </Section>
        </Sheet>
    );
}

export const SettingsPanel = ErrorBoundary.wrap(Panel, { noop: true });

// ---------------------------------------------------------------- Title bar

export function renderTitleBarButton() {
    return (
        <ErrorBoundary key="vc-wrapped-titlebar" noop>
            <HeaderBarIcon className={cl("btn-titlebar")} onClick={openWrappedModal} tooltip="Wrapped"
                icon={() => <Icon path={ICONS.chart} size={20} className="vc-ui-tb-icon" />} />
        </ErrorBoundary>
    );
}
