/*
 * _ui – Rules of Vencord that need Discord's real class names.
 * Vencord writes them as `[class*="a"] [class*="b"]`. With such a rule every class change anywhere makes the browser
 * restyle all elements below it (measured in a call: 100 ms and more each time). With the real class of the outer
 * element only changes to that class count. build.mjs removes the originals from Vencord's stylesheets.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPluginEnabled } from "@api/PluginManager";
import { classNameToSelector } from "@utils/css";
import { filters, mapMangledCssClasses, waitFor } from "@webpack";

/** `$` = the outer class. `plugin`: only while that Vencord plugin is on (its own stylesheet had the rule). */
const RULES: { name: string; plugin: string; css: string; }[] = [
    {
        name: "buttonsInner", plugin: "MessageLogger",
        css: ".messagelogger-deleted $ [role=\"button\"]:not([aria-label=\"Clear history\"]), .messagelogger-deleted $ [class*=\"separator\"] { display: none; }"
    },
    { name: "panels", plugin: "CallTimer", css: "$ [class*=\"inner\"] { height: fit-content !important; }" },
    { name: "withDisplayNameStyles", plugin: "MemberListDecoratorsAPI", css: "$ [class^=\"name\"] { flex: initial; }" }
];

let style: HTMLStyleElement | null = null;

/** Several of Discord's modules can have a class with this name, some load later – so keep looking after each one */
function collect({ name, plugin, css }: typeof RULES[number], seen = new Set<string>()) {
    const hasClass = filters.byClassNames(name);
    const classOf = (m: any) => mapMangledCssClasses(m, [name])[name];
    waitFor(m => hasClass(m) && !seen.has(classOf(m)), m => {
        const className = classOf(m);
        seen.add(className);
        if (isPluginEnabled(plugin)) {
            style ??= document.head.appendChild(Object.assign(document.createElement("style"), { id: "vc-ui-discord-classes" }));
            style.append(css.replaceAll("$", classNameToSelector(className)) + "\n");
        }
        collect({ name, plugin, css }, seen);
    }, { isIndirect: true });
}

RULES.forEach(r => collect(r));
