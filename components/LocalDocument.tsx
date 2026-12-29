import CharacterCount from "./CharacterCount";
import { FILE_TEXT_LIMIT, REWRITE_LIMIT } from "@utils/limits";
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
        if (!audio && ext === ".epub") throw new Error("Open this EPUB in “Translate a book”.");
        if (!formats.includes(ext) || !input.size || input.size > 16 * 1024 * 1024)
            throw new Error("The file is empty, too large or in an unsupported format.");
        if (!audio) {
            const bytes = new Uint8Array(await input.arrayBuffer());
            signal.throwIfAborted();
            if (ext === ".docx") {
                try {
                    const plan = wordPlan(bytes);
                    setWord(plan);
                    setText(plan.original);
                } catch {
                    throw new Error("The DOCX file is damaged, too large or contains no translatable text.");
                }
            } else {
                let content: string;
                try {
                    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
                } catch {
                    throw new Error("Invalid encoding. Save the file as UTF-8.");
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
            "Send the transcript to Google? The audio file stays local." :
            "Send text from this document to Google? The file itself stays local.")) return;
        setBusy("Translation");
        setResult(undefined);
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, source, target, googleConfirmed }), "application/json", signal);
            return data.translation;
        }, (done, total) => setProgress(Math.floor(done * 100 / (total || 1))));
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }

    async function rewrite(input: string, signal: AbortSignal) {
        setBusy("Rewrite");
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
            if (options.style !== "off" && data.text.length <= REWRITE_LIMIT) value = await rewrite(data.text, signal);
            if (options.translate && engine !== "google-scraper") await translate(value, signal);
        });
    }

    return <VStack w="full" align="stretch" spacing={4}>
        {audio && <Dictation manualTranslation={engine === "google-scraper"} visible={visible} options={options} update={setOptions} busy={!!busy}
            onRecording={setRecording} onAudio={input => { setDictated(true); void transcribe(input); }} />}
        <Text fontSize="sm">{audio ? "WAV, MP3, FLAC, M4A or OGG · Up to 5 minutes and 16 MiB · Rewriting up to 3,000 characters" :
            "Up to 16 MiB · UTF-8 TXT, SRT or VTT (500,000 characters) or DOCX (40 MB uncompressed, 1,500 entries)"}</Text>
        {dictated && <Text fontSize="sm">Current source · Last dictation</Text>}
        <Input key={dictated ? "micro" : "file"} aria-label={audio ? "Audio file" : "Text file"} type="file" p={1}
            accept={formats.join(",")} isDisabled={!!busy || recording}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Reading", signal => select(input, signal), false);
            }} />
        {audio && <Stack direction={["column", null, "row"]}>
            <Button isDisabled={!file || !!busy || recording} onClick={() => file && transcribe(file)}>Transcribe</Button>
            {raw && options.style !== "off" && <Button isDisabled={text.length > REWRITE_LIMIT || !!busy || recording || !text.trim()}
                onClick={() => run("Rewrite", async signal => { await rewrite(text, signal); })}>Rewrite text</Button>}
            {raw && <Button isDisabled={!!busy || recording} onClick={() => {
                setText(raw);
                setResult(undefined);
            }}>Restore original transcript</Button>}
        </Stack>}
        {audio && options.style !== "off" && text.length > REWRITE_LIMIT && <Text role="alert">Rewriting is limited to 3,000 characters. You can still translate the transcript.</Text>}
        {audio && raw && <details><summary>Original transcript</summary><Text whiteSpace="pre-wrap">{raw}</Text></details>}
        {word && <Text fontSize="sm">Text preview. The exported DOCX retains its layout.</Text>}
        <Stack direction={["column", null, "row"]}>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label="Original" placeholder={audio ? "Editable transcript" : "File contents"}
                    minH="14rem" value={text} readOnly={!!word} isDisabled={!!busy} onChange={event => {
                        setText(event.target.value);
                        setResult(undefined);
                    }} />
                <CharacterCount count={text.length} limit={word ? undefined : FILE_TEXT_LIMIT} />
            </Stack>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label="Translated text" placeholder="Translation" minH="14rem" value={translation?.preview || ""} readOnly />
                <CharacterCount count={translation?.preview.length ?? 0} />
            </Stack>
        </Stack>
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!!busy || recording || !text.trim() || (!word && text.length > FILE_TEXT_LIMIT)}
                onClick={() => run("Translation", signal => translate(text, signal))}>Translate</Button>
            {busy && <Button onClick={() => active.current?.abort()}>Cancel</Button>}
            {audio && text && <Button onClick={() => download(name + ".transcription.txt", text)}>Export transcript</Button>}
            {translation && <Button onClick={() => download(name + "." + target + "." + format, translation.data)}>Export translation</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={busy} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{busy} {progress === undefined ? "in progress…" : progress + "%"}</Text>
        </>}
        {error && <Text role="alert">{error}</Text>}
    </VStack>;
}
