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
        if (ext === ".epub") throw new Error("Ouvrez cet EPUB dans « Traduire un livre ».");
        if (!documents.includes(ext) || !input.size || input.size > 16 * 1024 * 1024)
            throw new Error("Format invalide, fichier vide ou trop volumineux.");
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
        setFile(input);
    }

    async function translate(value: string, signal: AbortSignal) {
        setBusy("Traduction");
        setResult(undefined);
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, source, target }), "application/json", signal);
            return data.translation;
        }, (done, total) => setProgress(Math.floor(done * 100 / (total || 1))));
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }

    return <VStack w="full" align="stretch" spacing={4}>
        <Text fontSize="sm">TXT, SRT, VTT en UTF-8 ou DOCX · 16 Mio maximum</Text>
        <Input aria-label="Fichier texte" type="file" p={1}
            accept={documents.join(",")} isDisabled={!!busy}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Lecture", signal => select(input, signal));
            }} />
        {word && <Text fontSize="sm">Aperçu des fragments de texte. La mise en page est conservée dans le DOCX exporté.</Text>}
        <Stack direction={["column", null, "row"]}>
            <Textarea aria-label="Original" placeholder="Texte du fichier"
                minH="14rem" value={text} readOnly={!!word} isDisabled={!!busy} onChange={event => {
                    setText(event.target.value);
                    setResult(undefined);
                }} />
            <Textarea aria-label="Traduction locale" placeholder="Traduction" minH="14rem" value={translation?.preview || ""} readOnly />
        </Stack>
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!!busy || !text.trim()}
                onClick={() => run("Traduction", signal => translate(text, signal))}>Traduire</Button>
            {busy && <Button onClick={() => active.current?.abort()}>Annuler</Button>}
            {translation && <Button onClick={() => download(name + "." + target + "." + format, translation.data)}>Exporter la traduction</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={busy} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{busy} {progress === undefined ? "en cours…" : progress + " %"}</Text>
        </>}
        {error && <Text role="alert">{error}</Text>}
    </VStack>;
}
