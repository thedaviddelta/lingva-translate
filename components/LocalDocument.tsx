import BookTranslation from "./BookTranslation";
import FilePicker from "./FilePicker";
import { useUI } from "../locales";
import CharacterCount from "./CharacterCount";
import { DOCUMENT_MIB, passageLimit } from "@utils/limits";
import { useMemo, useRef, useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button,  Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";
import { DocumentPlan, textPlan, translatePlan, wordPlan } from "@utils/documents";

type Props = { revision?: number, engine: string, source: string, target: string };
type Result = {
    pair: string, preview: string, data: Blob,
};
const documents = [".txt", ".srt", ".vtt", ".docx", ".epub"];

export default function LocalDocument({ revision = 0, engine, source, target }: Props) {
    const { t, locale, error: translateError } = useUI();
    const fileInput = useRef<HTMLInputElement>(null);
    const formats = documents;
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
    const format = file?.name.split(".").pop()?.toLowerCase() || "txt";

    async function select(input: File | undefined, signal: AbortSignal) {
        setText("");
        setResult(undefined);
        setFile(undefined);
        setWord(undefined);
        setBom(false);
        if (!input) return;
        if (/\.epub$/i.test(input.name) && input.size && input.size <= DOCUMENT_MIB * 1048576) { setFile(input); return; }
        const ext = "." + input.name.split(".").pop()?.toLowerCase();
        if (!formats.includes(ext) || !input.size || input.size > DOCUMENT_MIB * 1024 * 1024)
            throw new Error(t("Format invalide, fichier vide ou trop volumineux."));
        {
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
        setBusy("Traduction");
        setResult(undefined);
        const output = await translatePlan(word || textPlan(value, format, bom), async part => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, source, target }), "application/json", signal);
            return data.translation;
        }, (done, total) => setProgress(Math.floor(done * 100 / (total || 1))), passageLimit(engine));
        signal.throwIfAborted();
        setResult({ pair, ...output });
    }


    if (file && format === "epub") return <BookTranslation input={file} engine={engine} source={source} target={target}
        close={() => void run("Fermer", signal => select(undefined, signal), false)} />;
    return <VStack w="full" align="stretch" spacing={4}>
        <Text fontSize="sm">{
            [DOCUMENT_MIB + " " + t("Mio maximum"), passageLimit(engine).toLocaleString(locale) + " " +
                t("caractères par requête maximum"), t("TXT, SRT, VTT en UTF-8 ou DOCX (40 Mo décompressés, 1 500 entrées)")].join(" · ")}</Text>
        <FilePicker filename={file?.name} ref={fileInput} aria-label={t("Fichier texte")} type="file" p={1}
            accept={formats.join(",")} isDisabled={!!busy}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Lecture", signal => select(input, signal), false);
            }} />
        {(file || text) && <Button whiteSpace="normal" h="auto" minH={10} py={2} overflowWrap="anywhere" isDisabled={!!busy} onClick={() => {
            if (fileInput.current) fileInput.current.value = "";
            void run("Fermer", signal => select(undefined, signal), false);
        }}>{t("Fermer le document et effacer la traduction")}</Button>}
        {word && <Text fontSize="sm">{t("Aperçu des fragments de texte. La mise en page est conservée dans le DOCX exporté.")}</Text>}
        <Stack direction={["column", null, "row"]}>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label={t("Original")} placeholder={t("Texte du fichier")}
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
            <Button colorScheme="lingva" isDisabled={!!busy || !text.trim() || tooLarge}
                onClick={() => run("Traduction", signal => translate(text, signal))}>{t("Traduire")}</Button>
            {busy && <Button onClick={() => active.current?.abort()}>{t("Annuler")}</Button>}
            {translation && <Button onClick={() => download(name + "." + target + "." + format, translation.data)}>{t("Exporter la traduction")}</Button>}
        </Stack>
        {busy && <>
            <Progress aria-label={t(busy)} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{t(busy)} {progress === undefined ? t("en cours…") : progress + " %"}</Text>
        </>}
        {error && <Text role="alert">{translateError(error)}</Text>}
    </VStack>;
}
