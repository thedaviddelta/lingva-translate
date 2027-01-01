import Help from "../components/Help";
import { schedule } from "@utils/scheduler";
import { languages as menuLanguages, useUI } from "../locales";

const fullTarget = (code: string) => Object.prototype.hasOwnProperty.call(menuLanguages, code);
const fullTargets = (targets: Record<string, string>) =>
    Object.fromEntries(Object.entries(targets).filter(([code]) => fullTarget(code)));
import { isNllb, nllbVersions } from "@utils/nllbVersions";
import nllbCodes from "@utils/nllbLanguages.json";
import { textLimit, requestTooLarge, requestSizeError, REQUEST_BYTES } from "@utils/limits";
import { Button, Wrap, Text, Select, FormLabel } from "@chakra-ui/react";
import { FaRegFileAlt, FaMicrophone } from "react-icons/fa";
import LocalDocument from "@components/LocalDocument";
import { useRef, useState, useCallback, useEffect, useReducer } from "react";
import { GetStaticPaths, GetStaticProps, NextPage } from "next";
import { useRouter } from "next/router";
import dynamic from "next/dynamic";
import {
    getAvailableLanguages,
    AvailableLanguages,
    TranslationProviderError,
    languageList,
    LanguageType,
    replaceExceptedCode,
    isValidCode,
    TranslationInfo,
    LangCode
} from "lingva-local";
import { getEnrichedTranslation, getPronunciationAudio } from "@utils/translationServer";
import LexicalPanel from "@components/LexicalPanel";
import { pick, Selection } from "@utils/lexical";
import DictionaryDetails from "@components/DictionaryDetails";
import { Box, Tooltip, HStack, IconButton, Stack, VStack } from "@chakra-ui/react";
import { FaExchangeAlt } from "react-icons/fa";
import { HiTranslate } from "react-icons/hi";
import { useHotkeys } from "react-hotkeys-hook";
import { CustomHead, LangSelect, TranslationArea } from "@components";
import { useToastOnLoad } from "@hooks";
import { extractSlug } from "@utils/slug";
import langReducer, { Actions, initialState, State } from "@utils/reducer";
import { localGetItem, localSetItem } from "@utils/storage";

import AutoTranslateButton, { useAutomaticTranslation } from "@components/AutoTranslateButton";

export enum ResponseType {
    SUCCESS,
    ERROR,
    HOME
}

type Props = ({
    type: ResponseType.SUCCESS,
    translation: string,
    info: TranslationInfo | null,
    audio: {
        query: number[] | null,
        translation: number[] | null
    },
    initial: {
        source: LangCode<"source">,
        target: LangCode<"target">,
        query: string
    }
} | {
    type: ResponseType.ERROR,
    errorMsg: string,
    initial: {
        source: LangCode<"source">,
        target: LangCode<"target">,
        query: string
    }
} | {
    type: ResponseType.HOME,
    defaultEngine?: string
    local?: boolean
    speech?: boolean
}) & { availableLanguages?: AvailableLanguages };

const nllbLanguages = {
    source: Object.fromEntries(Object.entries(languageList.source).filter(([id]) => id === "auto" || id in nllbCodes)),
    target: Object.fromEntries(Object.entries(languageList.target).filter(([id]) => id in nllbCodes))
};

const Page: NextPage<Props> = (props) => {
    const { t, error: translateError } = useUI();
    const [
        { source, target, query, delayedQuery, translation, isLoading, pronunciation, audio },
        dispatch
    ] = useReducer(langReducer, initialState);

    const [manualExternal, setManualExternal] = useState(false);
    const [engine, setEngine] = useState(props.type === ResponseType.HOME ? props.defaultEngine === "google-scraper" || props.defaultEngine === "google-cloud" ? "libretranslate" : props.defaultEngine ?? "libretranslate" : "libretranslate");
    const [revisions, setRevisions] = useState<Record<string, number>>({});
    const [flags, setFlags] = useState<Record<string, boolean>>({});
    const [catalogFailed, setCatalogFailed] = useState(false);
    const [catalogReady, setCatalogReady] = useState(false);
    const [models, setModels] = useState<Record<string, string>>({});
    useEffect(() => {
        if (props.type !== ResponseType.HOME || !props.local) return;
        let sequence = 0;
        let previous = "";
        let whisper = "";
        const refresh = (event?: Event) => {
            const id = (event as CustomEvent<string> | undefined)?.detail;
            if (id) setRevisions(old => ({ ...old, [id]: (old[id] || 0) + 1 }));
            const request = ++sequence;
            fetch("/api/engines", { cache: "no-store" }).then(async r => {
                if (r.ok === false) throw Error();
                const available = await r.json();
                if (request !== sequence) return;
                const options = JSON.parse(r.headers?.get("X-Lingva-Options") || "{}");
                const voice = r.headers?.get("X-Lingva-Whisper") || "";
                const signature = JSON.stringify([options, available, voice]);
                if (signature === previous) return;
                if (previous && voice !== whisper) window.dispatchEvent(new Event("lingva-whisper"));
                previous = signature;
                whisper = voice;
                setFlags(options);
                setMode(current => (current === 1 ? options.files === false && options.books === false : current === 2 && options.audio === false) ? 0 : current);
                setModels(available);
                setCatalogReady(true);
                setCatalogFailed(false);
            }).catch(() => {
                if (request === sequence && !previous) setCatalogFailed(true);
            });
        };
        refresh();
        const timer = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
        window.addEventListener("lingva-engines", refresh);
        window.addEventListener("focus", refresh);
        return () => {
            sequence++;
            clearInterval(timer);
            window.removeEventListener("lingva-engines", refresh);
            window.removeEventListener("focus", refresh);
        };
    }, [props]);
    const [selectedWord, setSelectedWord] = useState<Selection>();
    const [mode, setMode] = useState(0);
    useEffect(() => {
        if (window.location.hash === "#dictation") setMode(2);
    }, []);
    const [documentEngine, setDocumentEngine] = useState<string>();
    const [documentLanguages, documentDispatch] = useReducer(langReducer, initialState);
    const fileMode = mode === 1;
    const fileLanguages = documentLanguages;
    const fileDispatch = documentDispatch;
    const selectedEngine = (mode === 1 ? documentEngine : engine) ?? engine;
    const fallback = (flags.libretranslate !== false ? "libretranslate" :
        nllbVersions.find(v => models[v.engine])?.engine) ||
        "";
    const activeEngine = catalogReady && (flags[selectedEngine] === false ||
        (selectedEngine !== "libretranslate" && !models[selectedEngine])) ? fallback : selectedEngine;
    function openMode(index: number) {
        if (index === 1 && documentEngine === undefined) {
            setDocumentEngine(engine);
            documentDispatch({ type: Actions.SET_ALL, payload: { state: { ...initialState, source, target, isLoading: false } } });
        }
        setMode(index);
    }
    const google = activeEngine === "google-scraper";
    const textJob = useRef<AbortController>();
    useEffect(() => () => textJob.current?.abort(), []);
    const lastRequest = useRef<{ query: string, pair: string }>();
    const [localInfo, setLocalInfo] = useState<TranslationInfo | null>(null);
    const [message, setMessage] = useState("");
    const router = useRouter();
    const availableLanguages = props.availableLanguages ?? languageList;
    const languagesFor = (id: string) => id === "libretranslate" ? availableLanguages :
        isNllb(id) ? nllbLanguages : languageList;
    const displayed = languagesFor(activeEngine);
    const fileTargets = fullTargets(displayed.target);
    const canSwapFile = fileLanguages.source in fileTargets;
    useEffect(() => {
        if (!fileMode || fileLanguages.target in fileTargets) return;
        const code = Object.keys(fileTargets).find(id => id !== fileLanguages.source);
        if (code) fileDispatch({ type: Actions.SET_TARGET, payload: { code } });
    }, [fileMode, fileLanguages, fileDispatch, displayed]);
    useEffect(() => {
        if (!catalogReady) return;
        const missing = (id?: string) => id !== undefined && (flags[id] === false || (id !== "libretranslate" && !models[id]));
        if (missing(engine) && engine !== fallback) {
            textJob.current?.abort();
            setEngine(fallback);
            setManualExternal(["ollama", "custom", "lmstudio"].includes(fallback));
            setMessage("");
            setLocalInfo(null);
            lastRequest.current = undefined;
            dispatch({ type: Actions.SET_FIELD, payload: { key: "translation", value: "" } });
        }
        if (missing(documentEngine)) setDocumentEngine(fallback);
        if (!fallback) return;
        const supported = languagesFor(fallback);
        const pairs = [
            [engine, { source, target }, dispatch],
            [documentEngine, documentLanguages, documentDispatch],
        ] as const;
        for (const [id, pair, send] of pairs) {
            if (!missing(id)) continue;
            if (!supported.source[pair.source]) send({ type: Actions.SET_SOURCE, payload: { code: "auto" } });
            if (!supported.target[pair.target]) send({ type: Actions.SET_TARGET,
                payload: { code: Object.keys(supported.target)[0] as LangCode<"target"> } });
        }
    }, [catalogReady, fallback, flags, models, engine, source, target, documentEngine, documentLanguages, availableLanguages]);

    const setField = useCallback(<T extends keyof State,>(key: T, value: State[T]) => (
        dispatch({ type: Actions.SET_FIELD, payload: { key, value }})
    ), []);

    const setAllFields = useCallback((state: State) => (
        dispatch({ type: Actions.SET_ALL, payload: { state }})
    ), []);

    const setLanguage = useCallback((type: typeof LanguageType[keyof typeof LanguageType], code: string) => (
        dispatch({
            type: type === LanguageType.SOURCE
                ? Actions.SET_SOURCE
                : Actions.SET_TARGET,
            payload: { code }
        })
    ), []);

    const switchLanguages = useCallback((detectedSource?: LangCode<"source">) => (
        dispatch({ type: Actions.SWITCH_LANGS, payload: { detectedSource } })
    ), []);

    function chooseEngine(next: string) {
        const languages = fileMode ? fileLanguages : { source, target };
        const send = fileMode ? fileDispatch : dispatch;
        const supported = languagesFor(next);
        const nextSource = supported.source[languages.source] ? languages.source : "auto";
        if (nextSource !== languages.source)
            send({ type: Actions.SET_FIELD, payload: { key: "source", value: nextSource } });
        if (!supported.target[languages.target]) {
            const fallback = [initialState.target, ...Object.keys(supported.target)]
                .find(code => code !== nextSource && code in supported.target);
            if (fallback) send({ type: Actions.SET_FIELD, payload: { key: "target", value: fallback } });
        }
        if (mode === 1) return setDocumentEngine(next);
        setManualExternal(false);
        setEngine(next);
        setField("translation", "");
        setField("audio", {});
        setField("pronunciation", {});
        setLocalInfo(null);
        setMessage("");
        lastRequest.current = undefined;
    }

    const managed = props.type === ResponseType.HOME && props.local;
    const autoAllowed = flags.automatic !== false && activeEngine === engine && !manualExternal;
    const { enabled: autoEnabled, toggle: toggleAuto } = useAutomaticTranslation(
        managed ? "auto-text" : "isauto", autoAllowed);

    const changeRoute = useCallback(async (customQuery: string, automatic = false) => {
        if (engine !== activeEngine || (automatic && (manualExternal || flags.automatic === false)) || !engine || mode !== 0 || isLoading || router.isFallback)
            return;
        if (props.type === ResponseType.HOME && props.local && customQuery.length > textLimit(engine)) return;
        if (!customQuery || customQuery === initialState.query)
            return;
        if (props.type === ResponseType.SUCCESS && customQuery === props.initial.query
         && source === props.initial.source && target === props.initial.target)
            return;

        const pair = JSON.stringify([engine, source, target, revisions[engine]]);
        if (automatic && lastRequest.current?.query === customQuery && lastRequest.current.pair === pair) return;
        if (engine !== "google-scraper") {
            localSetItem(LanguageType.SOURCE, source);
            localSetItem(LanguageType.TARGET, target);
        }

        if (props.type === ResponseType.HOME && props.local) {
            lastRequest.current = { query: customQuery, pair };
            const key = customQuery.length > REQUEST_BYTES ? "" :
                JSON.stringify({ source, target, query: customQuery, deferAudio: true, engine });
            if (!key || requestTooLarge(key)) {
                setMessage(requestSizeError);
                setField("translation", "");
                setLocalInfo(null);
                setField("audio", {});
                setField("pronunciation", {});
                return;
            }
            setField("isLoading", true);
            setMessage("");
            setLocalInfo(null);
            setField("translation", "");
            setField("audio", {});
            setField("pronunciation", {});
            const controller = new AbortController();
            textJob.current?.abort();
            textJob.current = controller;
            try {
                const response = await schedule(0, controller.signal, () => fetch("/api/text", {
                    signal: controller.signal,
                    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: key
                }));
                if (response.status === 413) throw new Error(requestSizeError);
                const data = await response.json();
                if (!response.ok) throw new Error(data.error);
                if (controller.signal.aborted) return;
                setLocalInfo(data.info);
                setField("translation", data.translation);
                setField("audio", data.audio);
                setField("pronunciation", data.info?.pronunciation || {});
            } catch (error) {
                if (controller.signal.aborted) return;
                setMessage(error instanceof Error ? error.message : t("Traduction impossible."));
            } finally {
                if (!controller.signal.aborted) setField("isLoading", false);
            }
            return;
        }
        setField("isLoading", true);
        router.push(`/${source}/${target}/${encodeURIComponent(customQuery)}`);
    }, [activeEngine, manualExternal, flags.automatic, engine, mode, isLoading, source, target, props, router, setField, t, revisions]);

    useEffect(() => {
        if (router.isFallback)
            return;

        if (props.type === ResponseType.HOME) {
            const localSource = localGetItem(LanguageType.SOURCE);
            const localTarget = localGetItem(LanguageType.TARGET);

            return setAllFields({
                ...initialState,
                source: isValidCode(localSource, LanguageType.SOURCE) && !!availableLanguages.source[localSource]
                    ? localSource
                    : availableLanguages.source[initialState.source] ? initialState.source : "auto",
                target: isValidCode(localTarget, LanguageType.TARGET) && !!availableLanguages.target[localTarget]
                    ? localTarget
                    : availableLanguages.target[initialState.target] ? initialState.target : Object.keys(availableLanguages.target)[0] as LangCode<"target">,
                isLoading: false
            });
        }

        if (props.type === ResponseType.ERROR)
            return setAllFields({
                ...initialState,
                ...props.initial,
                delayedQuery: props.initial.query,
                isLoading: false
            });

        setAllFields({
            ...props.initial,
            delayedQuery: props.initial.query,
            translation: props.translation,
            isLoading: false,
            pronunciation: props.info?.pronunciation ?? {},
            audio: {
                query: props.audio.query ?? undefined,
                translation: props.audio.translation ?? undefined
            }
        });
    }, [props, router, setAllFields, availableLanguages]);

    useEffect(() => {
        const timeoutId = setTimeout(() => setField("delayedQuery", query), 650);
        return () => clearTimeout(timeoutId);
    }, [query, setField]);

    useEffect(() => {
        const handler = (url: string) => {
            url === router.asPath || setField("isLoading", true);

            if (url !== "/")
                return;
            setLanguage(LanguageType.SOURCE, initialState.source);
            localSetItem(LanguageType.SOURCE, initialState.source);
            setLanguage(LanguageType.TARGET, initialState.target);
            localSetItem(LanguageType.TARGET, initialState.target);
        };
        router.events.on("beforeHistoryChange", handler);
        return () => router.events.off("beforeHistoryChange", handler);
    }, [router, setLanguage, setField]);

    useToastOnLoad({
        status: "error",
        title: t("Unexpected error"),
        description: props.type === ResponseType.ERROR ? translateError(props.errorMsg) : undefined,
        updateDeps: props.type === ResponseType.ERROR ? props.initial : undefined
    });

    const details = props.type === ResponseType.SUCCESS ? props.info : localInfo;
    const detectedSource = details?.detectedSource;

    const canSwitch = !isLoading && (source !== "auto" || !!detectedSource);

    useHotkeys("ctrl+shift+s, command+shift+s, ctrl+shift+f, command+shift+f", () => (
        fileMode ? canSwapFile && fileDispatch({ type: Actions.SWITCH_LANGS, payload: {} }) :
            canSwitch && switchLanguages(detectedSource)
    ), [fileMode, fileDispatch, canSwapFile, canSwitch, detectedSource, switchLanguages]);

    // parse existing code with opposite exceptions in order to flatten to the standards
    const queryLang = source === "auto" && !!detectedSource
        ? detectedSource
        : replaceExceptedCode(LanguageType.TARGET, source);
    const localSpeech = props.type === ResponseType.HOME && props.local && props.speech && flags.speech !== false;
    const transLang = replaceExceptedCode(LanguageType.SOURCE, target);
    useEffect(() => setSelectedWord(undefined), [query, translation, source, target, engine, mode]);
    function lookupEvents(reverse: boolean) {
        if (!managed || flags.dictionary === false) return {};
        const select = (el: HTMLTextAreaElement) =>
            setSelectedWord(pick(el.value, el.selectionStart, el.selectionEnd, reverse));
        return {
            onClick: (e: React.MouseEvent<HTMLTextAreaElement>) => select(e.currentTarget)
        };
    }

    useEffect(() => {
        if (autoEnabled && mode === 0 && query.trim() && query === delayedQuery)
            void changeRoute(query, true);
    }, [autoEnabled, mode, query, delayedQuery, changeRoute]);
    if (managed && !catalogReady) return <>
        <CustomHead home />
        <Text role="status">{catalogFailed ? t("Inventaire indisponible.") : t("Chargement…")}</Text>
    </>;
    if (managed && flags.libretranslate === false && !Object.keys(models).length)
        return <><CustomHead home /><Text role="status">{t("Aucun moteur disponible.")}</Text></>;
    const engineOptions = <>
        {!activeEngine && <option value="" disabled>{t("Choisir un moteur")}</option>}
        {flags.libretranslate !== false && <option value="libretranslate">{t("LibreTranslate · local")}</option>}
        {nllbVersions.filter(v => models[v.engine]).map(v =>
            <option key={v.engine} value={v.engine}>{v.name} · {t("local")}</option>)}
        {models["google-scraper"] && <option value="google-scraper">{t("Google Traduction · en ligne")}</option>}
        {Object.entries({ ollama: "Ollama", lmstudio: "LM Studio", custom: "API compatible OpenAI" })
            .filter(([id]) => models[id])
            .map(([id, name]) => <option key={id} value={id}>
                {t(name)} · {models[id]}
            </option>)}
    </>;
    return (
        <>
            <CustomHead home={props.type === ResponseType.HOME} />

            <VStack px={[8, null, 24, 40]} w="full">
                {props.type === ResponseType.HOME && props.local && <Wrap justify="center" spacing={3} w={["full", "auto"]}>
                    {["Traduire le texte", "Traduire des fichiers", "Transcrire l’audio"].map((label, index) =>
                        (index === 0 || (index === 1 ? flags.files !== false || flags.books !== false : flags.audio !== false)) && <Button key={label} aria-pressed={mode === index} w={["full", "auto"]} minW={0} overflowWrap="anywhere" whiteSpace="normal" h="auto" minH={10} py={2} variant={mode === index ? "solid" : "outline"}
                            colorScheme={mode === index ? "lingva" : "gray"}
                            leftIcon={[<HiTranslate key="text" />, <FaRegFileAlt key="file" />, <FaMicrophone key="audio" />][index]}
                            onClick={() => openMode(index)}>{t(label)}</Button>)}
                </Wrap>}
                {props.type === ResponseType.HOME && props.local && mode !== 2 && <Wrap justify="center" align="center">
                    <label style={{ textAlign: "center", maxWidth: "100%" }}>{t("Moteur")} <select aria-label={t("Moteur")} disabled={isLoading} value={activeEngine}
                        style={{ background: "transparent", maxWidth: "100%", padding: 6 }}
                        onChange={event => chooseEngine(event.target.value)}>
                        {engineOptions}
                    </select></label>
                </Wrap>}
                {catalogReady && !activeEngine && <Text role="status">{t("Aucun moteur local disponible. Choisissez un moteur de traduction.")}</Text>}
                {google && <Text fontSize="sm" textAlign="center">
                    {t(["google.text", "google.files", "google.audio"][mode])}
                </Text>}
                {mode !== 2 && <HStack px={[0, null, 3, 4]} spacing={[1, 2]} w="full">
                    <LangSelect
                        id="source" isDisabled={isLoading}
                        aria-label={t("Source language")}
                        value={fileMode ? fileLanguages.source : source}
                        detectedSource={fileMode ? undefined : detectedSource}
                        onChange={e => fileMode ? fileDispatch({ type: Actions.SET_SOURCE, payload: { code: e.target.value } }) :
                            setLanguage(LanguageType.SOURCE, e.target.value)}
                        langs={displayed.source}
                    />
                    <Tooltip hasArrow shouldWrapChildren label={t("Switch languages")}>
                    <IconButton
                        aria-label={t("Switch languages")}
                        icon={<FaExchangeAlt />}
                        colorScheme="lingva"
                        variant="ghost"
                        onClick={() => fileMode ? fileDispatch({ type: Actions.SWITCH_LANGS, payload: {} }) : switchLanguages(detectedSource)}
                        isDisabled={fileMode ? !canSwapFile : !canSwitch}
                    />
                    </Tooltip>
                    <LangSelect
                        id="target" isDisabled={isLoading}
                        aria-label={t("Target language")}
                        value={fileMode ? fileLanguages.target : target}
                        onChange={e => fileMode ? fileDispatch({ type: Actions.SET_TARGET, payload: { code: e.target.value } }) :
                            setLanguage(LanguageType.TARGET, e.target.value)}
                        langs={fileMode ? fileTargets : displayed.target}
                    />
                </HStack>}
                <Stack direction={["column", null, "row"]} w="full" display={mode === 0 ? "flex" : "none"}>
                    <TranslationArea
                        id="query"
                        {...lookupEvents(false)}
                        countLimit={props.type === ResponseType.HOME && props.local && Number.isFinite(textLimit(engine)) ? textLimit(engine) : undefined}
                        aria-label={t("Translation query")}
                        placeholder={t("Text")}
                        value={query}
                        onChange={e => {
                            if (isLoading && !textJob.current) return;
                            if (textJob.current) {
                                textJob.current.abort();
                                textJob.current = undefined;
                                lastRequest.current = undefined;
                                setField("isLoading", false);
                                setField("translation", "");
                                setField("audio", {});
                                setLocalInfo(null);
                            }
                            setField("query", e.target.value);
                        }}
                        onSubmit={() => changeRoute(query)}
                        lang={queryLang}
                        hideSpeech={managed && !localSpeech}
                        audio={audio.query}
                        speechLang={localSpeech && queryLang !== "auto" ? queryLang : undefined}
                        pronunciation={pronunciation.query}
                    />
                    <Stack direction={["row", null, "column"]} flexShrink={0} justify="center" spacing={3} px={[2, null, "initial"]}>
                        <Tooltip hasArrow label={t("Traduire le texte saisi")}>
                        <Box w={["full", null, "auto"]}>
                        <IconButton
                            aria-label={t("Translate")}
                            icon={<HiTranslate />}
                            colorScheme="lingva"
                            variant="outline"
                            onClick={() => changeRoute(query)}
                            isDisabled={!engine || isLoading || (props.type === ResponseType.HOME && props.local && query.length > textLimit(engine))}
                            w={["full", null, "auto"]}
                        />
                        </Box>
                        </Tooltip>
                        {autoAllowed && <AutoTranslateButton
                            isDisabled={isLoading}
                            enabled={autoEnabled} toggle={toggleAuto}
                            w={["full", null, "auto"]}
                        />}
                    </Stack>
                    <TranslationArea
                        id="translation"
                        {...lookupEvents(true)}
                        aria-label={t("Translation result")}
                        placeholder={t("Translation")}
                        value={translation ?? ""}
                        readOnly={true}
                        lang={transLang}
                        hideSpeech={managed && !localSpeech}
                        audio={fullTarget(target) ? audio.translation : undefined}
                        speechLang={localSpeech && fullTarget(target) ? target : undefined}
                        canCopy={true}
                        isLoading={isLoading}
                        pronunciation={fullTarget(target) ? pronunciation.translation : undefined}
                    />
                </Stack>
                {[1, 2].map(index => (index === 1 ? flags.files !== false || flags.books !== false : flags.audio !== false) && <div key={index} hidden={mode !== index} style={{ width: "100%" }}>
                    <LocalDocument books={flags.books !== false} files={flags.files !== false}
                        sources={languagesFor(documentEngine ?? engine).source} model={models[index === 1 ? documentEngine ?? engine : engine]} automatic={!manualExternal && flags.automatic !== false} speechEnabled={flags.speech !== false} revision={revisions[index === 1 ? documentEngine ?? engine : engine]}
                        engineControl={index === 2 && mode === 2 && props.type === ResponseType.HOME && props.local && <div>
                            <Help label="Moteur"><FormLabel htmlFor="voice-engine" m={0} fontSize="sm">{t("Moteur")}</FormLabel></Help>
                            <Select id="voice-engine" mt={1} value={activeEngine} isDisabled={isLoading}
                                onChange={event => chooseEngine(event.target.value)}>
                                {engineOptions}
                            </Select>
                        </div>}
                        engine={index === 1 ? documentEngine ?? engine : engine}
                        visible={mode === index} kind={index === 2 ? "audio" : "document"}
                        targets={index === 2 ? fullTargets(languagesFor(engine).target) : undefined}
                        source={index === 1 ? documentLanguages.source : "auto"}
                        target={index === 1 ? documentLanguages.target : target} />
                </div>)}
                {mode === 0 && message && <Text role="alert">{translateError(message)}</Text>}
                {mode === 0 && fullTarget(target) && flags.dictionary !== false && (managed ?
                    <LexicalPanel source={source === "auto" ? detectedSource || "auto" : source} target={target}
                        query={query} translation={translation || ""} speech={!!localSpeech} selection={selectedWord} /> :
                    details && <DictionaryDetails info={details} />)}
            </VStack>
        </>
    );
};

export default Page;

export const getStaticPaths: GetStaticPaths = async () => ({
    paths: [
        {
            params: { slug: [] }
        }
    ],
    fallback: true
});

export const getStaticProps: GetStaticProps<Props> = async ({ params }) => {
    const availableLanguages = await getAvailableLanguages().catch(() => languageList);
    if (!params?.slug || !Array.isArray(params.slug))
        return {
            props: {
                type: ResponseType.HOME,
                speech: process.env.LINGVA_AUDIO_MODE !== "off",
                defaultEngine: process.env.LINGVA_DEFAULT_ENGINE || process.env.LINGVA_TRANSLATION_PROVIDER || "google-scraper",
                local: (process.env.LINGVA_MANAGED === "1" || process.env.LINGVA_TRANSLATION_PROVIDER === "libretranslate") &&
                    process.env.LINGVA_DICTIONARY_MODE !== "wiktionary" &&
                    process.env.LINGVA_AUDIO_MODE !== "legacy" && process.env.LINGVA_ENABLE_LEGACY_AUDIO !== "true",
                availableLanguages
            },
            revalidate: 60
        };

    const { source, target, query } = extractSlug(params.slug);

    if (!query)
        return {
            notFound: true
        };

    if (!source || !target)
        return {
            redirect: {
                destination: `/${source ?? "auto"}/${target ?? "en"}/${query}`,
                permanent: true
            }
        };

    if (!isValidCode(source, LanguageType.SOURCE) || !isValidCode(target, LanguageType.TARGET))
        return {
            notFound: true
        };

    const initial = { source, target, query };

    const result = await getEnrichedTranslation(source, target, query).catch(error => error instanceof TranslationProviderError ? error : new TranslationProviderError("An error occurred while retrieving the translation"));
    if (result instanceof TranslationProviderError)
        return {
            props: {
                type: ResponseType.ERROR,
                errorMsg: result.message,
                initial,
                availableLanguages
            },
            revalidate: 1
        };

    const { translation, info } = result;

    const audioSource = source === "auto" && info?.detectedSource
        ? info.detectedSource
        : source;
    const parsedAudioSource = replaceExceptedCode(LanguageType.TARGET, audioSource);

    const [audioQuery, audioTranslation] = await Promise.all([
        audioSource === "auto" ? Promise.resolve(null) : getPronunciationAudio(parsedAudioSource, query),
        getPronunciationAudio(target, translation)
    ]);

    const audio = {
        query: audioQuery,
        translation: audioTranslation
    };

    return {
        props: {
            type: ResponseType.SUCCESS,
            translation,
            info,
            audio,
            initial,
            availableLanguages
        },
        revalidate: !info?.dictionary && process.env.LINGVA_DICTIONARY_MODE !== "off" && query.length <= 64 && query.trim().split(/\s+/).length <= 3 ? 60 : 2 * 30 * 24 * 60 * 60
    };
};
