import { useState, useEffect } from "react";
import { useColorModeValue, Box, Text, IconButton, Heading, Wrap, Stack, Link } from "@chakra-ui/react";
import { FaVolumeUp, FaStop } from "react-icons/fa";
import { useAudioFromBuffer } from "@hooks";
import { useUI } from "../locales";
import { code, Selection } from "@utils/lexical";

type Entry = {
    word: string, pos: string, senses: { glosses: string[] }[], translations: {word: string}[]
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
    const { t } = useUI();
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
    const equivalents = Array.from(new Set(entry.translations.map(x => x.word))).slice(0,6);
    return <Stack as="section" aria-label={t("Dictionary")} w="full" p={5} borderWidth="1px" rounded="xl" spacing={3}>
        <Heading size="sm" mb={3}>{t("Dictionary")}</Heading>
        <Wrap align="baseline">
            <Text as="strong" fontWeight="normal" fontSize="xl">{entry.word}</Text>
            {parts[entry.pos] && <Text fontSize="sm" opacity={0.75}>{t(parts[entry.pos])}</Text>}
            {entry.pos !== "intj" && listen(entry.word,from)}
        </Wrap>
        <Box pl={4}>
            {equivalents.length ? equivalents.map(w => <Wrap align="center" key={w} mb={1} spacing={1}>
                <Text color={ink}>{w}</Text>
                {entry.pos === "intj" && <Text fontSize="xs" opacity={0.75}>{t("interjection")}</Text>}
                {listen(w,to)}
            </Wrap>) : <Text>{entry.senses[0]?.glosses.join(" · ")}</Text>}
        </Box>
        <Text fontSize="xs" opacity={0.8}>
            <Link isExternal href={"https://" + result.edition + ".wiktionary.org/wiki/" + encodeURIComponent(entry.word)}>{t("Wiktionary contributors")}</Link>
            {" · "}<Link isExternal href="https://kaikki.org/dictionary/rawdata.html">Kaikki/Wiktextract</Link>
            {" · "}<Link isExternal href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Link>
        </Text>
    </Stack>;
}
