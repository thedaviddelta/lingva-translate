import BookTranslation from "./BookTranslation";
import VoiceClip from "./VoiceClip";
import LangSelect from "./LangSelect";
import FilePicker from "./FilePicker";
import { useUI } from "../locales";
import CharacterCount from "./CharacterCount";
import { DOCUMENT_MIB, passageLimit, MEDIA_BYTES } from "@utils/limits";
import Dictation, { RecordedPart } from "./Dictation";
import { defaults, punctuate } from "@utils/voice";
import { useEffect, useMemo, useRef, useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button,  Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";
import { DocumentPlan, textPlan, translatePlan, wordPlan } from "@utils/documents";

type Props = { automatic?: boolean, speechEnabled?: boolean, engineControl?: React.ReactNode, targets?: Record<string, string>, revision?: number, engine: string, kind: "document" | "audio", visible: boolean, source: string, target: string };
type Result = {
    pair: string, preview: string, data: Blob,
};
const audioTypes = [".wav", ".mp3", ".flac", ".m4a", ".ogg"];
const documents = [".txt", ".srt", ".vtt", ".docx", ".epub"];

export default function LocalDocument({ automatic = true, speechEnabled = true, engineControl, revision = 0, engine, kind, visible, source, target: originalTarget, targets }: Props) {
    const { t, locale, language, error: translateError } = useUI();
    const audio = kind === "audio";
    const [chosen, setChosen] = useState("");
    const [detected, setDetected] = useState("");
    const target = audio && targets ? (targets[chosen] ? chosen :
        targets[originalTarget] ? originalTarget : Object.keys(targets)[0]) : originalTarget;
    const fileInput = useRef<HTMLInputElement>(null);
    const formats = audio ? audioTypes : documents;
    const [options, setOptions] = useState(defaults);
    const [recording, setRecording] = useState(false);
    const [dictated, setDictated] = useState(false);
    const [raw, setRaw] = useState("");
    const [file, setFile] = useState<File>();
    const [bom, setBom] = useState(false);
    const [word, setWord] = useState<DocumentPlan>();
    const [text, setText] = useState("");
    const tooLarge = useMemo(() => !word && new Blob([text]).size > DOCUMENT_MIB * 1024 * 1024, [text, word]);
    const resume = useRef({ pair: "", cache: new Map<string, string>() });
    const [result, setResult] = useState<Result>();
    const pair = JSON.stringify([revision, engine, source, target]);
    const { active, error, busy, paused, togglePause, checkpoint, progress, eta, setBusy, setProgress, run } = useFileJob(pair);
    const translation = result?.pair === pair ? result : undefined;
    const name = file?.name.replace(/\.[^.]+$/, "") || "document";
    const outputName = audio ? name + "." + target + ".txt" : file?.name;
    const format = audio ? "txt" : file?.name.split(".").pop()?.toLowerCase() || "txt";

    async function select(input: File | undefined, signal: AbortSignal) {
        setText("");
        recorded.current = [];
        resume.current.cache.clear();
        setDictated(false);
        setRaw("");
        setDetected("");
        setResult(undefined);
        setFile(undefined);
        setWord(undefined);
        setBom(false);
        if (!input) return;
        if (!audio && /\.epub$/i.test(input.name) && input.size && input.size <= DOCUMENT_MIB * 1048576) { setFile(input); return; }
        const ext = "." + input.name.split(".").pop()?.toLowerCase();
        if (!formats.includes(ext) || !input.size || input.size > MEDIA_BYTES)
            throw new Error(t("Format invalide, fichier vide ou trop volumineux."));
        if (!audio) {
            const bytes = new Uint8Array(await input.arrayBuffer());
            signal.throwIfAborted();
            if (ext === ".docx") {
                try {
                    const plan = wordPlan(bytes);
                    setWord(plan);
                    setText(plan.original);
                } catch {
                    throw new Error(t("DOCX endommagé, trop volumineux ou sans texte exploitable."));
                }
            } else {
                let content: string;
                try {
                    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
                } catch {
                    throw new Error(t("Encodage invalide. Enregistrez le fichier en UTF-8."));
                }
                if (ext !== ".txt") textPlan(content, ext.slice(1));
                else if (!content.trim() || content.includes("\0")) throw new Error(t("Format invalide, fichier vide ou trop volumineux."));
                setBom(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);
                setText(content);
            }
        }
        setFile(input);
    }

    async function translate(value: string, signal: AbortSignal) {
        if (audio && detected === target) {
            setResult({ pair, preview: value, data: new Blob([value], { type: "text/plain;charset=utf-8" }) });
            return;
        }
        const googleConfirmed = engine === "google-scraper";
        if (googleConfirmed && !window.confirm(audio ?
            t("Envoyer la transcription à Google ? Le fichier audio reste local.") :
            t("Envoyer les passages de ce document à Google ? Le fichier lui-même reste local."))) return;
        setBusy("Traduction");
        setResult(undefined);
        if (resume.current.pair !== pair || audio) resume.current = { pair, cache: new Map() };
        let previous = -1;
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            await checkpoint(signal);
            const send = async () => (await post("/api/local", JSON.stringify({ feature: audio ? "audio" : "files", text: part, engine, source: audio ? detected || "auto" : source, target, googleConfirmed }), "application/json", signal, audio ? 1 : 2)).translation;
            return send();
        }, (done, total) => {
            const percent = Math.floor(done * 100 / (total || 1));
            if (percent !== previous) setProgress(percent);
            previous = percent;
        }, passageLimit(engine), {
            cache: resume.current.cache, signal
        });
        resume.current.cache.clear();
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }

    const recorded = useRef<RecordedPart[]>([]);
    function transcribe(input: File, previous: RecordedPart[] = [], last?: RecordedPart) {
        recorded.current = previous.map(({ file }) => ({ file }));
        return run("Transcription", async signal => {
            attempted.current = "";
            setFile(input);
            setRaw("");
            setDetected("");
            setText("");
            setResult(undefined);
            const params = new URLSearchParams({ model: options.model, language: "auto" });
            const words: string[] = [];
            let lang = "";
            for (const part of [...previous, last || { file: input, result: undefined }]) {
                if (!part.file.size) continue;
                try {
                    const segment = await part.result || await post("/api/transcribe?" + params, part.file,
                        "application/octet-stream", signal);
                    signal.throwIfAborted();
                    if (!lang) {
                        lang = segment.language;
                        if (/^(en|fr|it|es|de|pt|ja|ko|zh)$/.test(lang)) params.set("language", lang);
                    }
                    words.push(segment.text);
                } catch (e) {
                    if (words.length && e instanceof Error && e.message === "Aucune parole détectée.") continue;
                    throw e;
                }
            }
            const data = { language: lang, text: words.join(" ") };
            setDetected(data.language);
            setRaw(data.text);
            const value = punctuate(data.text, options.punctuation, data.language);
            setText(value);
        });
    }

    // A completed or cancelled attempt must not trigger another request on its own.
    const attempted = useRef("");
    useEffect(() => {
        if (!automatic || !engine || !audio || tooLarge) return;
        const key = JSON.stringify([pair, text, detected]);
        if (!text) attempted.current = "";
        if (!visible || recording || busy || tooLarge || !text.trim() ||
            translation || engine === "google-scraper" || attempted.current === key) return;
        const timer = setTimeout(() => {
            attempted.current = key;
            void run("Traduction", signal => translate(text, signal));
        }, 500);
        return () => clearTimeout(timer);
    }, [automatic, audio, visible, recording, busy, tooLarge, pair, text, detected, translation, engine]);

    const picker = <>
        <Text fontSize="sm">{audio ? t("WAV, MP3, FLAC, M4A ou OGG · 5 minutes · 20 Mio maximum").replace("20", String(DOCUMENT_MIB)) :
            [DOCUMENT_MIB + " " + t("Mio maximum"), passageLimit(engine).toLocaleString(locale) + " " +
                t("caractères par requête maximum"), t("TXT, SRT, VTT en UTF-8 ou DOCX (40 Mo décompressés, 1 500 entrées)")].join(" · ")}</Text>
        {dictated && <Text fontSize="sm">{t("Source actuelle · Dernière dictée")}</Text>}
        <FilePicker filename={file?.name} ref={fileInput} key={dictated ? "micro" : "file"} aria-label={audio ? t("Fichier audio") : t("Fichier texte")} type="file" p={1}
            accept={formats.join(",")} isDisabled={!!busy || recording}
            onChange={event => {
                const input = event.target.files?.[0];
                void run("Lecture", signal => select(input, signal), false);
            }} />
    </>;

    if (file && format === "epub") return <BookTranslation input={file} engine={engine} source={source} target={target}
        close={() => void run("Fermer", signal => select(undefined, signal), false)} />;
    return <VStack w="full" align="stretch" spacing={4}>
        {!audio && picker}
        {!audio && (file || text) && <Button whiteSpace="normal" h="auto" minH={10} py={2} overflowWrap="anywhere" isDisabled={!!busy} onClick={() => {
            if (fileInput.current) fileInput.current.value = "";
            void run("Fermer", signal => select(undefined, signal), false);
        }}>{t("Fermer le document et effacer la traduction")}</Button>}
        {!audio && file && <Stack direction={["column", null, "row"]} spacing={4}>
            <Text>{t("Original")} · <CharacterCount count={text.length} /></Text>
            {translation && <Text>{t("Traduction")} · <CharacterCount count={translation.preview.length} /></Text>}
        </Stack>}
        {audio && <>
            <Dictation engineControl={engineControl} visible={visible} options={options} update={setOptions} busy={!!busy}
                onRecording={setRecording} onAudio={(input, previous, last) => { setDictated(true); void transcribe(input, previous, last); }} />
            {picker}
            <Stack direction={["column", null, "row"]}>
                <Button isDisabled={!file || !!busy || recording} onClick={() => file && transcribe(file, recorded.current)}>{t("Transcrire")}</Button>
                {raw && <Button isDisabled={!!busy || recording} onClick={() => {
                    attempted.current = "";
                    setText(raw);
                    setResult(undefined);
                }}>{t("Restaurer le texte brut")}</Button>}
            </Stack>
            {raw && <details><summary>{t("Transcription brute")}</summary><Text whiteSpace="pre-wrap">{raw}</Text></details>}
            <Stack direction={["column", null, "row"]} spacing={4}>
                <Stack flex="1" minW={0} spacing={1}>
                    <Text fontWeight="bold" minH="2.5rem" display="flex" alignItems="center" justifyContent="center">{t("Transcription")} · {t("Détection automatique")}{detected && " · " + language(detected)}</Text>
                    <Textarea aria-label={t("Original")} placeholder={t("Transcription modifiable")}
                        minH="14rem" value={text} isDisabled={!!busy} onChange={event => {
                            attempted.current = "";
                            setText(event.target.value);
                            setResult(undefined);
                        }} />
                    <CharacterCount count={text.length} />
                    {text && <Button onClick={() => download(name + ".transcription.txt", text)}>{t("Exporter la transcription")}</Button>}
                    {speechEnabled && visible && detected && text.trim() && !tooLarge && <VoiceClip key={detected + text} lang={detected} text={text} name={name + ".transcription"} />}
                    {tooLarge && <Text role="alert">{t("Le texte dépasse")} {DOCUMENT_MIB} {t("Mio en UTF-8.")}</Text>}
                </Stack>
                <Stack flex="1" minW={0} spacing={1}>
                    {visible && <LangSelect id="voice-target" aria-label={t("Target language")} langs={targets || {}}
                        value={target} isDisabled={!!busy || recording} onChange={event => setChosen(event.target.value)} />}
                    <Textarea aria-label={t("Traduction locale")} placeholder={t("Traduction")} minH="14rem" value={translation?.preview || ""} readOnly />
                    <CharacterCount count={translation?.preview.length ?? 0} />
                    {translation && outputName && <Button onClick={() => download(outputName, translation.data)}>{t("Exporter la traduction")}</Button>}
                    {speechEnabled && visible && translation?.preview && <VoiceClip key={target + translation.preview} automatic
                        lang={target} text={translation.preview} name={name + "." + target} />}
                </Stack>
            </Stack>
        </>}
        <Stack direction={["column", null, "row"]}>
            {(!automatic || !audio || engine === "google-scraper" || !!error) && <Button colorScheme="lingva" isDisabled={!engine || !!busy || recording || !text.trim() || tooLarge}
                onClick={() => run("Traduction", signal => translate(text, signal))}>{!audio && resume.current.pair === pair && resume.current.cache.size ? t("Reprendre") : t("Traduire")}</Button>}
            {!audio && busy === "Traduction" && <Button onClick={togglePause}>{t(paused ? "Reprendre" : "Pause")}</Button>}
            {busy && <Button onClick={() => active.current?.abort()}>{t("Annuler")}</Button>}
            {!audio && translation && outputName && <Button onClick={() => download(outputName, translation.data)}>{t("Exporter la traduction")}</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={t(busy)} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{t(busy)} {progress === undefined ? t("en cours…") : progress + " %"}{eta && " · ≈ " + eta + " s"}</Text>
        </>}
        {error && <Text role="alert">{translateError(error)}</Text>}
    </VStack>;
}
