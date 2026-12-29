import { useUI } from "../locales";
import { Box, Heading, Link, ListItem, OrderedList, Stack, Text, VStack } from "@chakra-ui/react";
import type { TranslationInfo } from "lingva-local";

const DictionaryDetails = ({ info }: { info: TranslationInfo }) => {
    const { t, language } = useUI();
    const parts: Record<string, string> = { noun: "nom", verb: "verbe", adjective: "adjectif", adverb: "adverbe",
        pronoun: "pronom", preposition: "préposition", conjunction: "conjonction", interjection: "interjection",
        article: "article", "proper noun": "nom propre" };
    const { definitions, examples, similar, extraTranslations, dictionary } = info;
    if (!definitions.length && !examples.length && !similar.length && !extraTranslations.length) return null;

    return (
        <VStack as="section" aria-label={t("Dictionary")} align="stretch" w="full" spacing={4} pt={5}>
            <Heading as="h2" size="md">{t("Dictionary")}</Heading>
            <Stack direction={["column", "column", "row"]} spacing={6} align="stretch">
                {!!definitions.length && <VStack flex={1} align="stretch" spacing={3}>
                    <Heading as="h3" size="sm">{t("Definitions")}</Heading>
                    {definitions.map((group, index) => (
                        <Box key={`${t(parts[group.type] || group.type)}-${index}`}>
                            <Text fontWeight="semibold" textTransform="capitalize" mb={1}>{t(parts[group.type] || group.type)}</Text>
                            <OrderedList spacing={2} pl={2}>
                                {group.list.map((item, itemIndex) => (
                                    <ListItem key={itemIndex}>
                                        <Text>{item.definition}</Text>
                                        {item.field && <Text fontSize="sm">{item.field}</Text>}
                                        {item.example && <Text fontStyle="italic" fontSize="sm">{item.example}</Text>}
                                        {!!item.synonyms.length && <Text fontSize="sm">{t("Synonyms:")} {item.synonyms.join(", ")}</Text>}
                                    </ListItem>
                                ))}
                            </OrderedList>
                        </Box>
                    ))}
                </VStack>}
                <VStack flex={1} align="stretch" spacing={3}>
                    {!!similar.length && <Box>
                        <Heading as="h3" size="sm" mb={1}>{t("Synonyms and related words")}</Heading>
                        <Text>{similar.join(", ")}</Text>
                    </Box>}
                    {!!examples.length && <Box>
                        <Heading as="h3" size="sm" mb={1}>{t("Examples")}</Heading>
                        {examples.map((example, index) => <Text key={index} fontStyle="italic">{example}</Text>)}
                    </Box>}
                    {!!extraTranslations.length && <Box>
                        <Heading as="h3" size="sm" mb={2}>{t("Other translations")}</Heading>
                        {extraTranslations.map((group, index) => (
                            <Box key={`${t(parts[group.type] || group.type)}-${index}`} mb={2}>
                                <Text textTransform="capitalize" fontWeight="semibold">{t(parts[group.type] || group.type)}</Text>
                                {group.list.map((item, itemIndex) => <Text key={itemIndex}>{item.article ? `${item.article} ` : ""}{item.word}{item.meanings.length ? ` (${item.meanings.join(", ")})` : ""}</Text>)}
                            </Box>
                        ))}
                    </Box>}
                </VStack>
            </Stack>
            {dictionary && <Text color="gray.500" fontSize="xs">
                {t("Dictionary in")} {language(dictionary.language)} {t("from")} <Link href={dictionary.source} isExternal textDecoration="underline">{t("Wiktionary contributors")}</Link> {t("under")} <Link href={dictionary.license} isExternal textDecoration="underline">CC BY-SA 4.0</Link> {t("(formatted for Lingva).")}
                {dictionary.provider === "local" && <> {t("Data extracted by")} <Link href="https://kaikki.org/dictionary/rawdata.html" isExternal textDecoration="underline">Kaikki/Wiktextract</Link>.</>}
            </Text>}
        </VStack>
    );
};

export default DictionaryDetails;
