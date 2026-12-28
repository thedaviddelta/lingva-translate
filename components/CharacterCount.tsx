import { Text, useColorModeValue } from "@chakra-ui/react";

const format = new Intl.NumberFormat("en-US");
export default function CharacterCount({ count, limit }: { count: number, limit?: number }) {
    const over = limit !== undefined && count > limit;
    const warning = useColorModeValue("red.700", "red.200");
    return <Text as="span" data-count={count} fontSize="sm" textAlign="right" minW={0}
        style={{ fontVariantNumeric: "tabular-nums" }} color={over ? warning : undefined} opacity={over ? 1 : 0.85}
        title="Spaces and line breaks count. Some symbols, including emoji, count twice.">
        {format.format(count)}{limit !== undefined && " / " + format.format(limit)} {count === 1 && !limit ? "character" : "characters"}
        {over && " · Limit exceeded"}
    </Text>;
}
