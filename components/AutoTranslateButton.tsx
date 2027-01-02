import { useUI } from "../locales";
import { useState, useEffect, useCallback } from "react";
import { Box, Tooltip, IconButton, IconButtonProps } from "@chakra-ui/react";
import { FaBolt } from "react-icons/fa";
import { localGetItem, localSetItem } from "@utils/storage";

export function useAutomaticTranslation(key: string, allowed: boolean) {
    const [enabled, setEnabled] = useState<boolean>();
    useEffect(() => {
        const saved = localGetItem(key);
        setEnabled(saved === null ? key !== "isauto" : saved === "true");
    }, [key]);
    const toggle = useCallback((value: boolean) => {
        localSetItem(key, String(value));
        setEnabled(value);
    }, [key]);
    return { enabled: !!enabled && allowed, toggle };
}

type Props = Omit<IconButtonProps, "aria-label"> & {
    enabled: boolean, toggle: (value: boolean) => void
};

export default function AutoTranslateButton({ enabled, toggle, ...props }: Props) {
    const { t } = useUI();
    const hint = t(enabled ? "Désactiver la traduction automatique" : "Activer la traduction automatique");
    return <Tooltip hasArrow label={hint + ". " + t("help.autoText")}>
        <Box w={props.w}>
            <IconButton aria-label={hint + ". " + t("help.autoText")} aria-pressed={enabled} icon={<FaBolt />} colorScheme="lingva"
                variant={enabled ? "solid" : "outline"} onClick={() => toggle(!enabled)} {...props} />
        </Box>
    </Tooltip>;
}
