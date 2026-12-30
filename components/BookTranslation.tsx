import AutoTranslateButton, { useAutomaticTranslation } from "./AutoTranslateButton";
import Help from "./Help";
import { DOCUMENT_MIB, MEDIA_BYTES } from "@utils/limits";
import { isNllb } from "@utils/nllbVersions";
import FilePicker from "./FilePicker";
import { useUI } from "../locales";
import CharacterCount from "./CharacterCount";
import { isValidCode, LanguageType } from "lingva-scraper";
import { epubPlan, bookTokenSizes } from "@utils/epub";
import { useEffect, useMemo, useRef, useState } from "react";
import { download, post, useFileJob } from "@hooks/useFileJob";
import { Button, Checkbox,  Select, Progress, Stack, Text, VStack } from "@chakra-ui/react";

type Props = { visible: boolean, automatic: boolean, sources?: Record<string, string>, revision?: number, engine: string, source: string, target: string };
type Result = {
    pair: string, characters: number, data: Blob,
    review?: { path: string }[]
};

export default function BookTranslation({ visible, automatic, sources, revision = 0, engine, source, target }: Props) {
    const { t, locale, language, error: translateError } = useUI();
    const [size, setChunkSize] = useState(450);
    const [useContext, setUseContext] = useState(true);
    const supportsContext = !isNllb(engine) && engine !== "libretranslate" && engine !== "google-scraper" && engine !== "google-cloud";
    const chunkSize = !supportsContext && bookTokenSizes.includes(size) ? 1200 : size;
    const contextEnabled = supportsContext && useContext;
    const [file, setFile] = useState<File>();
    const [book, setBook] = useState<ReturnType<typeof epubPlan>>();
    const outline = useMemo(() => book?.breakdown(chunkSize, supportsContext) ?? [], [book, chunkSize, supportsContext]);
    const [chapter, setChapter] = useState("");
    const [resume, setResume] = useState("");
    const [fallback, setFallback] = useState(0);
    const [result, setResult] = useState<Result>();
    const pair = JSON.stringify([revision, engine, source, target, chunkSize, contextEnabled]);
    const { active, error, busy, paused, togglePause, checkpoint, progress, eta, setProgress, run } = useFileJob(pair);
    const translation = result?.pair === pair ? result : undefined;

    const { enabled, toggle } = useAutomaticTranslation("auto-books", automatic);
    const attempted = useRef("");
    function startTranslation() {
        attempted.current = pair;
        return run("Traduction", translate);
    }
    useEffect(() => {
        if (!visible || !enabled || !engine || busy || !book || !file || translation ||
            attempted.current === pair) return;
        const timer = setTimeout(startTranslation, 500);
        return () => clearTimeout(timer);
    }, [visible, enabled, engine, busy, book, file, translation, pair]);

    async function select(input: File | undefined, signal: AbortSignal) {
        attempted.current = "";
        setBook(undefined);
        setFile(undefined);
        setResult(undefined);
        setChapter("");
        setResume("");
        if (!input) return;
        if (!/\.epub$/i.test(input.name)) throw new Error(t("Choisissez un livre EPUB ou utilisez « Traduire des fichiers »."));
        if (!input.size || input.size > MEDIA_BYTES) throw new Error(t("Livre vide ou supérieur à 20 Mio.").replace("20", String(DOCUMENT_MIB)));
        const bytes = new Uint8Array(await input.arrayBuffer());
        signal.throwIfAborted();
        try {
            const { countTokens } = await import("gpt-tokenizer/encoding/cl100k_base");
            signal.throwIfAborted();
            setBook(epubPlan(bytes, text => countTokens(text, { disallowedSpecial: new Set<string>() })));
        } catch (error) {
            if (error instanceof Error && error.message.startsWith("EPUB")) throw error;
            throw new Error(t("Archive EPUB illisible ou endommagée."));
        }
        setFile(input);
    }

    async function translate(signal: AbortSignal) {
        if (!book) return;
        setResult(undefined);
        const from = source === "auto" && isValidCode(book.source, LanguageType.SOURCE)
            && sources?.[book.source] ? book.source : source;
        if (from === target) throw new Error(t("Choisissez une langue cible différente de celle du livre."));
        setResume(pair);
        const output = await book.translate(from, target, async (part, context) => {
            await checkpoint(signal);
            const send = async () => (await post("/api/local", JSON.stringify({ feature: "books", text: part, engine, context, source: from, target }), "application/json", signal, 3)).translation;
            return send();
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
        <Text fontSize="sm">{t("EPUB sans DRM · 20 Mio maximum · 200 Mio décompressés · 10 000 entrées maximum").replace("20", String(DOCUMENT_MIB))}</Text>
        <FilePicker filename={file?.name} aria-label={t("Livre EPUB")} type="file" p={1} accept=".epub" isDisabled={!!busy}
            onChange={event => {
                const input = event.target.files?.[0];
                run("Lecture", signal => select(input, signal), false);
            }} />
        <Stack direction={["column", null, "row"]} align={["stretch", null, "center"]} spacing={4}>
            <Help label="Taille maximale des passages"><Text as="label" htmlFor="book-size" fontSize="sm">{t("Taille maximale des passages")}</Text></Help>
            <Select id="book-size" width={["full", null, "auto"]} size="sm" isDisabled={!!busy}
                value={chunkSize} onChange={event => setChunkSize(Number(event.target.value))}>
                {supportsContext && bookTokenSizes.map(n => <option key={n} value={n}>{n} {t("tokens")} · cl100k_base</option>)}
                {[600, 900, 1200].map(n => <option key={n} value={n}>{n.toLocaleString(locale)} {t("caractères")}</option>)}
            </Select>
            {supportsContext && <Help label="Utiliser le contexte précédent"><Checkbox isChecked={useContext} isDisabled={!!busy}
                onChange={event => setUseContext(event.target.checked)}>{t("Utiliser le contexte précédent")}</Checkbox></Help>}
        </Stack>
        {book && <VStack align="stretch" spacing={1}>
            <Text fontWeight="bold">{book.title || file?.name}</Text>
            <Text fontSize="sm">{book.chapters} {t("documents dans l’ordre de lecture ·")} {book.total} {t("blocs ·")} {outline.reduce((sum, item) => sum + item.chunks, 0)} {t("passages · Langue du livre :")} {book.source ? language(book.source) : t("inconnue")}</Text>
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
                    </div>)}
                </VStack>
            </details>}
            {!busy && resume === pair && <Text fontSize="sm">{t("Reprise disponible tant que ce livre reste ouvert dans cet onglet.")}</Text>}
        </VStack>}
        {book && <Stack direction={["column", null, "row"]} spacing={4}>
            <Text>{t("Original")} · <CharacterCount count={book.characters} /></Text>
            {translation && <Text>{t("Traduction")} · <CharacterCount count={translation.characters} /></Text>}
        </Stack>}
        <Stack direction={["column", null, "row"]}>
            <Button colorScheme="lingva" isDisabled={!engine || !!busy || !book}
                onClick={startTranslation}>{!busy && resume === pair ? t("Reprendre") : t("Traduire")}</Button>
            {automatic && <AutoTranslateButton enabled={enabled} isDisabled={!!busy}
                toggle={value => { attempted.current = ""; toggle(value); }} />}
            {busy === "Traduction" && <Button onClick={togglePause}>{t(paused ? "Reprendre" : "Pause")}</Button>}
            {busy && <Button onClick={() => active.current?.abort()}>{t("Annuler")}</Button>}
            {translation && file && <Button onClick={() => download(file.name, translation.data)}>{t("Exporter la traduction")}</Button>}
        </Stack>
        {busy && <>
            {book && chapter && <Text fontSize="sm" overflowWrap="anywhere">{chapter}</Text>}
            <Progress aria-label={t(busy)} value={progress} isIndeterminate={progress === undefined} />
            <Text role="status">{t(busy)} {progress === undefined ? t("en cours…") : progress + " %"}{eta && " · ≈ " + eta + " s"}</Text>
        </>}
        {error && <Text role="alert">{translateError(error)}</Text>}
    </VStack>;
}
