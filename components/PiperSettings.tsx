import { fullSpeech } from "@utils/voice";
import { speakers, speakerFor } from "@utils/speakers";
import { TransferPanel } from "./ResourceStats";
import { useEffect, useState } from "react";
import { Button, Select, Stack, Text, Wrap } from "@chakra-ui/react";
import { useUI } from "../locales";

type Voice = { name: string, lang: string, male: boolean, bundled: boolean, size: number, selected: boolean, installed: boolean, online: boolean };
export default function PiperSettings({ password }: { password: string }) {
    const { t, locale, language } = useUI();
    const [speaker, setSpeaker] = useState(() => speakerFor("fr") || "");
    const [installable, setInstallable] = useState(false);
    const [available, setAvailable] = useState(false);
    const phrases: Record<string, string> = {
        fr: "Bonjour et bienvenue dans Lingva.", en: "Hello and welcome to Lingva.",
        de: "Hallo und willkommen bei Lingva.", es: "Hola, te damos la bienvenida a Lingva.",
        pt: "Olá, boas-vindas ao Lingva.", it: "Ciao e benvenuto in Lingva.",
        ja: "こんにちは。Lingvaへようこそ。", zh: "你好，欢迎使用 Lingva。", ko: "안녕하세요. Lingva에 오신 것을 환영합니다."
    };
    const [previewLang, setPreviewLang] = useState("fr");
    const [sample, setSample] = useState("");
    useEffect(() => {
        fetch("/api/speech").then(r => r.json()).then(data => { setAvailable(!!data.qwen); setInstallable(!!data.installable); }).catch(() => {});
    }, []);
    useEffect(() => () => { if (sample) URL.revokeObjectURL(sample); }, [sample]);
    const [items, setItems] = useState<Voice[]>([]);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    async function manageQwen() {
        if (available && !confirm(t("Supprimer") + " Qwen3-TTS ?")) return;
        setBusy(true);
        setFailed(false);
        try {
            const response = await fetch("/api/whisper", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password, action: available ? "remove" : "install", name: "qwen-tts" }) });
            if (!response.ok) throw Error();
            const [item] = await response.json();
            setAvailable(item.installed);
            if (!item.installed && speaker) choose("");
        } catch { setFailed(true); }
        finally { setBusy(false); }
    }
    function choose(name: string) {
        localStorage.setItem("lingva.speaker", name);
        setSpeaker(name);
        setSample("");
        window.dispatchEvent(new CustomEvent("lingva-voice", { detail: "*" }));
    }
    async function change(action: string, name = "") {
        if (action === "remove" && !window.confirm(t("Supprimer") + " " + name.split(":")[0] +
            (name.includes(":") ? " · " + t("Voix partagées") + " (♀ + ♂)" : "") + " ?")) return;
        setBusy(true);
        setFailed(false);
        try {
            const response = await fetch("/api/voices", !password ? {} : { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, action, name }) });
            if (!response.ok) throw Error();
            setItems(await response.json());
            if (action !== "list") window.dispatchEvent(new CustomEvent("lingva-voice", { detail: name.slice(0, 2) }));
        } catch { setFailed(true); }
        finally { setBusy(false); }
    }
    useEffect(() => { void change("list"); }, [password]);
    return <Stack spacing={3}>
        {installable && password && <>
            <Button isDisabled={busy} onClick={manageQwen}>{t(available ? "Supprimer" : "Télécharger")} · Qwen3-TTS 0.6B · 2,33 Gio</Button>
            <TransferPanel password={password} endpoint="whisper" active={busy} />
        </>}
        <Select isDisabled={busy} aria-label={t("Moteur")} value={speaker ? "qwen" : "piper"} onChange={event => {
            choose(event.target.value === "qwen" ? speakers[0] : "");
        }}>
            <option value="piper">Piper</option>
            <option value="qwen" disabled={!available}>Qwen3-TTS{available ? "" : " · " + t("Indisponible")}</option>
        </Select>
        {speaker && <Select isDisabled={busy} aria-label={t("Voix")} value={speaker} onChange={event => choose(event.target.value)}>
            {speakers.map(name => <option key={name}>{name}</option>)}
        </Select>}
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
                <Text fontWeight="bold">{language(lang)}
                    {items.some(v => v.lang === lang && v.name.includes(":")) && " · " + t("Voix partagées")}
                </Text>
                {password && <Select data-tip="help.voice" size="sm" aria-label={"Piper · " + language(lang)} isDisabled={busy || !items.some(v => v.lang === lang && v.installed)}
                    value={items.find(v => v.lang === lang && v.selected)?.name || ""}
                    onChange={event => change("select", event.target.value)}>
                    {!items.some(v => v.lang === lang && v.installed) && <option value="">{t("Aucune voix installée")}</option>}
                    {items.filter(v => v.lang === lang && v.installed).map(v =>
                        <option key={v.name} value={v.name}>{v.name.split("-")[1]} · {v.male ? t("Homme") : t("Femme")}</option>)}
                </Select>}
                {items.filter(item => item.lang === lang).map(item =>
                    <Wrap key={item.name} align="center" justify="space-between">
                        <Text fontSize="sm">{item.male ? t("Homme") : t("Femme")} · {item.name.split("-")[1]} · {(
                            item.size / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} {t("Mio")}</Text>
                        <Wrap align="center">
                            {item.selected && <Text fontSize="sm">✓ {t("Par défaut")}</Text>}
                            {password && !item.selected && <Button size="sm" colorScheme="lingva" variant="outline"
                                isDisabled={busy || (!item.installed && !item.online)}
                                onClick={() => change(item.installed ? "select" : "install", item.name)}>
                                {item.installed ? t("Utiliser") : t("Télécharger")}
                            </Button>}
                            {password && item.installed && !item.bundled && (!item.name.includes(":") || item === items.find(v => v.lang === lang)) &&
                                <Button size="sm" variant="outline" colorScheme="red" isDisabled={busy}
                                    onClick={() => change("remove", item.name)}>{t("Supprimer")}</Button>}
                        </Wrap>
                    </Wrap>)}
            </Stack>)}
    </Stack>;
}
