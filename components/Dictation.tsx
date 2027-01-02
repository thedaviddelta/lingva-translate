import { AUDIO_MINUTES } from "@utils/limits";
import Help from "./Help";
import { post } from "@hooks/useFileJob";
import { useUI } from "../locales";
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Flex, FormLabel, Grid, Select, Text } from "@chakra-ui/react";
import { FaMicrophone, FaStop } from "react-icons/fa";
import { dictationClock, preferredModel, VoiceOptions } from "@utils/voice";

const names: Record<string, string> = {
    tinyasr: "TinyASR", turbo: "Whisper Large v3 Turbo"
};
const storageKey = "lingva.voice.v1";
export type RecordedPart = {
    file: File;
    result?: Promise<{ text: string, language: string, duration?: number, words?: import("@utils/subtitles").TimedWord[] } | null>;
};
type Props = {
    engineControl?: React.ReactNode;
    visible: boolean;
    busy: boolean;
    options: VoiceOptions;
    update: (options: VoiceOptions) => void;
    onAudio: (file: File, previous: RecordedPart[], last?: RecordedPart) => void;
    onAvailability: (value: boolean) => void;
    onRecording: (value: boolean) => void;
};

export default function Dictation({ engineControl, visible, busy, options, update, onAudio, onRecording, onAvailability }: Props) {
    const { t } = useUI();
    const [stopOnPause, setStopOnPause] = useState(false);
    const [live, setLive] = useState(false);
    const [partial, setPartial] = useState("");
    const cut = useRef(false);
    const hasSignal = useRef(false);
    const preview = useRef<() => void>();
    const startedAt = useRef(0);
    const pending = useRef<AbortController>();
    const meter = useRef<HTMLMeterElement>(null);
    const [loaded, setLoaded] = useState(false);
    const [tinyLanguages, setTinyLanguages] = useState<string[]>([]);
    const [models, setModels] = useState<string[]>([]);
    const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
    const [issue, setIssue] = useState("");
    const domain = process.env.NEXT_PUBLIC_SITE_DOMAIN;
    const held = useRef(false);
    const [canRecord, setCanRecord] = useState(false);
    const [state, setState] = useState<"idle" | "asking" | "recording">("idle");
    const [elapsed, setElapsed] = useState(0);
    const recorder = useRef<MediaRecorder>();
    const token = useRef(0);
    const latest = useRef(onAudio);
    latest.current = onAudio;

    const [revision, refreshModels] = useState(0);
    useEffect(() => {
        const refresh = () => refreshModels(value => value + 1);
        window.addEventListener("lingva-whisper", refresh);
        return () => window.removeEventListener("lingva-whisper", refresh);
    }, []);
    useEffect(() => {
        if (!visible) return;

        setCanRecord(!!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");
        let active = true;
        fetch("/api/dictation").then(r => r.json()).then(data => {
            if (!active) return;
            setLoaded(true);
            setModels(data.models);
            setTinyLanguages(data.tinyLanguages || []);
            let saved = "";
            try { saved = localStorage.getItem(storageKey + ".model") || ""; } catch {}
            const model = saved || (data.models.includes(options.model) ? options.model : preferredModel(data.models));
            if (model !== options.model) update({ ...options, model });
        }).catch(() => setIssue("Liste des modèles indisponible."));
        return () => { active = false; };
    }, [update, visible, revision]);

    useEffect(() => {
        if (canRecord && visible) refresh().catch(() => setMics([]));
    }, [canRecord, visible]);

    async function refresh() {
        const list = await navigator.mediaDevices.enumerateDevices();
        setMics(list.filter(m => m.kind === "audioinput" && m.deviceId));
    }

    function cancel() {
        token.current++;
        preview.current = undefined;
        pending.current?.abort();
        cut.current = false;
        setPartial("");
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
            if (seconds >= AUDIO_MINUTES * 60 - 1 && recorder.current?.state === "recording") recorder.current.stop();
        }, 250);
        return () => clearInterval(tick);
    }, [state]);

    useEffect(() => {
        const current = recorder.current;
        if (!current || state !== "recording" || !window.AudioContext) return;
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        context.createMediaStreamSource(current.stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const step = dictationClock(AUDIO_MINUTES);
        const tick = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            let peak = 0, power = 0;
            samples.forEach(x => { peak = Math.max(peak, Math.abs(x)); power += x * x; });
            if (meter.current) meter.current.value = peak;
            if (current.state !== "recording") return;
            const loud = power / samples.length > 0.00015;
            if (loud) hasSignal.current = true;
            const action = step(performance.now() - startedAt.current, loud, live, stopOnPause);
            if (action === "preview") preview.current?.();
            if (action === "segment" || action === "stop") {
                cut.current = action === "segment";
                current.stop();
            }
        }, 100);
        return () => { clearInterval(tick); void context.close(); };
    }, [state, stopOnPause, live]);

    async function start(listOnly = false) {
        const id = ++token.current;
        setIssue("");
        setState("asking");
        onRecording(true);
        let stream: MediaStream | undefined;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: listOnly ? true : {
                ...(options.mic && { deviceId: { exact: options.mic } }),
                channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false
            } });
            await refresh();
            if (id !== token.current || listOnly) {
                stream.getTracks().forEach(t => t.stop());
                if (id === token.current) cancel();
                return;
            }
            const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"]
                .find(type => MediaRecorder.isTypeSupported(type));
            if (!mimeType) throw new Error();
            const current = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 128000 });
            recorder.current = current;
            const parts: Blob[] = [];
            const previous: RecordedPart[] = [];
            let wait = Promise.resolve();
            const controller = new AbortController();
            pending.current = controller;
            const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
            cut.current = false;
            hasSignal.current = false;
            let language = "auto";
            const url = () => "/api/transcribe?language=" + language + "&model=" + options.model;
            let committed = "";
            let inFlight = 0;
            // Interim text replaces the current phrase. Only completed segments enter the final transcript.
            preview.current = () => {
                if (inFlight || !parts.length || controller.signal.aborted) return;
                const draft = new Blob(parts, { type: mimeType });
                const index = previous.length;
                inFlight++;
                wait = post(url(), draft, "application/octet-stream", controller.signal).then(value => {
                    if (id === token.current && recorder.current === current && previous.length === index && value?.text)
                        setPartial((committed + " " + value.text).trim());
                }).catch(() => { /* An incomplete media container may not yet be decodable. */ })
                    .finally(() => { inFlight--; });
            };
            current.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
            current.onerror = () => {
                if (id === token.current) { cancel(); setIssue("Enregistrement interrompu."); }
            };
            current.onstop = () => {
                if (id !== token.current) return;
                const file = new File(parts.splice(0), "dictee." + ext, { type: mimeType });
                if (cut.current && file.size) {
                    cut.current = false;
                    hasSignal.current = false;
                    try { current.start(500); }
                    catch { cancel(); setIssue("Enregistrement interrompu."); return; }
                    inFlight++;
                    const result = wait.then(() => post(url(),
                        file, "application/octet-stream", controller.signal)).catch(() => null);
                    previous.push({ file, result });
                    wait = result.then(value => {
                        inFlight--;
                        if (id === token.current && recorder.current === current) {
                            if (value?.text) {
                                if (language === "auto" && /^(en|fr|it|es|de|pt|ja|ko|zh)$/.test(value.language))
                                    language = value.language;
                                committed = (committed + " " + value.text).trim();
                            }
                            setPartial(committed);
                        }
                    });
                    return;
                }
                current.stream.getTracks().forEach(t => t.stop());
                preview.current = undefined;
                pending.current = undefined;
                recorder.current = undefined;
                setState("idle");
                setPartial("");
                onRecording(false);
                if (!file.size && !previous.length) return setIssue("Aucun son enregistré.");
                if (previous.length && !hasSignal.current) {
                    const last = previous.pop()!;
                    latest.current(last.file, previous, last);
                } else latest.current(file, previous);
            };
            current.start(500);
            startedAt.current = performance.now();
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
        if (!visible || !canRecord || busy || !models.includes(options.model)) return;
        const keys = (e: KeyboardEvent) => {
            if (e.repeat) return;
            if (e.code === "Space" && e.ctrlKey && e.shiftKey && state === "idle") {
                e.preventDefault();
                held.current = true;
                void start();
            }
            if (e.key === "Escape" && state !== "idle") cancel();
            if (e.altKey && e.shiftKey && e.code === "KeyR") {
                e.preventDefault();
                if (state === "idle") void start();
                else if (recorder.current?.state === "recording") recorder.current.stop();
            }
        };
        window.addEventListener("keydown", keys);
        const release = (event: Event) => {
            if (!held.current || (event instanceof KeyboardEvent && event.code !== "Space")) return;
            held.current = false;
            if (recorder.current?.state === "recording") recorder.current.stop();
            else cancel();
        };
        window.addEventListener("keyup", release);
        window.addEventListener("blur", release);
        return () => {
            window.removeEventListener("keydown", keys);
            window.removeEventListener("keyup", release);
            window.removeEventListener("blur", release);
        };
    });

    const unavailable = !models.includes(options.model);
    useEffect(() => onAvailability(!unavailable), [onAvailability, unavailable]);
    const locked = busy || state !== "idle" || !models.length;
    function select(label: string, key: "model" | "mic", items: Record<string, string>) {
        return <div>
            <Help label={label}><FormLabel htmlFor={"voice-" + key} m={0} fontSize="sm">{t(label)}</FormLabel></Help>
            <Select id={"voice-" + key} aria-label={t(label)} mt={1} value={options[key]} isDisabled={locked}
                onChange={event => {
                    if (key === "model") try { localStorage.setItem(storageKey + ".model", event.target.value); } catch {}
                    update({ ...options, [key]: event.target.value });
                }}>
                {key === "model" && unavailable && <option value={options.model} disabled>{t("Indisponible")}</option>}
                {Object.entries(items).map(([value, name]) => <option key={value} value={value}>{key === "mic" && value ? name : t(name)}</option>)}
            </Select>
        </div>;
    }
    return <>
        {visible && loaded && !models.length && <Text role="status">{t("Installez un modèle Whisper ou TinyASR dans les paramètres.")}</Text>}
        <Grid templateColumns={["minmax(0, 1fr)", null, "repeat(2, minmax(0, 1fr))"]} gap={4}>
            {select("Modèle vocal", "model", Object.fromEntries(models.map(id => [id, names[id]])))}
            {engineControl}
            {options.model === "tinyasr" && tinyLanguages.length > 0 &&
                <Text fontSize="sm" gridColumn="1 / -1" mt={-2}>{tinyLanguages.join(", ").toUpperCase()}</Text>}
            {canRecord && select("Microphone", "mic", { "": "Par défaut", ...Object.fromEntries(mics.map((m, i) => [m.deviceId, m.label || t("Microphone") + " " + (i + 1)])) })}
            {canRecord && <Button alignSelf="end" isDisabled={locked} onClick={() => start(true)}>{t("Lister les micros")}</Button>}
        </Grid>
        <Flex gap={4} wrap="wrap">
            <Help label="Ponctuation automatique"><Checkbox isDisabled={locked} isChecked={options.punctuation}
                onChange={e => update({ ...options, punctuation: e.target.checked })}>{t("Ponctuation automatique")}</Checkbox></Help>
            {canRecord && <Help label="Transcription en temps réel"><Checkbox isDisabled={locked} isChecked={live}
                onChange={event => { setLive(event.target.checked); if (event.target.checked) setStopOnPause(true); }}>{t("Transcription en temps réel")}</Checkbox></Help>}
            {canRecord && <Help label="Arrêt après 5 s de silence"><Checkbox isDisabled={locked} isChecked={stopOnPause}
                onChange={e => setStopOnPause(e.target.checked)}>{t("Arrêt après 5 s de silence")}</Checkbox></Help>}
        </Flex>
        {state === "recording" && <meter ref={meter} min={0} max={1} low={0.015} high={0.96} optimum={0.45}
            style={{ width: "100%" }} aria-label={t("Microphone")} />}
        {canRecord ? <Flex gap={3} wrap="wrap" align="center">
            {state === "idle" ? <Button colorScheme="lingva" leftIcon={<FaMicrophone />} isDisabled={locked || unavailable}
                onClick={() => start()}>{t("Démarrer l’enregistrement")}</Button> :
                <>
                    {state === "recording" && <Button colorScheme="red" leftIcon={<FaStop />}
                        onClick={() => recorder.current?.stop()}>{t("Arrêter et transcrire")}</Button>}
                    <Button onClick={cancel}>{t("Annuler la dictée")}</Button>
                </>}
            <Text fontSize="sm" role="status">{state === "asking" ? t("Autorisation du micro…") :
                state === "recording" ? "● " + t("Enregistrement") + " · " + elapsed + " s / " + AUDIO_MINUTES * 60 + " s" : t("Alt + Maj + R · Échap pour annuler") + " · " + t("Maintenir Ctrl + Maj + Espace pour dicter")}</Text>
        </Flex> : <Flex gap={3} align="center" wrap="wrap">
            {domain && typeof window !== "undefined" && !window.isSecureContext && <Button as="a" href={"https://" + domain + "/#dictation"}
                target="_blank" rel="noopener noreferrer" colorScheme="lingva" leftIcon={<FaMicrophone />}>
                {t("Ouvrir la dictée")}
            </Button>}
            <Text fontSize="sm">{t("Pour choisir un micro et enregistrer, ouvrez Lingva en HTTPS. Vous pouvez aussi importer un fichier ci-dessous.")}</Text>
        </Flex>}
        {partial && <Text role="status">{partial}</Text>}
        {issue && <Text role="alert">{t(issue)}</Text>}
    </>;
}
