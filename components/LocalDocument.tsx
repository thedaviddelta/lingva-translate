import FilePicker from "./FilePicker";
import { useUI } from "../locales";
import CharacterCount from "./CharacterCount";
import { DOCUMENT_MIB, passageLimit, REWRITE_LIMIT } from "@utils/limits";
import Dictation from "./Dictation";
import { defaults, punctuate } from "@utils/voice";
import { useMemo, useRef, useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button,  Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";
import { DocumentPlan, textPlan, translatePlan, wordPlan } from "@utils/documents";

type Props = { revision?: number, engine: string, kind: "document" | "audio", visible: boolean, source: string, target: string };
type Result = {
    pair: string, preview: string, data: Blob,
};
const audioTypes = [".wav", ".mp3", ".flac", ".m4a", ".ogg"];
const documents = [".txt", ".srt", ".vtt", ".docx"];

export default function LocalDocument({ revision = 0, engine, kind, visible, source, target }: Props) {
    const { t, locale, error: translateError } = useUI();
    const audio = kind === "audio";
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
    const [result, setResult] = useState<Result>();
    const pair = JSON.stringify([revision, engine, source, target]);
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
        if (!audio && ext === ".epub") throw new Error(t("Ouvrez cet EPUB dans « Traduire un livre »."));
        if (!formats.includes(ext) || !input.size || input.size > (audio ? 16 : DOCUMENT_MIB) * 1024 * 1024)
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
            t("Envoyer la transcription à Google ? Le fichier audio reste local.") :
            t("Envoyer les passages de ce document à Google ? Le fichier lui-même reste local."))) return;
        setBusy("Traduction");
        setResult(undefined);
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, source, target, googleConfirmed }), "application/json", signal);
            return data.translation;
        }, (done, total) => setProgress(Math.floor(done * 100 / (total || 1))), passageLimit(engine));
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
            if (options.style !== "off" && data.text.length <= REWRITE_LIMIT) value = await rewrite(data.text, signal);
            if (options.translate && engine !== "google-scraper") await translate(value, signal);
        });
    }

    return <VStack w="full" align="stretch" spacing={4}>
        {audio && <Dictation manualTranslation={engine === "google-scraper"} visible={visible} options={options} update={setOptions} busy={!!busy}
            onRecording={setRecording} onAudio={input => { setDictated(true); void transcribe(input); }} />}
        <Text fontSize="sm">{audio ? t("WAV, MP3, FLAC, M4A ou OGG · 5 minutes · 16 Mio maximum · Reformulation limitée à 3 000 caractères") :
            [DOCUMENT_MIB + " " + t("Mio maximum"), passageLimit(engine).toLocaleString(locale) + " " +
                t("caractères par requête maximum"), t("TXT, SRT, VTT en UTF-8 ou DOCX (40 Mo décompressés, 1 500 entrées)")].join(" · ")}</Text>
        {dictated && <Text fontSize="sm">{t("Source actuelle · Dernière dictée")}</Text>}
        <FilePicker filename={file?.name} ref={fileInput} key={dictated ? "micro" : "file"} aria-label={audio ? t("Fichier audio") : t("Fichier texte")} type="file" p={1}
            accept={formats.join(",")} isDisabled={!!busy || recording}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Lecture", signal => select(input, signal), false);
            }} />
        {!audio && (file || text) && <Button isDisabled={!!busy} onClick={() => {
            if (fileInput.current) fileInput.current.value = "";
            void run("Fermer", signal => select(undefined, signal), false);
        }}>{t("Fermer le document et effacer la traduction")}</Button>}
        {audio && <Stack direction={["column", null, "row"]}>
            <Button isDisabled={!file || !!busy || recording} onClick={() => file && transcribe(file)}>{t("Transcrire")}</Button>
            {raw && options.style !== "off" && <Button isDisabled={text.length > REWRITE_LIMIT || !!busy || recording || !text.trim()}
                onClick={() => run("Reformulation", async signal => { await rewrite(text, signal); })}>{t("Reformuler le texte")}</Button>}
            {raw && <Button isDisabled={!!busy || recording} onClick={() => {
                setText(raw);
                setResult(undefined);
            }}>{t("Restaurer le texte brut")}</Button>}
        </Stack>}
        {audio && options.style !== "off" && text.length > REWRITE_LIMIT && <Text role="alert">{t("Reformulation limitée à 3 000 caractères. Vous pouvez toujours traduire la transcription.")}</Text>}
        {audio && raw && <details><summary>{t("Transcription brute")}</summary><Text whiteSpace="pre-wrap">{raw}</Text></details>}
        {word && <Text fontSize="sm">{t("Aperçu des fragments de texte. La mise en page est conservée dans le DOCX exporté.")}</Text>}
        <Stack direction={["column", null, "row"]}>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label={t("Original")} placeholder={audio ? t("Transcription modifiable") : t("Texte du fichier")}
                    minH="14rem" value={text} readOnly={!!word} isDisabled={!!busy} onChange={event => {
                        setText(event.target.value);
                        setResult(undefined);
                    }} />
                <CharacterCount count={text.length} />
                {tooLarge && <Text role="alert">{t("Le texte dépasse")} {DOCUMENT_MIB} {t("Mio en UTF-8.")}</Text>}
            </Stack>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label={t("Traduction locale")} placeholder={t("Traduction")} minH="14rem" value={translation?.preview || ""} readOnly />
                <CharacterCount count={translation?.preview.length ?? 0} />
            </Stack>
        </Stack>
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!!busy || recording || !text.trim() || tooLarge}
                onClick={() => run("Traduction", signal => translate(text, signal))}>{t("Traduire")}</Button>
            {busy && <Button onClick={() => active.current?.abort()}>{t("Annuler")}</Button>}
            {audio && text && <Button onClick={() => download(name + ".transcription.txt", text)}>{t("Exporter la transcription")}</Button>}
            {translation && <Button onClick={() => download(name + "." + target + "." + format, translation.data)}>{t("Exporter la traduction")}</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={t(busy)} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{t(busy)} {progress === undefined ? t("en cours…") : progress + " %"}</Text>
        </>}
        {error && <Text role="alert">{translateError(error)}</Text>}
    </VStack>;
}
