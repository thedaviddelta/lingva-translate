import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from "react";
import { localGetItem, localSetItem } from "@utils/storage";
import fr from "./fr.json";
import en from "./en.json";
import de from "./de.json";
import es from "./es.json";
import it from "./it.json";
import pt from "./pt.json";
import zh from "./zh.json";
import ja from "./ja.json";
import ko from "./ko.json";

export const languages = {
    de: "Deutsch", en: "English", zh: "简体中文", ko: "한국어", es: "Español",
    fr: "Français", it: "Italiano", ja: "日本語", pt: "Português"
};
export type Locale = keyof typeof languages;
export const catalogs = { de, en, zh, ko, es, fr, it, ja, pt };
const storageKey = "lingva.ui.language";
const valid = (value: string | null): value is Locale =>
    !!value && Object.prototype.hasOwnProperty.call(languages, value);

function translations(locale: Locale, mounted = true) {
    const messages: Record<string, string> = catalogs[locale];
    const names = new Intl.DisplayNames([locale], { type: "language" });
    function t(key: string) {
        return typeof messages[key] === "string" ? messages[key] : key;
    }
    function language(code: string, fallback = code) {
        if (code === "auto") return t("Détection");
        // Node and browsers can ship different language names in their ICU data.
        if (!mounted) return fallback;
        try { return names.of(code.replace(/_/g, "-")) || fallback; }
        catch { return fallback; }
    }
    function error(message: string) {
        if (message.startsWith("EPUB invalide ou non pris en charge · "))
            return message.split(" · ").map((part, i) => {
                if (!i) return t(part + " ·").replace(/ ·$/, "");
                if (part === "balisage modifié") return t("· " + part).replace(/^· /, "");
                return t(part);
            }).join(" · ");
        if (message.startsWith("Échec de l’opération sur "))
            return t("Échec de l’opération sur") + " " + message.split(" ")[3].replace(/\.$/, "") +
                t(". Vérifiez le réseau, le disque et les langues requises.");
        const status = message.match(/^Google refuse ou limite les requêtes \((\d+)\)/);
        if (status) return t("Google refuse ou limite les requêtes (") + status[1] +
            t("). Réessayez plus tard ou sélectionnez LibreTranslate.");
        const audio = message.match(/^Audio limité à (\d+) Mio/);
        if (audio) return t("Audio limité à 20 Mio.").replace("20", audio[1]);
        const size = message.match(/^Texte vide, binaire ou supérieur à (\d+) Mio/);
        if (size) return [t("Texte vide, binaire ou supérieur à"), size[1], t("Mio")].join(" ");
        return t(message);
    }
    return { locale, t, language, error };
}

const Context = createContext({ ...translations("en"), change: (_: string) => {} });
export const useUI = () => useContext(Context);

export function InterfaceLanguage({ children }: PropsWithChildren) {
    const [locale, setLocale] = useState<Locale>("en");
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        setMounted(true);
        const saved = localGetItem(storageKey);
        if (valid(saved)) setLocale(saved);
    }, []);
    useEffect(() => { document.documentElement.lang = locale === "zh" ? "zh-Hans" : locale; }, [locale]);
    const value = useMemo(() => ({
        ...translations(locale, mounted),
        change(next: string) {
            if (!valid(next)) return;
            localSetItem(storageKey, next);
            setLocale(next);
        }
    }), [locale, mounted]);
    return <Context.Provider value={value}>{children}</Context.Provider>;
}
