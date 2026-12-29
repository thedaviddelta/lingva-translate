import CharacterCount from "./CharacterCount";
import { isValidCode, LanguageType } from "lingva-local";
import { epubPlan } from "@utils/epub";
import { useMemo, useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button, Checkbox, Input, Select, Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";

type Props = { engine: string, source: string, target: string };
type Result = {
    pair: string, characters: number, preview: string, data: Blob,
    review?: { path: string, original: string, translation: string }[]
};

export default function BookTranslation({ engine, source, target }: Props) {
    const [chunkSize, setChunkSize] = useState(1200);
    const [useContext, setUseContext] = useState(true);
    const supportsContext = engine !== "libretranslate" && engine !== "google-scraper";
    const contextEnabled = supportsContext && useContext;
    const [file, setFile] = useState<File>();
    const [book, setBook] = useState<ReturnType<typeof epubPlan>>();
    const outline = useMemo(() => book?.breakdown(chunkSize) ?? [], [book, chunkSize]);
    const [chapter, setChapter] = useState("");
    const [resume, setResume] = useState("");
    const [fallback, setFallback] = useState(0);
    const [result, setResult] = useState<Result>();
    const pair = JSON.stringify([engine, source, target, chunkSize, contextEnabled]);
    const { active, error, busy, progress, setProgress, run } = useFileJob(pair);
    const translation = result?.pair === pair ? result : undefined;
    const name = file?.name.replace(/\.[^.]+$/, "") || "document";

    async function select(input: File | undefined, signal: AbortSignal) {
        setBook(undefined);
        setFile(undefined);
        setResult(undefined);
        setChapter("");
        setResume("");
        if (!input) return;
        if (!/\.epub$/i.test(input.name)) throw new Error("Choose an EPUB book or use “Translate files”.");
        if (!input.size || input.size > 64 * 1024 * 1024) throw new Error("The book is empty or larger than 64 MiB.");
        const bytes = new Uint8Array(await input.arrayBuffer());
        signal.throwIfAborted();
        try {
            setBook(epubPlan(bytes));
        } catch (error) {
            if (error instanceof Error && error.message.startsWith("EPUB")) throw error;
            throw new Error("The EPUB archive is unreadable or damaged.");
        }
        setFile(input);
    }

    async function translate(signal: AbortSignal) {
        if (!book) return;
        const googleConfirmed = engine === "google-scraper";
        if (googleConfirmed && !window.confirm("Send passages from this book to Google for translation? The images and EPUB file stay local.")) return;
        setResult(undefined);
        const from = source === "auto" && (googleConfirmed ? isValidCode(book.source, LanguageType.SOURCE) : ["en", "fr"].includes(book.source)) ? book.source : source;
        if (from === target) throw new Error("Choose a target language different from the book’s language.");
        setResume(pair);
        const output = await book.translate(from, target, async (part, context) => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, googleConfirmed, context, source: from, target }), "application/json", signal);
            return data.translation;
        }, (done, total, path) => {
            setChapter(done + " / " + total + " · " + (path || "Checking the archive"));
            setProgress(Math.floor(done * 100 / total));
        }, signal, engine, { chunkSize, useContext: contextEnabled });
        signal.throwIfAborted();
        setFallback(output.fallback);
        setResult({ pair, ...output });
        setResume("");
    }

    return <VStack w="full" align="stretch" spacing={4}>
        <Text fontSize="sm">DRM-free EPUB · 64 MiB maximum · 200 MiB uncompressed · Up to 10,000 entries</Text>
        <Input aria-label="EPUB book" type="file" p={1} accept=".epub" isDisabled={!!busy}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Reading", signal => select(input, signal), false);
            }} />
        <Stack direction={["column", null, "row"]} align={["stretch", null, "center"]} spacing={4}>
            <Text as="label" htmlFor="book-size" fontSize="sm">Maximum passage length</Text>
            <Select id="book-size" width={["full", null, "auto"]} size="sm" isDisabled={!!busy}
                value={chunkSize} onChange={event => setChunkSize(Number(event.target.value))}>
                {[600, 900, 1200].map(n => <option key={n} value={n}>{n} characters</option>)}
            </Select>
            {supportsContext && <Checkbox isChecked={useContext} isDisabled={!!busy}
                onChange={event => setUseContext(event.target.checked)}>Use previous context</Checkbox>}
        </Stack>
        {book && <VStack align="stretch" spacing={1}>
            <Text fontWeight="bold">{book.title || file?.name}</Text>
            <Text fontSize="sm">{book.chapters} documents in reading order · {book.total} blocks · {outline.reduce((sum, item) => sum + item.chunks, 0)} passages · Book language: {book.source || "unknown"}</Text>
            <Text fontSize="sm">Preview limited to 5,000 characters. Counts cover the entire book. The exported file retains markup, styles and illustrations.</Text>
            <details>
                <summary>Passage breakdown by section</summary>
                {outline.map(item => <Text key={item.path} fontSize="sm" overflowWrap="anywhere">
                    {item.path} · {item.count} blocks · {item.chunks} passages</Text>)}
                {contextEnabled && <Text fontSize="sm">The model receives the end of the previous translation for context.</Text>}
            </details>
            {book.fixed && <Text fontSize="sm">Fixed layout. Longer translations may overflow the original text boxes.</Text>}
            {translation && <Text role="status">EPUB ready · {fallback === 0 ? "No passages flagged" :
                fallback === 1 ? "1 formatted passage to review" : fallback + " formatted passages to review"}.</Text>}
            {!!translation?.review?.length && <details>
                <summary>Passages to review ({translation.review.length})</summary>
                <VStack align="stretch" maxH="18rem" overflowY="auto" spacing={3}>
                    {translation.review.map((item, index) => <div key={index}>
                        <Text fontWeight="bold" fontSize="sm" overflowWrap="anywhere">{item.path}</Text>
                        <Text fontSize="sm">{item.original}</Text>
                        <Text>{item.translation}</Text>
                    </div>)}
                </VStack>
            </details>}
            {!busy && resume === pair && <Text fontSize="sm">You can resume while this book remains open in this tab.</Text>}
        </VStack>}
        <Stack direction={["column", null, "row"]}>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label="Original book" placeholder="Book preview" minH="14rem" value={book?.original || ""} readOnly />
                <CharacterCount count={book?.characters ?? 0} />
            </Stack>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label="Translated book" placeholder="Translation" minH="14rem" value={translation?.preview || ""} readOnly />
                <CharacterCount count={translation?.characters ?? 0} />
            </Stack>
        </Stack>
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!!busy || !book}
                onClick={() => run("Translation", translate)}>{!busy && resume === pair ? "Resume" : "Translate"}</Button>
            {busy && <Button onClick={() => active.current?.abort()}>Cancel</Button>}
            {translation && <Button onClick={() => download(name + "." + target + ".epub", translation.data)}>Export translation</Button>}
        </Stack>
        {busy && <>
            {book && chapter && <Text fontSize="sm" overflowWrap="anywhere">{chapter}</Text>}
            <Progress aria-label={busy} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{busy} {progress === undefined ? "in progress…" : progress + "%"}</Text>
        </>}
        {error && <Text role="alert">{error}</Text>}
    </VStack>;
}
