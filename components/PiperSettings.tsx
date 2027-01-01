import { fullSpeech } from "@utils/voice";
import { TransferPanel } from "./ResourceStats";
import { useEffect, useState } from "react";
import { Button, Select, Stack, Text, Wrap } from "@chakra-ui/react";
import { useUI } from "../locales";

type Voice = { name: string, lang: string, male: boolean, bundled: boolean, size: number, selected: boolean, installed: boolean, online: boolean };
export default function PiperSettings({ password }: { password: string }) {
    const { t, locale, language } = useUI();
    const phrases: Record<string, string> = {
        fr: "Bonjour et bienvenue dans Lingva.", en: "Hello and welcome to Lingva.",
        de: "Hallo und willkommen bei Lingva.", es: "Hola, te damos la bienvenida a Lingva.",
        pt: "Olá, boas-vindas ao Lingva.", it: "Ciao e benvenuto in Lingva.",
        ja: "こんにちは。Lingvaへようこそ。", zh: "你好，欢迎使用 Lingva。", ko: "안녕하세요. Lingva에 오신 것을 환영합니다."
    };
    const [previewLang, setPreviewLang] = useState("fr");
    const [sample, setSample] = useState("");
    useEffect(() => () => { if (sample) URL.revokeObjectURL(sample); }, [sample]);
    const [items, setItems] = useState<Voice[]>([]);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const shared = (name: string) => items.some(v => v.name !== name && v.name.split(":")[0] === name.split(":")[0]);
    const label = ({ name, male }: Voice) => {
        const gender = male ? t("Homme") : t("Femme");
        if (shared(name)) return gender;
        return gender + " · " + (name === "fr_FR-upmc-medium:1" ? "Pierre" : name.split("-")[1]);
    };
    async function change(action: string, name = "") {
        if (action === "remove" && !window.confirm(t("Supprimer") + " " +
            (shared(name) ? language(name.slice(0, 2)) + " · " + t("Femme") + " + " + t("Homme") : name.split(":")[0]) + " ?")) return;
        setBusy(true);
        setFailed(false);
        try {
            const response = await fetch("/api/voices", !password ? {} : { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, action, name }) });
            if (!response.ok) throw Error();
            setItems(await response.json());
            if (action !== "list") { setSample(""); setPreviewLang(name.slice(0, 2)); }
            if (action !== "list") window.dispatchEvent(new CustomEvent("lingva-voice", { detail: name.slice(0, 2) }));
        } catch { setFailed(true); }
        finally { setBusy(false); }
    }
    useEffect(() => { void change("list"); }, [password]);
    return <Stack spacing={3}>
        <Select value={previewLang} aria-label={t("Préécoute")} isDisabled={busy}
            onChange={event => { setPreviewLang(event.target.value); setSample(""); }}>
            {Object.keys(phrases).map(lang => <option key={lang} value={lang}>{language(lang)}</option>)}
        </Select>
        <Button isDisabled={busy} onClick={async () => {
            setBusy(true);
            setFailed(false);
            try {
                const clip = await fullSpeech(phrases[previewLang], previewLang, new AbortController().signal);
                setSample(URL.createObjectURL(clip));
            } catch { setFailed(true); }
            finally { setBusy(false); }
        }}>{t("Préécoute")} · {previewLang.toUpperCase()}</Button>
        {sample && <audio controls autoPlay src={sample} />}
        <Button data-tip="help.refresh" size="sm" isLoading={busy} onClick={() => change("list")}>Piper ↻</Button>
        {password && <TransferPanel password={password} endpoint="voices" active={!!busy} />}
        {failed && <Text role="alert">{t("Traitement impossible.")}</Text>}
        {Array.from(new Set(items.map(item => item.lang))).sort((a, b) =>
            language(a).localeCompare(language(b), locale)).map(lang =>
            <Stack key={lang} borderTopWidth="1px" pt={2}>
                <Text fontWeight="bold">{language(lang)}</Text>
                {password && <Select data-tip="help.voice" size="sm" aria-label={"Piper · " + language(lang)} isDisabled={busy || !items.some(v => v.lang === lang && v.installed)}
                    value={items.find(v => v.lang === lang && v.selected)?.name || ""}
                    onChange={event => change("select", event.target.value)}>
                    {!items.some(v => v.lang === lang && v.installed) && <option value="">{t("Aucune voix installée")}</option>}
                    {items.filter(v => v.lang === lang && v.installed).map(v =>
                        <option key={v.name} value={v.name}>{label(v)}</option>)}
                </Select>}
                {items.filter(item => item.lang === lang).map(item =>
                    <Wrap key={item.name} align="center" justify="space-between">
                        <Text fontSize="sm">{label(item)} · {(
                            item.size / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} {t("Mio")}</Text>
                        <Wrap align="center">
                            {item.selected && <Text fontSize="sm">✓ {t("Par défaut")}</Text>}
                            {password && !item.selected && <Button size="sm" colorScheme="lingva" variant="outline"
                                isDisabled={busy || (!item.installed && !item.online)}
                                onClick={() => change(item.installed ? "select" : "install", item.name)}>
                                {item.installed ? t("Utiliser") : t("Télécharger")}
                            </Button>}
                            {password && item.installed && !item.bundled && (!shared(item.name) || item === items.find(v => v.lang === lang)) &&
                                <Button size="sm" variant="outline" colorScheme="red" isDisabled={busy}
                                    onClick={() => change("remove", item.name)}>{t("Supprimer")}</Button>}
                        </Wrap>
                    </Wrap>)}
            </Stack>)}
    </Stack>;
}
