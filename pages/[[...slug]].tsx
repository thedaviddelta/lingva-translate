import BookTranslation from "@components/BookTranslation";
import { Button, Checkbox, Wrap, Text } from "@chakra-ui/react";
import { FaRegFileAlt, FaMicrophone, FaBookOpen } from "react-icons/fa";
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
import DictionaryDetails from "@components/DictionaryDetails";
import { HStack, IconButton, Stack, VStack } from "@chakra-ui/react";
import { FaExchangeAlt } from "react-icons/fa";
import { HiTranslate } from "react-icons/hi";
import { useHotkeys } from "react-hotkeys-hook";
import { CustomHead, LangSelect, TranslationArea } from "@components";
import { useToastOnLoad } from "@hooks";
import { extractSlug } from "@utils/slug";
import langReducer, { Actions, initialState, State } from "@utils/reducer";
import { localGetItem, localSetItem } from "@utils/storage";

const AutoTranslateButton = dynamic(() => import("@components/AutoTranslateButton"), { ssr: false });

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
    local?: boolean
}) & { availableLanguages?: AvailableLanguages };

const Page: NextPage<Props> = (props) => {
    const [
        { source, target, query, delayedQuery, translation, isLoading, pronunciation, audio },
        dispatch
    ] = useReducer(langReducer, initialState);

    const [engine, setEngine] = useState("libretranslate");
    const previousEngine = useRef("libretranslate");
    const [models, setModels] = useState<Record<string, string>>({});
    useEffect(() => {
        if (props.type === ResponseType.HOME && props.local && typeof fetch !== "undefined")
            fetch("/api/engines").then(r => r.json()).then(setModels).catch(() => setModels({}));
    }, [props]);
    const [mode, setMode] = useState(0);
    const [bookEngine, setBookEngine] = useState<string>();
    const [bookLanguages, bookDispatch] = useReducer(langReducer, initialState);
    const reading = mode === 3;
    function openMode(index: number) {
        if (index === 3 && bookEngine === undefined) {
            setBookEngine(engine);
            bookDispatch({ type: Actions.SET_ALL, payload: { state: { ...initialState, source, target, isLoading: false } } });
        }
        setMode(index);
    }
    const google = (reading ? bookEngine : engine) === "google-scraper";
    const lastRequest = useRef("");
    const [localInfo, setLocalInfo] = useState<TranslationInfo | null>(null);
    const [message, setMessage] = useState("");
    const router = useRouter();
    const availableLanguages = props.availableLanguages ?? languageList;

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
        const languages = reading ? bookLanguages : { source, target };
        const send = reading ? bookDispatch : dispatch;
        if (next !== "google-scraper" && (!availableLanguages.source[languages.source] ||
            !availableLanguages.target[languages.target])) {
            const fallback = availableLanguages.target[initialState.target] ? initialState.target :
                Object.keys(availableLanguages.target)[0] as LangCode<"target">;
            send({ type: Actions.SET_SOURCE, payload: { code: "auto" } });
            send({ type: Actions.SET_TARGET, payload: { code: fallback } });
        }
        if (reading) return setBookEngine(next);
        if (next === "google-scraper" && engine !== next) previousEngine.current = engine;
        setEngine(next);
        setField("translation", "");
        setField("audio", {});
        setField("pronunciation", {});
        setLocalInfo(null);
        setMessage("");
        lastRequest.current = "";
    }

    const changeRoute = useCallback(async (customQuery: string, automatic = false) => {
        if (mode !== 0 || isLoading || router.isFallback)
            return;
        if (!customQuery || customQuery === initialState.query)
            return;
        if (props.type === ResponseType.SUCCESS && customQuery === props.initial.query
         && source === props.initial.source && target === props.initial.target)
            return;

        if (engine === "google-scraper") {
            if (automatic || !window.confirm("Envoyer le texte saisi à Google pour le traduire en ligne ?")) return;
        } else {
            localSetItem(LanguageType.SOURCE, source);
            localSetItem(LanguageType.TARGET, target);
        }

        if (props.type === ResponseType.HOME && props.local) {
            const key = JSON.stringify({ source, target, query: customQuery, engine, googleConfirmed: engine === "google-scraper" });
            if (automatic && lastRequest.current === key) return;
            lastRequest.current = key;
            setField("isLoading", true);
            setMessage("");
            setLocalInfo(null);
            setField("translation", "");
            setField("audio", {});
            setField("pronunciation", {});
            try {
                const response = await fetch("/api/text", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: key
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error);
                setLocalInfo(data.info);
                setField("translation", data.translation);
                setField("audio", data.audio);
                setField("pronunciation", data.info?.pronunciation || {});
            } catch (error) {
                setMessage(error instanceof Error ? error.message : "Traduction impossible.");
            } finally {
                setField("isLoading", false);
            }
            return;
        }
        setField("isLoading", true);
        router.push(`/${source}/${target}/${encodeURIComponent(customQuery)}`);
    }, [engine, mode, isLoading, source, target, props, router, setField]);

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
        const timeoutId = setTimeout(() => setField("delayedQuery", query), 1000);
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
        title: "Unexpected error",
        description: props.type === ResponseType.ERROR ? props.errorMsg : undefined,
        updateDeps: props.type === ResponseType.ERROR ? props.initial : undefined
    });

    const details = props.type === ResponseType.SUCCESS ? props.info : localInfo;
    const detectedSource = details?.detectedSource;

    const canSwitch = !isLoading && (source !== "auto" || !!detectedSource);

    useHotkeys("ctrl+shift+s, command+shift+s, ctrl+shift+f, command+shift+f", () => (
        reading ? bookLanguages.source !== "auto" && bookDispatch({ type: Actions.SWITCH_LANGS, payload: {} }) :
            canSwitch && switchLanguages(detectedSource)
    ), [reading, bookLanguages.source, canSwitch, detectedSource, switchLanguages]);

    // parse existing code with opposite exceptions in order to flatten to the standards
    const queryLang = source === "auto" && !!detectedSource
        ? detectedSource
        : replaceExceptedCode(LanguageType.TARGET, source);
    const transLang = replaceExceptedCode(LanguageType.SOURCE, target);

    return (
        <>
            <CustomHead home={props.type === ResponseType.HOME} />

            <VStack px={[8, null, 24, 40]} w="full">
                {props.type === ResponseType.HOME && props.local && <Wrap justify="center" spacing={3}>
                    {["Traduire le texte", "Traduire des fichiers", "Transcrire l’audio", "Traduire un livre"].map((label, index) =>
                        <Button key={label} aria-pressed={mode === index} variant="outline"
                            colorScheme={mode === index ? "lingva" : "gray"}
                            leftIcon={[<HiTranslate key="text" />, <FaRegFileAlt key="file" />, <FaMicrophone key="audio" />, <FaBookOpen key="book" />][index]}
                            onClick={() => openMode(index)}>{label}</Button>)}
                </Wrap>}
                {props.type === ResponseType.HOME && props.local && <Wrap justify="center" align="center">
                    <label>Moteur <select aria-label="Moteur" disabled={isLoading} value={reading ? bookEngine : engine}
                        style={{ background: "transparent", maxWidth: "65vw", padding: 6 }}
                        onChange={event => chooseEngine(event.target.value)}>
                        <option value="libretranslate">LibreTranslate</option>
                        {models["google-scraper"] && <option value="google-scraper">Google historique · en ligne</option>}
                        {Object.entries({ ollama: "Ollama", lmstudio: "LM Studio", custom: "Serveur compatible OpenAI" })
                            .map(([id, name]) => <option key={id} value={id} disabled={!models[id]}>
                                {name} · {models[id] || "non configuré"}
                            </option>)}
                    </select></label>
                    {mode === 0 && models["google-scraper"] && <Checkbox
                        colorScheme="lingva" isChecked={google} isDisabled={isLoading}
                        onChange={event => chooseEngine(event.target.checked ? "google-scraper" : previousEngine.current)}>
                        Google Traduction
                    </Checkbox>}
                </Wrap>}
                {google && <Text fontSize="sm" textAlign="center">
                    Le scraper historique envoie le texte à Google par Internet après confirmation.
                    {mode === 2 && " La transcription reste locale. Cliquez sur Traduire pour l’envoyer."}
                </Text>}
                <HStack px={[1, null, 3, 4]} w="full">
                    <LangSelect
                        id="source" isDisabled={isLoading}
                        aria-label="Source language"
                        value={reading ? bookLanguages.source : source}
                        detectedSource={reading ? undefined : detectedSource}
                        onChange={e => reading ? bookDispatch({ type: Actions.SET_SOURCE, payload: { code: e.target.value } }) :
                            setLanguage(LanguageType.SOURCE, e.target.value)}
                        langs={google ? languageList.source : availableLanguages.source}
                    />
                    <IconButton
                        aria-label="Switch languages"
                        icon={<FaExchangeAlt />}
                        colorScheme="lingva"
                        variant="ghost"
                        onClick={() => reading ? bookDispatch({ type: Actions.SWITCH_LANGS, payload: {} }) : switchLanguages(detectedSource)}
                        isDisabled={reading ? bookLanguages.source === "auto" : !canSwitch}
                    />
                    <LangSelect
                        id="target" isDisabled={isLoading}
                        aria-label="Target language"
                        value={reading ? bookLanguages.target : target}
                        onChange={e => reading ? bookDispatch({ type: Actions.SET_TARGET, payload: { code: e.target.value } }) :
                            setLanguage(LanguageType.TARGET, e.target.value)}
                        langs={google ? languageList.target : availableLanguages.target}
                    />
                </HStack>
                <Stack direction={["column", null, "row"]} w="full" display={mode === 0 ? "flex" : "none"}>
                    <TranslationArea
                        id="query"
                        aria-label="Translation query"
                        placeholder="Text"
                        value={query}
                        onChange={e => isLoading || setField("query", e.target.value)}
                        onSubmit={() => changeRoute(query)}
                        lang={queryLang}
                        audio={audio.query}
                        pronunciation={pronunciation.query}
                    />
                    <Stack direction={["row", null, "column"]} justify="center" spacing={3} px={[2, null, "initial"]}>
                        <IconButton
                            aria-label="Translate"
                            icon={<HiTranslate />}
                            colorScheme="lingva"
                            variant="outline"
                            onClick={() => changeRoute(query)}
                            isDisabled={isLoading}
                            w={["full", null, "auto"]}
                        />
                        <AutoTranslateButton
                            isDisabled={isLoading || engine === "google-scraper"}
                            // runs on effect update
                            onAuto={useCallback(() => changeRoute(delayedQuery, true), [delayedQuery, changeRoute])}
                            w={["full", null, "auto"]}
                        />
                    </Stack>
                    <TranslationArea
                        id="translation"
                        aria-label="Translation result"
                        placeholder="Translation"
                        value={translation ?? ""}
                        readOnly={true}
                        lang={transLang}
                        audio={audio.translation}
                        canCopy={true}
                        isLoading={isLoading}
                        pronunciation={pronunciation.translation}
                    />
                </Stack>
                {[1, 2].map(index => <div key={index} hidden={mode !== index} style={{ width: "100%" }}>
                    <LocalDocument engine={engine} visible={mode === index} kind={index === 2 ? "audio" : "document"} source={source} target={target} />
                </div>)}
                {bookEngine !== undefined && <div hidden={!reading} style={{ width: "100%" }}>
                    <BookTranslation engine={bookEngine}
                        source={bookLanguages.source} target={bookLanguages.target} />
                </div>}
                {mode === 0 && message && <Text role="alert">{message}</Text>}
                {mode === 0 && details && <DictionaryDetails info={details} />}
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
                local: process.env.LINGVA_TRANSLATION_PROVIDER === "libretranslate" &&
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
