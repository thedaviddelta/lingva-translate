import FilePicker from "./FilePicker";
import { useUI } from "../locales";
import CharacterCount from "./CharacterCount";
import { isValidCode, LanguageType } from "lingva-local";
import { epubPlan } from "@utils/epub";
import { useMemo, useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button, Checkbox,  Select, Progress, Stack, Text, Textarea, VStack } from "@chakra-ui/react";

type Props = { revision?: number, engine: string, source: string, target: string };
type Result = {
    pair: string, characters: number, preview: string, data: Blob,
    review?: { path: string, original: string, translation: string }[]
};

export default function BookTranslation({ revision = 0, engine, source, target }: Props) {
    const { t, locale, language, error: translateError } = useUI();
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
    const pair = JSON.stringify([revision, engine, source, target, chunkSize, contextEnabled]);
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
        if (!/\.epub$/i.test(input.name)) throw new Error(t("Choisissez un livre EPUB ou utilisez « Traduire des fichiers »."));
        if (!input.size || input.size > 64 * 1024 * 1024) throw new Error(t("Livre vide ou supérieur à 64 Mio."));
        const bytes = new Uint8Array(await input.arrayBuffer());
        signal.throwIfAborted();
        try {
            setBook(epubPlan(bytes));
        } catch (error) {
            if (error instanceof Error && error.message.startsWith("EPUB")) throw error;
            throw new Error(t("Archive EPUB illisible ou endommagée."));
        }
        setFile(input);
    }

    async function translate(signal: AbortSignal) {
        if (!book) return;
        const googleConfirmed = engine === "google-scraper";
        if (googleConfirmed && !window.confirm(t("Envoyer les passages de ce livre à Google pour cette traduction ? Les images et le fichier EPUB restent locaux."))) return;
        setResult(undefined);
        const from = source === "auto" && (googleConfirmed ? isValidCode(book.source, LanguageType.SOURCE) : ["en", "fr"].includes(book.source)) ? book.source : source;
        if (from === target) throw new Error(t("Choisissez une langue cible différente de celle du livre."));
        setResume(pair);
        const output = await book.translate(from, target, async (part, context) => {
            const data = await post("/api/local", JSON.stringify({ text: part, engine, googleConfirmed, context, source: from, target }), "application/json", signal);
            return data.translation;
        }, (done, total, path) => {
            setChapter(done + " / " + total + " · " + (path || t("Vérification de l’archive")));
            setProgress(Math.floor(done * 100 / total));
        }, signal, engine, { chunkSize, useContext: contextEnabled, revision });
        signal.throwIfAborted();
        setFallback(output.fallback);
        setResult({ pair, ...output });
        setResume("");
    }

    return <VStack w="full" align="stretch" spacing={4}>
        <Text fontSize="sm">{t("EPUB sans DRM · 64 Mio maximum · 200 Mio décompressés · 10 000 entrées maximum")}</Text>
        <FilePicker filename={file?.name} aria-label={t("Livre EPUB")} type="file" p={1} accept=".epub" isDisabled={!!busy}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Lecture", signal => select(input, signal), false);
            }} />
        <Stack direction={["column", null, "row"]} align={["stretch", null, "center"]} spacing={4}>
            <Text as="label" htmlFor="book-size" fontSize="sm">{t("Taille maximale des passages")}</Text>
            <Select id="book-size" width={["full", null, "auto"]} size="sm" isDisabled={!!busy}
                value={chunkSize} onChange={event => setChunkSize(Number(event.target.value))}>
                {[600, 900, 1200].map(n => <option key={n} value={n}>{n.toLocaleString(locale)} {t("caractères")}</option>)}
            </Select>
            {supportsContext && <Checkbox isChecked={useContext} isDisabled={!!busy}
                onChange={event => setUseContext(event.target.checked)}>{t("Utiliser le contexte précédent")}</Checkbox>}
        </Stack>
        {book && <VStack align="stretch" spacing={1}>
            <Text fontWeight="bold">{book.title || file?.name}</Text>
            <Text fontSize="sm">{book.chapters} {t("documents dans l’ordre de lecture ·")} {book.total} {t("blocs ·")} {outline.reduce((sum, item) => sum + item.chunks, 0)} {t("passages · Langue du livre :")} {book.source ? language(book.source) : t("inconnue")}</Text>
            <Text fontSize="sm">{t("Aperçu limité à 5 000 caractères. Les compteurs couvrent tous les passages du livre. Les balises, styles et illustrations sont conservés dans le fichier exporté.")}</Text>
            <details>
                <summary>{t("Découpage du livre par section")}</summary>
                {outline.map(item => <Text key={item.path} fontSize="sm" overflowWrap="anywhere">
                    {item.path} · {item.count} {t("blocs ·")} {item.chunks} {t("passages")}</Text>)}
                {contextEnabled && <Text fontSize="sm">{t("Le modèle reçoit la fin de la traduction précédente pour garder le contexte.")}</Text>}
            </details>
            {book.fixed && <Text fontSize="sm">{t("Mise en page fixe. Une traduction plus longue peut dépasser les cadres d’origine.")}</Text>}
            {translation && <Text role="status">{t("EPUB prêt ·")} {fallback === 0 ? t("Aucun passage signalé") :
                fallback === 1 ? t("1 passage formaté à relire") : fallback + " " + t("passages formatés à relire")}.</Text>}
            {!!translation?.review?.length && <details>
                <summary>{t("Passages à relire (")}{translation.review.length})</summary>
                <VStack align="stretch" maxH="18rem" overflowY="auto" spacing={3}>
                    {translation.review.map((item, index) => <div key={index}>
                        <Text fontWeight="bold" fontSize="sm" overflowWrap="anywhere">{item.path}</Text>
                        <Text fontSize="sm">{item.original}</Text>
                        <Text>{item.translation}</Text>
                    </div>)}
                </VStack>
            </details>}
            {!busy && resume === pair && <Text fontSize="sm">{t("Reprise disponible tant que ce livre reste ouvert dans cet onglet.")}</Text>}
        </VStack>}
        <Stack direction={["column", null, "row"]}>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label={t("Livre original")} placeholder={t("Aperçu du livre")} minH="14rem" value={book?.original || ""} readOnly />
                <CharacterCount count={book?.characters ?? 0} />
            </Stack>
            <Stack flex="1" minW={0} spacing={1}>
                <Textarea aria-label={t("Livre traduit")} placeholder={t("Traduction")} minH="14rem" value={translation?.preview || ""} readOnly />
                <CharacterCount count={translation?.characters ?? 0} />
            </Stack>
        </Stack>
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!!busy || !book}
                onClick={() => run("Traduction", translate)}>{!busy && resume === pair ? t("Reprendre") : t("Traduire")}</Button>
            {busy && <Button onClick={() => active.current?.abort()}>{t("Annuler")}</Button>}
            {translation && <Button onClick={() => download(name + "." + target + ".epub", translation.data)}>{t("Exporter la traduction")}</Button>}
        </Stack>
        {busy && <>
            {book && chapter && <Text fontSize="sm" overflowWrap="anywhere">{chapter}</Text>}
            <Progress aria-label={t(busy)} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{t(busy)} {progress === undefined ? t("en cours…") : progress + " %"}</Text>
        </>}
        {error && <Text role="alert">{translateError(error)}</Text>}
    </VStack>;
}
