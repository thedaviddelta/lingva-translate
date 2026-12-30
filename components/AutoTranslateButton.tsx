import { useUI } from "../locales";
import { useState, useEffect, useRef, useCallback } from "react";
import { Box, Tooltip, IconButton, IconButtonProps } from "@chakra-ui/react";
import { FaBolt } from "react-icons/fa";
import { localGetItem, localSetItem } from "@utils/storage";

export function useAutomaticTranslation(key: string, engine: string, visible: boolean, allowed: boolean) {
    const { t } = useUI();
    const [enabled, setEnabled] = useState<boolean>();
    const consent = useRef(false);
    useEffect(() => {
        const saved = localGetItem(key);
        setEnabled(saved === null ? key !== "isauto" : saved === "true");
    }, [key]);
    useEffect(() => { consent.current = false; }, [engine, visible, allowed]);
    const toggle = useCallback((value: boolean) => {
        consent.current = false;
        localSetItem(key, String(value));
        setEnabled(value);
    }, [key]);
    const allowGoogle = useCallback((automatic: boolean) => {
        if (consent.current) return true;
        const audio = key === "auto-audio";
        const accepted = window.confirm(automatic ? t(audio ? "auto.google.audio" : "auto.google.text") :
            t(audio ? "Envoyer la transcription à Google ? Le fichier audio reste local." :
                "Envoyer le texte saisi à Google pour le traduire en ligne ?"));
        if (automatic) {
            if (accepted) consent.current = true;
            else toggle(false);
        }
        return accepted;
    }, [key, t, toggle]);
    return { enabled: !!enabled && allowed, toggle, allowGoogle };
}

type Props = Omit<IconButtonProps, "aria-label"> & {
    enabled: boolean, toggle: (value: boolean) => void
};

export default function AutoTranslateButton({ enabled, toggle, ...props }: Props) {
    const { t } = useUI();
    const hint = t(enabled ? "Désactiver la traduction automatique" : "Activer la traduction automatique");
    return <Tooltip hasArrow label={hint}>
        <Box w={props.w}>
            <IconButton aria-label={hint} aria-pressed={enabled} icon={<FaBolt />} colorScheme="lingva"
                variant={enabled ? "solid" : "outline"} onClick={() => toggle(!enabled)} {...props} />
        </Box>
    </Tooltip>;
}
