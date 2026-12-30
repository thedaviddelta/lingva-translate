import { imageFormats, imageType, isOmni } from "@utils/indexOmni";
import AutoTranslateButton, { useAutomaticTranslation } from "./AutoTranslateButton";
import { HiTranslate } from "react-icons/hi";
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
import { Grid, Button, IconButton, Tooltip, Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";
import { DocumentPlan, textPlan, translatePlan, wordPlan } from "@utils/documents";

type Props = { model?: string, automatic?: boolean, speechEnabled?: boolean, engineControl?: React.ReactNode, targets?: Record<string, string>, revision?: number, engine: string, kind: "document" | "audio", visible: boolean, source: string, target: string };
type Result = {
    pair: string, preview: string, data: Blob,
};
const audioTypes = [".wav", ".mp3", ".flac", ".m4a", ".ogg"];
const documents = [".txt", ".srt", ".vtt", ".docx"];

export default function LocalDocument({ model, automatic = true, speechEnabled = true, engineControl, revision = 0, engine, kind, visible, source, target: originalTarget, targets }: Props) {
    const { t, locale, language, error: translateError } = useUI();
    const audio = kind === "audio";
    const { enabled: autoEnabled, toggle, allowGoogle } = useAutomaticTranslation(
        "auto-audio", engine, visible, audio && automatic);
    const [chosen, setChosen] = useState("");
    const [detected, setDetected] = useState("");
    const target = audio && targets ? (targets[chosen] ? chosen :
        targets[originalTarget] ? originalTarget : Object.keys(targets)[0]) : originalTarget;
    const fileInput = useRef<HTMLInputElement>(null);
    const vision = !audio && isOmni(engine, model);
    const formats = audio ? audioTypes : vision ? documents.concat(imageFormats) : documents;
    const [options, setOptions] = useState(defaults);
    const [recording, setRecording] = useState(false);
    const [dictated, setDictated] = useState(false);
    const [raw, setRaw] = useState("");
    const [queue, setQueue] = useState<File[]>([]);
    const [finished, setFinished] = useState<{ file: File, data: Blob, pair: string }[]>([]);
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
    const image = !audio && imageType(file);
    const needsVision = image || queue.some(imageType);
    const outputName = audio || image ? name + "." + target + ".txt" : file?.name;
    const format = audio ? "txt" : file?.name.split(".").pop()?.toLowerCase() || "txt";

    async function select(input: File | undefined, signal: AbortSignal) {
        setText("");
        recorded.current = [];
        setQueue([]);
        setFinished([]);
        resume.current.cache.clear();
        setDictated(false);
        setRaw("");
        setDetected("");
        setResult(undefined);
        setFile(undefined);
        setWord(undefined);
        setBom(false);
        if (!input) return;
        const ext = "." + input.name.split(".").pop()?.toLowerCase();
        if (!audio && ext === ".epub") throw new Error(t("Ouvrez cet EPUB dans « Traduire un livre »."));
        if (!formats.includes(ext) || !input.size || input.size > MEDIA_BYTES)
            throw new Error(t("Format invalide, fichier vide ou trop volumineux."));
        if (vision && imageType(input)) { setFile(input); return; }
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

    async function translateImage(input: File, signal: AbortSignal) {
        if (!vision) throw Error(t("Sélectionnez Index Translate Omni pour traduire cette image."));
        const params = new URLSearchParams({ engine, source, target });
        const { translation: preview } = await post("/api/image?" + params, input, "application/octet-stream", signal);
        signal.throwIfAborted();
        return { pair, preview, data: new Blob([preview], { type: "text/plain;charset=utf-8" }) };
    }

    async function translate(value: string, signal: AbortSignal, auto = false) {
        if (image && file) {
            setResult(undefined);
            setResult(await translateImage(file, signal));
            return;
        }
        if (audio && detected === target) {
            setResult({ pair, preview: value, data: new Blob([value], { type: "text/plain;charset=utf-8" }) });
            return;
        }
        const googleConfirmed = engine === "google-scraper";
        if (googleConfirmed && !(audio ? allowGoogle(auto) :
            window.confirm(t("Envoyer les passages de ce document à Google ? Le fichier lui-même reste local.")))) return;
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
            cache: resume.current.cache, signal, batch: !audio && engine === "libretranslate"
        });
        resume.current.cache.clear();
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }

    async function translateQueue(signal: AbortSignal) {
        const googleConfirmed = engine === "google-scraper";
        const done = finished.filter(item => item.pair === pair);
        setFinished([...done]);
        if (resume.current.pair !== pair) resume.current = { pair, cache: new Map() };
        for (const input of queue.slice(done.length)) {
            await checkpoint(signal);
            if (googleConfirmed && !window.confirm(input.name + "\n" +
                t("Envoyer les passages de ce document à Google ? Le fichier lui-même reste local."))) return;
            if (imageType(input)) {
                const output = await translateImage(input, signal);
                done.push({ file: input, data: output.data, pair });
                setFinished([...done]);
                setProgress(Math.floor(done.length * 100 / queue.length));
                continue;
            }
            const bytes = new Uint8Array(await input.arrayBuffer());
            signal.throwIfAborted();
            const ext = input.name.split(".").pop()!.toLowerCase();
            const plan = ext === "docx" ? wordPlan(bytes) :
                textPlan(new TextDecoder("utf-8", { fatal: true }).decode(bytes), ext,
                    bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191);
            const output = await translatePlan(plan, async part => {
                await checkpoint(signal);
                const send = async () => (await post("/api/local", JSON.stringify({ feature: audio ? "audio" : "files", text: part, engine, source, target,
                    googleConfirmed }), "application/json", signal)).translation;
                return send();
            }, (count, total) => setProgress(Math.floor(100 * (done.length + count / (total || 1)) / queue.length)),
            passageLimit(engine), { cache: resume.current.cache, signal, batch: engine === "libretranslate" });
            done.push({ file: input, data: output.data, pair });
            setFinished([...done]);
            resume.current.cache.clear();
        }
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
            const value = punctuate(data.text, options.punctuation);
            setText(value);
        });
    }

    // A completed or cancelled attempt must not trigger another request on its own.
    const attempted = useRef("");
    useEffect(() => {
        if (!autoEnabled || !engine || !audio || tooLarge) return;
        const key = JSON.stringify([pair, text, detected]);
        if (!text) attempted.current = "";
        if (!visible || recording || busy || tooLarge || !text.trim() ||
            translation || attempted.current === key) return;
        const timer = setTimeout(() => {
            attempted.current = key;
            void run("Traduction", signal => translate(text, signal, true));
        }, 500);
        return () => clearTimeout(timer);
    }, [autoEnabled, audio, visible, recording, busy, tooLarge, pair, text, detected, translation, engine]);

    const picker = <>
        <Text fontSize="sm">{audio ? t("WAV, MP3, FLAC, M4A ou OGG · 5 minutes · 20 Mio maximum").replace("20", String(DOCUMENT_MIB)) :
            [DOCUMENT_MIB + " " + t("Mio maximum"), passageLimit(engine).toLocaleString(locale) + " " +
                t("caractères par requête maximum"), t("TXT, SRT, VTT en UTF-8 ou DOCX (40 Mo décompressés, 1 500 entrées)")].join(" · ")}</Text>
        {vision && <Text fontSize="sm">{t("Images PNG, JPEG ou WebP · traduction en TXT avec Index Translate Omni")}</Text>}
        {dictated && <Text fontSize="sm">{t("Source actuelle · Dernière dictée")}</Text>}
        <FilePicker filename={file?.name} ref={fileInput} key={dictated ? "micro" : "file"} aria-label={audio ? t("Fichier audio") : t("Fichier texte")} type="file" p={1}
            multiple={!audio} accept={formats.join(",")} isDisabled={!!busy || recording}
            onChange={event => {
                const inputs = Array.from(event.target.files || []);
                if (!audio && inputs.length > 1) {
                    void run("Lecture", async signal => {
                        await select(undefined, signal);
                        if (inputs.some(f => !formats.includes("." + f.name.split(".").pop()?.toLowerCase()) ||
                            !f.size || f.size > DOCUMENT_MIB * 1048576) ||
                            inputs.reduce((n, f) => n + f.size, 0) > Math.max(64, DOCUMENT_MIB) * 1048576)
                            throw new Error(t("Format invalide, fichier vide ou trop volumineux.") + " (Σ " + Math.max(64, DOCUMENT_MIB) + " " + t("Mio") + ")");
                        setQueue(inputs);
                    }, false);
                    return;
                }
                const input = inputs[0];
                if (audio && input && formats.includes("." + input.name.split(".").pop()?.toLowerCase()) &&
                    input.size && input.size <= MEDIA_BYTES) {
                    setDictated(false);
                    void transcribe(input);
                } else void run("Lecture", signal => select(input, signal), false);
            }} />
    </>;

    return <VStack w="full" align="stretch" spacing={4}>
        {!audio && picker}
        {queue.map((item, index) => {
            const output = finished.find(entry => entry.file === item && entry.pair === pair);
            return <Stack key={index} direction="row" align="center">
                <Text>{index + 1}. {item.name}</Text>
                {output && <Button size="sm" onClick={() => download(imageType(item) ? item.name.replace(/\.[^.]+$/, "") + "." + target + ".txt" : item.name, output.data)}>{t("Exporter la traduction")}</Button>}
            </Stack>;
        })}
        {!audio && (file || text || queue.length > 0) && <Button isDisabled={!!busy} onClick={() => {
            if (fileInput.current) fileInput.current.value = "";
            void run("Fermer", signal => select(undefined, signal), false);
        }}>{t("Fermer le document et effacer la traduction")}</Button>}
        {needsVision && !vision && <Text role="alert">{t("Sélectionnez Index Translate Omni pour traduire cette image.")}</Text>}
        {image && translation && <Textarea aria-label={t("Traduction locale")} readOnly minH="14rem" value={translation.preview} />}
        {!audio && !image && file && <Stack direction={["column", null, "row"]} spacing={4}>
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
            <Grid templateColumns={["minmax(0, 1fr)", null, "minmax(0, 1fr) auto minmax(0, 1fr)"]}
                columnGap={2} rowGap={[3, null, 1]} alignItems="center">
                <Grid minW={0} rowGap={1} alignItems="center" gridRow={["auto", null, "1 / span 6"]}
                    templateRows={["auto", null, "subgrid"]}>
                    <Text fontWeight="bold" textAlign="center" minH="2.5rem" display="flex" alignItems="center" justifyContent="center">{t("Transcription")} · {t("Détection automatique")}{detected && " · " + language(detected)}</Text>
                    <Textarea aria-label={t("Original")} placeholder={t("Transcription modifiable")}
                        minH="14rem" value={text} isDisabled={!!busy} onChange={event => {
                            attempted.current = "";
                            setText(event.target.value);
                            setResult(undefined);
                        }} />
                    <CharacterCount count={text.length} />
                    <Button isDisabled={!text} onClick={() => download(name + ".transcription.txt", text)}>{t("Exporter la transcription")}</Button>
                    {speechEnabled && visible && <VoiceClip key={detected + text} lang={detected || locale.split("-")[0]}
                        text={tooLarge ? "" : text} name={name + ".transcription"} />}
                    {tooLarge && <Text role="alert">{t("Le texte dépasse")} {DOCUMENT_MIB} {t("Mio en UTF-8.")}</Text>}
                </Grid>
                <Stack direction={["row", null, "column"]} flexShrink={0} justify="center" spacing={3}
                    gridColumn={["auto", null, "2"]} gridRow={["auto", null, "2"]}>
                    <Tooltip hasArrow label={t("Traduire")}>
                        <IconButton aria-label={t("Translate")} icon={<HiTranslate />} colorScheme="lingva"
                            w={["full", null, "auto"]} variant="outline"
                            isDisabled={!engine || !!busy || recording || !text.trim() || tooLarge}
                            onClick={() => {
                                attempted.current = JSON.stringify([pair, text, detected]);
                                void run("Traduction", signal => translate(text, signal));
                            }} />
                    </Tooltip>
                    {automatic && <AutoTranslateButton enabled={autoEnabled} isDisabled={!!busy || recording}
                        toggle={value => { attempted.current = ""; toggle(value); }} w={["full", null, "auto"]} />}
                </Stack>
                <Grid minW={0} rowGap={1} alignItems="center" gridRow={["auto", null, "1 / span 6"]}
                    templateRows={["auto", null, "subgrid"]}>
                    {visible && <LangSelect id="voice-target" aria-label={t("Target language")} langs={targets || {}}
                        value={target} isDisabled={!!busy || recording} onChange={event => setChosen(event.target.value)} />}
                    <Textarea aria-label={t("Traduction locale")} placeholder={t("Traduction")} minH="14rem" value={translation?.preview || ""} readOnly />
                    <CharacterCount count={translation?.preview.length ?? 0} />
                    <Button isDisabled={!translation} onClick={() => translation && outputName && download(outputName, translation.data)}>{t("Exporter la traduction")}</Button>
                    {speechEnabled && visible && <VoiceClip key={target + (translation?.preview || "")} automatic={!!translation?.preview}
                        lang={target} text={translation?.preview || ""} name={name + "." + target} />}
                </Grid>
            </Grid>
        </>}
        <Stack direction={["column", null, "row"]}>
            {queue.length > 0 && <Button colorScheme="lingva"
                isDisabled={!engine || (needsVision && !vision) || !!busy || finished.filter(f => f.pair === pair).length === queue.length}
                onClick={() => run("Traduction", translateQueue)}>{t(finished.some(f => f.pair === pair) ? "Reprendre" : "Traduire")}</Button>}
            {!queue.length && !audio && <Button colorScheme="lingva" isDisabled={!engine || !!busy || recording || (image ? !vision : !text.trim()) || tooLarge}
                onClick={() => run("Traduction", signal => translate(text, signal))}>{!audio && resume.current.pair === pair && resume.current.cache.size ? t("Reprendre") : t("Traduire")}</Button>}
            {!audio && !image && busy === "Traduction" && <Button onClick={togglePause}>{t(paused ? "Reprendre" : "Pause")}</Button>}
            {busy && <Button onClick={() => active.current?.abort()}>{t("Annuler")}</Button>}
            {!audio && translation && outputName && <Button onClick={() => download(outputName, translation.data)}>{t("Exporter la traduction")}</Button>}
        </Stack>
        {busy && <>
            <Progress colorScheme="lingva" size="sm" aria-label={t(busy)} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{t(busy)} {progress === undefined ? t("en cours…") : progress + " %"}{eta && " · ≈ " + eta + " s"}</Text>
        </>}
        {error && <Text role="alert">{translateError(error)}</Text>}
    </VStack>;
}
