import { useState, useEffect } from "react";
import { useColorModeValue, Box, Text, IconButton, Heading, Wrap, Stack, Link } from "@chakra-ui/react";
import { FaVolumeUp, FaStop } from "react-icons/fa";
import { useAudioFromBuffer } from "@hooks";
import { catalogs, Locale, useUI } from "../locales";
import { code, Selection } from "@utils/lexical";

type Entry = {
    word: string, pos: string, ipa: string[], synonyms: string[],
    senses: { glosses: string[], examples: string[], synonyms: string[] }[], translations: {word: string}[]
};
type Result = {term: string, entries: Entry[], edition: string};
const parts: Record<string,string> = {
    noun: "nom", verb: "verbe", adj: "adjectif", adv: "adverbe", pron: "pronom",
    prep: "préposition", conj: "conjonction", intj: "interjection", name: "nom propre",
    article: "article", phrase: "Expression", det: "Déterminant"
};
function Listen({word, lang}: {word: string, lang: string}) {
    const { t } = useUI();
    const { playOrSave, isAudioPlaying, failed } = useAudioFromBuffer(undefined, lang, word);
    return <IconButton aria-label={t("Play audio") + " · " + word} size="xs" variant="ghost"
        colorScheme={failed ? "red" : "blue"} icon={isAudioPlaying ? <FaStop /> : <FaVolumeUp />}
        onClick={() => playOrSave()} />;
}

type Props = {
    source: string, target: string, query: string, translation: string, speech: boolean,
    selection?: Selection
};

export default function LexicalPanel({ source, target, query, translation, speech, selection }: Props) {
    const { t, language } = useUI();
    const ink = useColorModeValue("blue.700", "blue.200");
    const [reply, setReply] = useState<{body:string, data:Result | null}>();
    const reverse = !!selection?.reverse;
    const from = code(reverse ? target : source), to = code(reverse ? source : target);
    const body = selection && from !== "auto" && to !== "auto" ? JSON.stringify({
        source: from, target: to, terms: [selection.term], context: selection.context,
        other: (reverse ? query : translation).slice(0, 500)
    }) : "";
    useEffect(() => {
        if (!body) return;
        const c = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const r = await fetch("/api/dictionary", { method:"POST", headers:{"Content-Type":"application/json"},
                    body, signal:c.signal });
                if (!r.ok) return;
                const data = await r.json();
                if (!c.signal.aborted) setReply({body, data});
            } catch { /* Optional lookup never interrupts translation. */ }
        }, 120);
        return () => { clearTimeout(timer); c.abort(); };
    }, [body]);
    if (!body || reply?.body !== body) return null;
    const result = reply.data;
    const entry = result?.entries?.[0];
    if (!entry || !result) return selection ? <Text role="status">{t("Aucune entrée trouvée")}</Text> : null;
    const listen = (text: string, lang: string) => speech && ["fr","en","de","es","it","pt","ko","ja","zh"].includes(lang)
        && <Listen lang={lang} word={text} />;
    const labels: Record<string, string> = catalogs[from as Locale] || {};
    const local = (key: string) => labels[key] || t(key);
    const equivalents = Array.from(new Set(result.entries.flatMap(e => e.translations.map(x => x.word)))).slice(0, 10);
    const definitions = result.entries.filter(e => e.senses.length);
    return <Stack as="section" aria-label={t("Dictionary")} w="full" p={5} borderWidth="1px" rounded="xl" spacing={3} overflowWrap="anywhere">
        <Heading size="sm">{t("Dictionary")} · {language(from)} → {language(to)}</Heading>
        <Wrap align="center">
            <Text as="strong" lang={from} fontSize="xl">{entry.word}</Text>
            <Text fontSize="sm" opacity={0.8}>{entry.ipa.join(" · ")}</Text>
            {listen(entry.word, from)}
        </Wrap>
        <Stack direction={["column", "column", "row"]} spacing={5}>
            <Stack lang={from} flex={2} minW={0} spacing={3}>
                {definitions.length ? definitions.map((e, i) => <Box key={i}>
                    <Text fontWeight="semibold" color={ink}>{parts[e.pos] ? local(parts[e.pos]) : local("Definitions")}</Text>
                    {e.senses.map((sense, j) => <Box key={j} mt={1}>
                        <Text>{e.senses.length > 1 && (j + 1) + ". "}{sense.glosses.join(" · ")}</Text>
                        {sense.examples.map(example => <Text key={example} fontStyle="italic" fontSize="sm" opacity={0.85}>{example}</Text>)}
                        {!!sense.synonyms.length && <Text fontSize="sm">{local("Synonyms:")} {sense.synonyms.join(", ")}</Text>}
                    </Box>)}
                    {!!e.synonyms.length && <Text mt={1} fontSize="sm">{local("Synonyms:")} {e.synonyms.join(", ")}</Text>}
                </Box>) : <Text>{t("Definitions")} · {t("Aucune entrée trouvée")}</Text>}
            </Stack>
            {!!equivalents.length && <Box flex={1} minW={0}>
                <Text fontWeight="semibold" mb={1}>{t("Translation")} · {language(to)}</Text>
                {equivalents.map(w => <Wrap align="center" key={w} mb={1} spacing={1}>
                    <Text lang={to} color={ink}>{w}</Text>
                    {listen(w,to)}
                </Wrap>)}
            </Box>}
        </Stack>
        <Text fontSize="xs" opacity={0.8}>
            <Link isExternal href={"https://" + result.edition + ".wiktionary.org/wiki/" + encodeURIComponent(entry.word)}>{t("Wiktionary contributors")}</Link>
            {" · "}<Link isExternal href="https://kaikki.org/dictionary/rawdata.html">Kaikki/Wiktextract</Link>
            {" · "}<Link isExternal href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Link>
        </Text>
    </Stack>;
}
