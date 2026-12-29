import { post } from "@hooks/useFileJob";
import { useUI } from "../locales";
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Flex, FormLabel, Grid, Select, Text } from "@chakra-ui/react";
import { FaMicrophone, FaStop } from "react-icons/fa";
import { preferredModel, VoiceOptions } from "@utils/voice";

const names: Record<string, string> = {
    tiny: "Whisper Tiny", base: "Whisper Base", small: "Whisper Small", turbo: "Whisper Large v3 Turbo"
};
const storageKey = "lingva.voice.v1";
export type RecordedPart = {
    file: File;
    result?: Promise<{ text: string, language: string } | null>;
};
type Props = {
    visible: boolean;
    busy: boolean;
    options: VoiceOptions;
    update: (options: VoiceOptions) => void;
    onAudio: (file: File, previous: RecordedPart[], last?: RecordedPart) => void;
    onRecording: (value: boolean) => void;
};

export default function Dictation({ visible, busy, options, update, onAudio, onRecording }: Props) {
    const { t } = useUI();
    const [stopOnPause, setStopOnPause] = useState(false);
    const [live, setLive] = useState(false);
    const [partial, setPartial] = useState("");
    const cut = useRef(false);
    const hasSignal = useRef(false);
    const startedAt = useRef(0);
    const pending = useRef<AbortController>();
    const meter = useRef<HTMLMeterElement>(null);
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

    useEffect(() => {
        if (!visible) return;
        try { localStorage.removeItem(storageKey); } catch {}
        setSecure(!!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");
        let active = true;
        fetch("/api/dictation").then(r => r.json()).then(data => {
            if (!active) return;
            setModels(data.models);
            setRewrite(data.rewrite);
            if (!data.models.includes(options.model) || (!data.rewrite && options.style !== "off"))
                update({ ...options, model: preferredModel(data.models), ...(!data.rewrite && { style: "off" }) });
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
            if (seconds >= 299 && recorder.current?.state === "recording") recorder.current.stop();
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
        let lastSpeech = 0;
        let started = performance.now();
        let voiced = 0;
        const tick = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            let peak = 0, power = 0;
            samples.forEach(x => { peak = Math.max(peak, Math.abs(x)); power += x * x; });
            if (meter.current) meter.current.value = peak;
            if (peak > 0.0001) hasSignal.current = true;
            if (power / samples.length > 0.00015) {
                lastSpeech = performance.now();
                voiced++;
            }
            // Split only at a natural boundary. Avoid sending the same audio twice.
            if (performance.now() - startedAt.current < 295000 && live && !stopOnPause && voiced >= 4 && performance.now() - started > 8000 &&
                performance.now() - lastSpeech >= 750 && current.state === "recording") {
                cut.current = true;
                current.stop();
                voiced = 0;
                started = performance.now();
            }
            if (stopOnPause && voiced >= 4 && performance.now() - lastSpeech >= 1800 &&
                current.state === "recording") current.stop();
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
                    try { current.start(1000); }
                    catch { cancel(); setIssue("Enregistrement interrompu."); return; }
                    const result = wait.then(() => post("/api/transcribe?language=auto&model=" + options.model,
                        file, "application/octet-stream", controller.signal)).catch(() => null);
                    previous.push({ file, result });
                    wait = result.then(value => {
                        if (id === token.current && recorder.current === current && value?.text) setPartial(old => (old + " " + value.text).trim());
                    });
                    return;
                }
                current.stream.getTracks().forEach(t => t.stop());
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
            current.start(1000);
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
    function select(label: string, key: "model" | "style" | "mic", items: Record<string, string>) {
        return <FormLabel m={0} fontSize="sm">{t(label)}
            <Select aria-label={t(label)} mt={1} value={options[key]} isDisabled={locked}
                onChange={event => update({ ...options, [key]: event.target.value })}>
                {Object.entries(items).map(([value, name]) => <option key={value} value={value}>{key === "mic" && value ? name : t(name)}</option>)}
            </Select>
        </FormLabel>;
    }
    return <>
        <Grid templateColumns={["1fr", "repeat(2, minmax(0, 1fr))", "repeat(3, minmax(0, 1fr))"]} gap={3}>
            {select("Modèle local", "model", Object.fromEntries(models.map(id => [id, names[id]])))}
            {select("Reformulation", "style", rewrite ? { off: "Aucune", clear: "Claire", formal: "Professionnelle", concise: "Concise" } : { off: "Aucune" })}
            {secure && select("Microphone", "mic", { "": "Par défaut", ...Object.fromEntries(mics.map(m => [m.deviceId, m.label])) })}
            {secure && <Button alignSelf="end" isDisabled={locked} onClick={() => start(true)}>{t("Lister les micros")}</Button>}
        </Grid>
        <Flex gap={4} wrap="wrap">
            <Checkbox isDisabled={locked} isChecked={options.punctuation}
                onChange={e => update({ ...options, punctuation: e.target.checked })}>{t("Ponctuation automatique")}</Checkbox>
            {secure && <Checkbox isDisabled={locked || stopOnPause} isChecked={live}
                onChange={event => setLive(event.target.checked)}>{t("Transcription progressive")}</Checkbox>}
            {secure && <Checkbox isDisabled={locked || live} isChecked={stopOnPause}
                onChange={e => setStopOnPause(e.target.checked)}>{t("Arrêt après 1,8 s de silence")}</Checkbox>}
        </Flex>
        {state === "recording" && <meter ref={meter} min={0} max={1} low={0.015} high={0.96} optimum={0.45}
            style={{ width: "100%" }} aria-label={t("Microphone")} />}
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
        {partial && <Text role="status">{partial}</Text>}
        {issue && <Text role="alert">{t(issue)}</Text>}
    </>;
}
