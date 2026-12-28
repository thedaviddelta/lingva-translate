import Dictation from "./Dictation";
import { defaults, punctuate } from "@utils/voice";
import { useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button, Input, Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";
import { DocumentPlan, textPlan, translatePlan, wordPlan } from "@utils/documents";

type Props = { engine: string, kind: "document" | "audio", visible: boolean, source: string, target: string };
type Result = {
    pair: string, preview: string, data: Blob,
};
const audioTypes = [".wav", ".mp3", ".flac", ".m4a", ".ogg"];
const documents = [".txt", ".srt", ".vtt", ".docx"];

export default function LocalDocument({ engine, kind, visible, source, target }: Props) {
    const audio = kind === "audio";
    const formats = audio ? audioTypes : documents;
    const [options, setOptions] = useState(defaults);
    const [recording, setRecording] = useState(false);
    const [dictated, setDictated] = useState(false);
    const [raw, setRaw] = useState("");
    const [file, setFile] = useState<File>();
    const [bom, setBom] = useState(false);
    const [word, setWord] = useState<DocumentPlan>();
    const [text, setText] = useState("");
    const [result, setResult] = useState<Result>();
    const pair = JSON.stringify([engine, source, target]);
    const { active, error, busy, progress, setBusy, setProgress, run } = useFileJob(pair);
    const translation = result?.pair === pair ? result : undefined;
    const name = file?.name.replace(/\.[^.]+$/, "") || "document";
    const format = audio ? "txt" : file?.name.split(".").pop()?.toLowerCase() || "txt";

    async function select(input: File | undefined, signal: AbortSignal) {
        setText("");
        setDictated(false);
        setRaw("");
        setResult(undefined);
        setFile(undefined);
        setWord(undefined);
        setBom(false);
        if (!input) return;
        const ext = "." + input.name.split(".").pop()?.toLowerCase();
        if (!audio && ext === ".epub") throw new Error("Ouvrez cet EPUB dans « Traduire un livre ».");
        if (!formats.includes(ext) || !input.size || input.size > 16 * 1024 * 1024)
            throw new Error("Format invalide, fichier vide ou trop volumineux.");
        if (!audio) {
            const bytes = new Uint8Array(await input.arrayBuffer());
            signal.throwIfAborted();
            if (ext === ".docx") {
                try {
                    const plan = wordPlan(bytes);
                    setWord(plan);
                    setText(plan.original);
                } catch {
                    throw new Error("DOCX endommagé, trop volumineux ou sans texte exploitable.");
                }
            } else {
                let content: string;
                try {
                    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
                } catch {
                    throw new Error("Encodage invalide. Enregistrez le fichier en UTF-8.");
                }
                textPlan(content, ext.slice(1));
                setBom(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);
                setText(content);
            }
        }
        setFile(input);
    }

    async function translate(value: string, signal: AbortSignal) {
        const googleConfirmed = engine === "google-scraper";
        if (googleConfirmed && !window.confirm(audio ?
            "Envoyer la transcription à Google ? Le fichier audio reste local." :
            "Envoyer les passages de ce document à Google ? Le fichier lui-même reste local.")) return;
        setBusy("Traduction");
        setResult(undefined);
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, source, target, googleConfirmed }), "application/json", signal);
            return data.translation;
        }, (done, total) => setProgress(Math.floor(done * 100 / (total || 1))));
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }

    async function rewrite(input: string, signal: AbortSignal) {
        setBusy("Reformulation");
        const answer = await post("/api/rewrite", JSON.stringify({ text: input, style: options.style }), "application/json", signal);
        const value = punctuate(answer.text, options.punctuation);
        setText(value);
        setResult(undefined);
        return value;
    }

    function transcribe(input: File) {
        return run("Transcription", async signal => {
            setFile(input);
            setResult(undefined);
            const params = new URLSearchParams({ model: options.model, language: options.language });
            const data = await post("/api/transcribe?" + params, input, "application/octet-stream", signal);
            setRaw(data.text);
            let value = punctuate(data.text, options.punctuation);
            setText(value);
            if (options.style !== "off") value = await rewrite(data.text, signal);
            if (options.translate && engine !== "google-scraper") await translate(value, signal);
        });
    }

    return <VStack w="full" align="stretch" spacing={4}>
        {audio && <Dictation manualTranslation={engine === "google-scraper"} visible={visible} options={options} update={setOptions} busy={!!busy}
            onRecording={setRecording} onAudio={input => { setDictated(true); void transcribe(input); }} />}
        <Text fontSize="sm">{audio ? "WAV, MP3, FLAC, M4A ou OGG · 5 minutes · 16 Mio maximum" :
            "TXT, SRT, VTT en UTF-8 ou DOCX · 16 Mio maximum"}</Text>
        {dictated && <Text fontSize="sm">Source actuelle · Dernière dictée</Text>}
        <Input key={dictated ? "micro" : "file"} aria-label={audio ? "Fichier audio" : "Fichier texte"} type="file" p={1}
            accept={formats.join(",")} isDisabled={!!busy || recording}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Lecture", signal => select(input, signal));
            }} />
        {audio && <Stack direction={["column", null, "row"]}>
            <Button isDisabled={!file || !!busy || recording} onClick={() => file && transcribe(file)}>Transcrire</Button>
            {raw && options.style !== "off" && <Button isDisabled={!!busy || recording || !text.trim()}
                onClick={() => run("Reformulation", async signal => { await rewrite(text, signal); })}>Reformuler le texte</Button>}
            {raw && <Button isDisabled={!!busy || recording} onClick={() => {
                setText(raw);
                setResult(undefined);
            }}>Restaurer le texte brut</Button>}
        </Stack>}
        {audio && raw && <details><summary>Transcription brute</summary><Text whiteSpace="pre-wrap">{raw}</Text></details>}
        {word && <Text fontSize="sm">Aperçu des fragments de texte. La mise en page est conservée dans le DOCX exporté.</Text>}
        <Stack direction={["column", null, "row"]}>
            <Textarea aria-label="Original" placeholder={audio ? "Transcription modifiable" : "Texte du fichier"}
                minH="14rem" value={text} readOnly={!!word} isDisabled={!!busy} onChange={event => {
                    setText(event.target.value);
                    setResult(undefined);
                }} />
            <Textarea aria-label="Traduction locale" placeholder="Traduction" minH="14rem" value={translation?.preview || ""} readOnly />
        </Stack>
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!!busy || recording || !text.trim()}
                onClick={() => run("Traduction", signal => translate(text, signal))}>Traduire</Button>
            {busy && <Button onClick={() => active.current?.abort()}>Annuler</Button>}
            {audio && text && <Button onClick={() => download(name + ".transcription.txt", text)}>Exporter la transcription</Button>}
            {translation && <Button onClick={() => download(name + "." + target + "." + format, translation.data)}>Exporter la traduction</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={busy} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{busy} {progress === undefined ? "en cours…" : progress + " %"}</Text>
        </>}
        {error && <Text role="alert">{error}</Text>}
    </VStack>;
}
