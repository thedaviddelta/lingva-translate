import { useUI } from "../locales";
import { Text, useColorModeValue } from "@chakra-ui/react";

export default function CharacterCount({ count, limit }: { count: number, limit?: number }) {
    const { t, locale } = useUI();
    const format = new Intl.NumberFormat(locale);
    const over = limit !== undefined && count > limit;
    const warning = useColorModeValue("red.700", "red.200");
    return <Text as="span" data-count={count} fontSize="sm" textAlign="right" minW={0}
        style={{ fontVariantNumeric: "tabular-nums" }} color={over ? warning : undefined} opacity={over ? 1 : 0.85}
        title={t("Espaces et retours à la ligne compris. Certains symboles, dont les emoji, comptent double.")}>
        {format.format(count)}{limit !== undefined && " / " + format.format(limit)} {count === 1 && !limit ? t("caractère") : t("caractères")}
        {" "}{over && t("· Limite dépassée")}
    </Text>;
}
