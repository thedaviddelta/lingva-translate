import { useUI } from "../locales";
import { FC } from "react";
import { IconButton, Tooltip, useColorMode } from "@chakra-ui/react";
import { SunIcon, MoonIcon } from "@chakra-ui/icons";
import { useHotkeys } from "react-hotkeys-hook";

type Props = {
    [key: string]: any
};

const ColorModeToggler: FC<Props> = (props) => {
    const { t } = useUI();
    const { colorMode, toggleColorMode } = useColorMode();
    useHotkeys("ctrl+shift+l, command+shift+l", toggleColorMode, [toggleColorMode]);
    const hint = t(colorMode === "light" ? "Activer le thème sombre" : "Activer le thème clair");
    return (
        <Tooltip hasArrow label={hint}>
        <IconButton
            aria-label={hint}
            icon={colorMode === "light" ? <MoonIcon /> : <SunIcon />}
            colorScheme="lingva"
            onClick={toggleColorMode}
            {...props}
        />
        </Tooltip>
    );
};

export default ColorModeToggler;
