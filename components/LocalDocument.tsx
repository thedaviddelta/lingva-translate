import CharacterCount from "./CharacterCount";
import { FILE_TEXT_LIMIT } from "@utils/limits";
import { useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button, Input, Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";
import { DocumentPlan, textPlan, translatePlan, wordPlan } from "@utils/documents";

type Props = { source: string, target: string };
type Result = {
    pair: string, preview: string, data: Blob,
};
const documents = [".txt", ".srt", ".vtt", ".docx"];

export default function LocalDocument({ source, target }: Props) {
    const engine = "libretranslate";
    const [file, setFile] = useState<File>();
    const [bom, setBom] = useState(false);
    const [word, setWord] = useState<DocumentPlan>();
    const [text, setText] = useState("");
    const [result, setResult] = useState<Result>();
    const pair = JSON.stringify([engine, source, target]);
    const { active, error, busy, progress, setBusy, setProgress, run } = useFileJob(pair);
    const translation = result?.pair === pair ? result : undefined;
    const name = file?.name.replace(/\.[^.]+$/, "") || "document";
    const format = file?.name.split(".").pop()?.toLowerCase() || "txt";

    async function select(input: File | undefined, signal: AbortSignal) {
        setText("");
        setResult(undefined);
        setFile(undefined);
        setWord(undefined);
        setBom(false);
        if (!input) return;
        const ext = "." + input.name.split(".").pop()?.toLowerCase();
        if (ext === ".epub") throw new Error("Open this EPUB in “Translate a book”.");
        if (!documents.includes(ext) || !input.size || input.size > 16 * 1024 * 1024)
            throw new Error("The file is empty, too large or in an unsupported format.");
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
        setFile(input);
    }

    async function translate(value: string, signal: AbortSignal) {
        setBusy("Translation");
        setResult(undefined);
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, source, target }), "application/json", signal);
            return data.translation;
        }, (done, total) => setProgress(Math.floor(done * 100 / (total || 1))));
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }

    return <VStack w="full" align="stretch" spacing={4}>
        <Text fontSize="sm">Up to 16 MiB · UTF-8 TXT, SRT or VTT (500,000 characters) or DOCX (40 MB uncompressed, 1,500 entries)</Text>
        <Input aria-label="Text file" type="file" p={1}
            accept={documents.join(",")} isDisabled={!!busy}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Reading", signal => select(input, signal), false);
            }} />
        {word && <Text fontSize="sm">Text preview. The exported DOCX retains its layout.</Text>}
        <Stack direction={["column", null, "row"]}>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label="Original" placeholder="File contents"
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
            <Button colorScheme="lingva" isDisabled={!!busy || !text.trim() || (!word && text.length > FILE_TEXT_LIMIT)}
                onClick={() => run("Translation", signal => translate(text, signal))}>Translate</Button>
            {busy && <Button onClick={() => active.current?.abort()}>Cancel</Button>}
            {translation && <Button onClick={() => download(name + "." + target + "." + format, translation.data)}>Export translation</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={busy} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{busy} {progress === undefined ? "in progress…" : progress + "%"}</Text>
        </>}
        {error && <Text role="alert">{error}</Text>}
    </VStack>;
}
