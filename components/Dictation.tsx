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
        } catch { setIssue("This browser could not save the profile."); }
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
            // Preserve settings from the previous built-in profile names.
            if (saved?.profiles) {
                for (const [oldName, newName] of Object.entries({
                    "Dictée fidèle": "Verbatim dictation", "Courriel": "Email",
                    "Sous-titres": "Subtitles", "Traduction": "Translation"
                })) {
                    if (!Object.prototype.hasOwnProperty.call(saved.profiles, oldName) || saved.profiles[newName]) continue;
                    saved.profiles[newName] = saved.profiles[oldName];
                    delete saved.profiles[oldName];
                    if (saved.key === oldName) saved.key = newName;
                }
            }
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
        }).catch(() => setIssue("The model list is unavailable."));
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
                if (id === token.current) { cancel(); setIssue("Recording interrupted."); }
            };
            current.onstop = () => {
                current.stream.getTracks().forEach(t => t.stop());
                if (id !== token.current) return;
                recorder.current = undefined;
                setState("idle");
                onRecording(false);
                if (!parts.length) return setIssue("No audio recorded.");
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
                setIssue("Microphone unavailable. Check your device and browser permissions.");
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
        return <FormLabel m={0} fontSize="sm">{label}
            <Select aria-label={label} mt={1} value={options[key]} isDisabled={locked}
                onChange={event => save(profile, { ...options, [key]: event.target.value })}>
                {Object.entries(items).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </Select>
        </FormLabel>;
    }
    return <>
        <Grid templateColumns={["1fr", "repeat(2, minmax(0, 1fr))", "repeat(3, minmax(0, 1fr))"]} gap={3}>
            <FormLabel m={0} fontSize="sm">Profile
                <Select aria-label="Profile" mt={1} value={profile} isDisabled={locked}
                    onChange={e => save(e.target.value, profiles[e.target.value])}>
                    {Object.keys(profiles).map(name => <option key={name}>{name}</option>)}
                </Select>
            </FormLabel>
            {select("Local model", "model", Object.fromEntries(models.map(id => [id, names[id]])))}
            {select("Spoken language", "language", { auto: "Detect automatically", fr: "French", en: "English" })}
            {select("Rewrite", "style", rewrite ? { off: "None", clear: "Clear", formal: "Formal", concise: "Concise" } : { off: "None" })}
            {secure && select("Microphone", "mic", { "": "Default", ...Object.fromEntries(mics.map(m => [m.deviceId, m.label])) })}
            {secure && <Button alignSelf="end" isDisabled={locked} onClick={() => start(true)}>List microphones</Button>}
        </Grid>
        <Flex gap={4} wrap="wrap">
            <Checkbox isDisabled={locked} isChecked={options.punctuation}
                onChange={e => save(profile, { ...options, punctuation: e.target.checked })}>Automatic punctuation</Checkbox>
            <Checkbox isDisabled={locked || manualTranslation} isChecked={!manualTranslation && options.translate}
                onChange={e => save(profile, { ...options, translate: e.target.checked })}>Translate automatically</Checkbox>
            {presets[profile] && <Button size="sm" variant="link" isDisabled={locked}
                onClick={() => save(profile, { ...presets[profile], ...(!rewrite && { style: "off" }) })}>Reset profile</Button>}
        </Flex>
        <details>
            <summary>Manage profiles</summary>
            <Flex mt={2} gap={2} wrap="wrap">
                <Input aria-label="Profile name" placeholder="New profile name" maxLength={40}
                    w="auto" value={newName} onChange={event => setNewName(event.target.value)} />
                <Button isDisabled={locked || !newName.trim() || newName.trim() in profiles}
                    onClick={() => { save(newName.trim(), options); setNewName(""); }}>Duplicate profile</Button>
                {!presets[profile] && <Button isDisabled={locked} onClick={() =>
                    save("Verbatim dictation", profiles["Verbatim dictation"], profile)}>Delete profile</Button>}
            </Flex>
            <Text fontSize="sm">This browser saves settings separately for each profile.</Text>
        </details>
        {options.style !== "off" && <Text fontSize="sm">Qwen rewrites the text on the local server. Compare the result with the original transcript.</Text>}
        {secure ? <Flex gap={3} wrap="wrap" align="center">
            {state === "idle" ? <Button colorScheme="lingva" leftIcon={<FaMicrophone />} isDisabled={busy}
                onClick={() => start()}>Dictate</Button> :
                <>
                    {state === "recording" && <Button colorScheme="red" leftIcon={<FaStop />}
                        onClick={() => recorder.current?.stop()}>Stop and transcribe</Button>}
                    <Button onClick={cancel}>Cancel dictation</Button>
                </>}
            <Text fontSize="sm" role="status">{state === "asking" ? "Requesting microphone access…" :
                state === "recording" ? "● Recording · " + elapsed + " s / 300 s" : "Alt + Shift + R · Esc to cancel"}</Text>
        </Flex> : <Text fontSize="sm">Dictation requires a supported browser and HTTPS or localhost. You can still upload audio.</Text>}
        {issue && <Text role="alert">{issue}</Text>}
    </>;
}
