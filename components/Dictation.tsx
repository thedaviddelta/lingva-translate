import { useUI } from "../locales";
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Flex, FormLabel, Grid, Input, Select, Text } from "@chakra-ui/react";
import { FaMicrophone, FaStop } from "react-icons/fa";
import { presets, VoiceOptions } from "@utils/voice";

const names: Record<string, string> = {
    tiny: "Whisper Tiny", base: "Whisper Base", small: "Whisper Small", turbo: "Whisper Large v3 Turbo"
};
const storageKey = "lingva.voice.v1";
type Props = {
    visible: boolean;
    manualTranslation: boolean;
    busy: boolean;
    options: VoiceOptions;
    update: (options: VoiceOptions) => void;
    onAudio: (file: File) => void;
    onRecording: (value: boolean) => void;
};

export default function Dictation({ visible, manualTranslation, busy, options, update, onAudio, onRecording }: Props) {
    const { t } = useUI();
    const [profile, setProfile] = useState(Object.keys(presets)[0]);
    const [newName, setNewName] = useState("");
    const [profiles, setProfiles] = useState(presets);
    const [models, setModels] = useState<string[]>([]);
    const [rewrite, setRewrite] = useState(false);
    const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
    const [issue, setIssue] = useState("");
    const [secure, setSecure] = useState(false);
    const [state, setState] = useState<"idle" | "asking" | "recording">("idle");
    const [elapsed, setElapsed] = useState(0);
    const recorder = useRef<MediaRecorder>();
    const token = useRef(0);
    const latest = useRef(onAudio);
    latest.current = onAudio;

    function save(key: string, value: VoiceOptions, remove?: string) {
        const next = { ...profiles, [key]: value };
        if (remove) delete next[remove];
        setProfiles(next);
        setProfile(key);
        update(value);
        try {
            localStorage.setItem(storageKey, JSON.stringify({ key, profiles: next }));
        } catch { setIssue("Enregistrement du profil impossible dans ce navigateur."); }
    }

    useEffect(() => {
        if (!visible) return;
        setSecure(!!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");
        let active = true;
        fetch("/api/dictation").then(r => r.json()).then(data => {
            if (!active) return;
            setModels(data.models);
            setRewrite(data.rewrite);
            let saved: { key: string, profiles: Record<string, VoiceOptions> } | undefined;
            try { saved = JSON.parse(localStorage.getItem(storageKey) || "null"); } catch {}
            const all = { ...presets, ...saved?.profiles };
            const key = saved && Object.keys(all).includes(saved.key) ? saved.key : Object.keys(presets)[0];
            const restored = Object.fromEntries(Object.entries(all).map(([name, value]) => {
                const config = { ...value, ...saved?.profiles?.[name] };
                if (!data.models.includes(config.model)) config.model = data.models[0] || "tiny";
                if (!data.rewrite) config.style = "off";
                return [name, config];
            }));
            setProfiles(restored);
            setProfile(key);
            update(restored[key]);
        }).catch(() => setIssue("Liste des modèles indisponible."));
        return () => { active = false; };
    }, [update, visible]);

    useEffect(() => {
        if (secure && visible) refresh().catch(() => setMics([]));
    }, [secure, visible]);

    async function refresh() {
        const list = await navigator.mediaDevices.enumerateDevices();
        setMics(list.filter(m => m.kind === "audioinput" && m.deviceId));
    }

    function cancel() {
        token.current++;
        const current = recorder.current;
        if (current && current.state !== "inactive") current.stop();
        current?.stream.getTracks().forEach(track => track.stop());
        recorder.current = undefined;
        setState("idle");
        onRecording(false);
    }

    useEffect(() => {
        if (!visible) return;
        const stop = () => { if (document.hidden) cancel(); };
        document.addEventListener("visibilitychange", stop);
        return () => {
            document.removeEventListener("visibilitychange", stop);
            cancel();
        };
    }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (state !== "recording") return;
        const start = Date.now();
        const tick = setInterval(() => {
            const seconds = Math.floor((Date.now() - start) / 1000);
            setElapsed(seconds);
            if (seconds >= 299 && recorder.current?.state === "recording") recorder.current.stop();
        }, 250);
        return () => clearInterval(tick);
    }, [state]);

    async function start(listOnly = false) {
        const id = ++token.current;
        setIssue("");
        setState("asking");
        onRecording(true);
        let stream: MediaStream | undefined;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: !listOnly && options.mic ?
                { deviceId: { exact: options.mic } } : true });
            await refresh();
            if (id !== token.current || listOnly) {
                stream.getTracks().forEach(t => t.stop());
                if (id === token.current) cancel();
                return;
            }
            const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"]
                .find(type => MediaRecorder.isTypeSupported(type));
            if (!mimeType) throw new Error();
            const current = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
            recorder.current = current;
            const parts: Blob[] = [];
            current.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
            current.onerror = () => {
                if (id === token.current) { cancel(); setIssue("Enregistrement interrompu."); }
            };
            current.onstop = () => {
                current.stream.getTracks().forEach(t => t.stop());
                if (id !== token.current) return;
                recorder.current = undefined;
                setState("idle");
                onRecording(false);
                if (!parts.length) return setIssue("Aucun son enregistré.");
                const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
                latest.current(new File(parts, "dictee." + ext, { type: mimeType }));
            };
            current.start(1000);
            setElapsed(0);
            setState("recording");
        } catch {
            stream?.getTracks().forEach(t => t.stop());
            if (token.current === id) {
                cancel();
                setIssue("Micro indisponible. Vérifiez le périphérique et l’autorisation du navigateur.");
            }
        }
    }

    useEffect(() => {
        if (!visible || !secure || busy) return;
        const keys = (e: KeyboardEvent) => {
            if (e.repeat) return;
            if (e.key === "Escape" && state !== "idle") cancel();
            if (e.altKey && e.shiftKey && e.code === "KeyR") {
                e.preventDefault();
                if (state === "idle") void start();
                else if (recorder.current?.state === "recording") recorder.current.stop();
            }
        };
        window.addEventListener("keydown", keys);
        return () => window.removeEventListener("keydown", keys);
    });

    const locked = busy || state !== "idle";
    function select(label: string, key: "language" | "model" | "style" | "mic", items: Record<string, string>) {
        return <FormLabel m={0} fontSize="sm">{t(label)}
            <Select aria-label={t(label)} mt={1} value={options[key]} isDisabled={locked}
                onChange={event => save(profile, { ...options, [key]: event.target.value })}>
                {Object.entries(items).map(([value, name]) => <option key={value} value={value}>{key === "mic" && value ? name : t(name)}</option>)}
            </Select>
        </FormLabel>;
    }
    return <>
        <Grid templateColumns={["1fr", "repeat(2, minmax(0, 1fr))", "repeat(3, minmax(0, 1fr))"]} gap={3}>
            <FormLabel m={0} fontSize="sm">{t("Profil")}
                <Select aria-label={t("Profil")} mt={1} value={profile} isDisabled={locked}
                    onChange={e => save(e.target.value, profiles[e.target.value])}>
                    {Object.keys(profiles).map(name => <option key={name} value={name}>{presets[name] ? t(name) : name}</option>)}
                </Select>
            </FormLabel>
            {select("Modèle local", "model", Object.fromEntries(models.map(id => [id, names[id]])))}
            {select("Langue parlée", "language", { auto: "Détection automatique", fr: "Français", en: "Anglais" })}
            {select("Reformulation", "style", rewrite ? { off: "Aucune", clear: "Claire", formal: "Professionnelle", concise: "Concise" } : { off: "Aucune" })}
            {secure && select("Microphone", "mic", { "": "Par défaut", ...Object.fromEntries(mics.map(m => [m.deviceId, m.label])) })}
            {secure && <Button alignSelf="end" isDisabled={locked} onClick={() => start(true)}>{t("Lister les micros")}</Button>}
        </Grid>
        <Flex gap={4} wrap="wrap">
            <Checkbox isDisabled={locked} isChecked={options.punctuation}
                onChange={e => save(profile, { ...options, punctuation: e.target.checked })}>{t("Ponctuation automatique")}</Checkbox>
            <Checkbox isDisabled={locked || manualTranslation} isChecked={!manualTranslation && options.translate}
                onChange={e => save(profile, { ...options, translate: e.target.checked })}>{t("Traduire automatiquement")}</Checkbox>
            {presets[profile] && <Button size="sm" variant="link" isDisabled={locked}
                onClick={() => save(profile, { ...presets[profile], ...(!rewrite && { style: "off" }) })}>{t("Réinitialiser le profil")}</Button>}
        </Flex>
        <details>
            <summary>{t("Gérer mes profils")}</summary>
            <Flex mt={2} gap={2} wrap="wrap">
                <Input aria-label={t("Nom du profil")} placeholder={t("Nom du nouveau profil")} maxLength={40}
                    w="auto" value={newName} onChange={event => setNewName(event.target.value)} />
                <Button isDisabled={locked || !newName.trim() || newName.trim() in profiles}
                    onClick={() => { save(newName.trim(), options); setNewName(""); }}>{t("Dupliquer le profil")}</Button>
                {!presets[profile] && <Button isDisabled={locked} onClick={() =>
                    save("Dictée fidèle", profiles["Dictée fidèle"], profile)}>{t("Supprimer ce profil")}</Button>}
            </Flex>
            <Text fontSize="sm">{t("Les réglages sont enregistrés dans ce navigateur pour chaque profil.")}</Text>
        </details>
        {options.style !== "off" && <Text fontSize="sm">{t("Reformulation avec Qwen sur le serveur local. Vérifiez le résultat avec la transcription brute.")}</Text>}
        {secure ? <Flex gap={3} wrap="wrap" align="center">
            {state === "idle" ? <Button colorScheme="lingva" leftIcon={<FaMicrophone />} isDisabled={busy}
                onClick={() => start()}>{t("Dicter")}</Button> :
                <>
                    {state === "recording" && <Button colorScheme="red" leftIcon={<FaStop />}
                        onClick={() => recorder.current?.stop()}>{t("Arrêter et transcrire")}</Button>}
                    <Button onClick={cancel}>{t("Annuler la dictée")}</Button>
                </>}
            <Text fontSize="sm" role="status">{state === "asking" ? t("Autorisation du micro…") :
                state === "recording" ? "● " + t("Enregistrement") + " · " + elapsed + " s / 300 s" : t("Alt + Maj + R · Échap pour annuler")}</Text>
        </Flex> : <Text fontSize="sm">{t("La dictée requiert HTTPS ou localhost et un navigateur compatible. L’import audio reste disponible.")}</Text>}
        {issue && <Text role="alert">{t(issue)}</Text>}
    </>;
}
