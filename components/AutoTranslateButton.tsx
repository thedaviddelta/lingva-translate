import { useUI } from "../locales";
import { useState, useEffect, FC } from "react";
import { Box, Tooltip, IconButton } from "@chakra-ui/react";
import { FaBolt } from "react-icons/fa";
import { localGetItem, localSetItem } from "@utils/storage";

type Props = {
    onAuto: () => void,
    [key: string]: any
};

const initLocalStorage = () => {
    const initial = localGetItem("isauto");
    return initial ? initial === "true" : false;
};

const AutoTranslateButton: FC<Props> = ({ onAuto, googleDisabled, ...props }) => {
    const { t } = useUI();
    const [isAuto, setIsAuto] = useState(initLocalStorage);

    useEffect(() => {
        localSetItem("isauto", isAuto.toString());
    }, [isAuto]);

    useEffect(() => {
        isAuto && onAuto();
    }, [isAuto, onAuto]);

    const hint = t(googleDisabled ? "Traduction automatique désactivée pour Google" :
        isAuto ? "Désactiver la traduction automatique" : "Activer la traduction automatique");
    return (
        <Tooltip hasArrow label={hint}>
        <Box w={props.w}>
        <IconButton
            aria-label={hint} aria-pressed={isAuto}
            icon={<FaBolt />}
            colorScheme="lingva"
            variant={isAuto ? "solid" : "outline"}
            onClick={() => setIsAuto(current => !current)}
            {...props}
        />
        </Box>
        </Tooltip>
    );
};

export default AutoTranslateButton;
