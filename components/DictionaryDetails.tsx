import { Box, Heading, Link, ListItem, OrderedList, Stack, Text, VStack } from "@chakra-ui/react";
import type { TranslationInfo } from "lingva-local";

const DictionaryDetails = ({ info }: { info: TranslationInfo }) => {
    const { definitions, examples, similar, extraTranslations, dictionary } = info;
    if (!definitions.length && !examples.length && !similar.length && !extraTranslations.length) return null;

    return (
        <VStack as="section" aria-label="Dictionary" align="stretch" w="full" spacing={4} pt={5}>
            <Heading as="h2" size="md">Dictionary</Heading>
            <Stack direction={["column", "column", "row"]} spacing={6} align="stretch">
                {!!definitions.length && <VStack flex={1} align="stretch" spacing={3}>
                    <Heading as="h3" size="sm">Definitions</Heading>
                    {definitions.map((group, index) => (
                        <Box key={`${group.type}-${index}`}>
                            <Text fontWeight="semibold" textTransform="capitalize" mb={1}>{group.type}</Text>
                            <OrderedList spacing={2} pl={2}>
                                {group.list.map((item, itemIndex) => (
                                    <ListItem key={itemIndex}>
                                        <Text>{item.definition}</Text>
                                        {item.field && <Text fontSize="sm">{item.field}</Text>}
                                        {item.example && <Text fontStyle="italic" fontSize="sm">{item.example}</Text>}
                                        {!!item.synonyms.length && <Text fontSize="sm">Synonyms: {item.synonyms.join(", ")}</Text>}
                                    </ListItem>
                                ))}
                            </OrderedList>
                        </Box>
                    ))}
                </VStack>}
                <VStack flex={1} align="stretch" spacing={3}>
                    {!!similar.length && <Box>
                        <Heading as="h3" size="sm" mb={1}>Synonyms and related words</Heading>
                        <Text>{similar.join(", ")}</Text>
                    </Box>}
                    {!!examples.length && <Box>
                        <Heading as="h3" size="sm" mb={1}>Examples</Heading>
                        {examples.map((example, index) => <Text key={index} fontStyle="italic">{example}</Text>)}
                    </Box>}
                    {!!extraTranslations.length && <Box>
                        <Heading as="h3" size="sm" mb={2}>Other translations</Heading>
                        {extraTranslations.map((group, index) => (
                            <Box key={`${group.type}-${index}`} mb={2}>
                                <Text textTransform="capitalize" fontWeight="semibold">{group.type}</Text>
                                {group.list.map((item, itemIndex) => <Text key={itemIndex}>{item.article ? `${item.article} ` : ""}{item.word}{item.meanings.length ? ` (${item.meanings.join(", ")})` : ""}</Text>)}
                            </Box>
                        ))}
                    </Box>}
                </VStack>
            </Stack>
            {dictionary && <Text color="gray.500" fontSize="xs">
                Dictionary in {dictionary.language} from <Link href={dictionary.source} isExternal textDecoration="underline">Wiktionary contributors</Link> under <Link href={dictionary.license} isExternal textDecoration="underline">CC BY-SA 4.0</Link> (formatted for Lingva).
                {dictionary.provider === "local" && <> Data extracted by <Link href="https://kaikki.org/dictionary/rawdata.html" isExternal textDecoration="underline">Kaikki/Wiktextract</Link>.</>}
            </Text>}
        </VStack>
    );
};

export default DictionaryDetails;
