import { useUI } from "../locales";
import { FC, ChangeEvent } from "react";
import { Box, Select } from "@chakra-ui/react";
import { LangCode } from "lingva-local";

type Props = {
    value: string,
    onChange: (e: ChangeEvent<any>) => void,
    langs: {
        [code in LangCode]?: string
    },
    detectedSource?: LangCode<"source">,
    [key: string]: any
};

const LangSelect: FC<Props> = ({ value, onChange, langs, detectedSource, ...props }) => {
    const { language } = useUI();
    const label = (code: string, name?: string) =>
        language(code, name) + (code === "auto" && detectedSource ? " (" + language(detectedSource, langs[detectedSource]) + ")" : "");

    // Native selects cannot wrap the displayed value. Keep the native picker
    // and let a separate label size the control, including auto-detected names.
    return (
        <Box position="relative" minW={0} w="full" alignSelf="stretch" display="flex" alignItems="center">
            <Box aria-hidden="true" w="full" textAlign="center" pl={1} pr={7} py={2}
                lineHeight="short" overflowWrap="anywhere" opacity={props.isDisabled ? 0.4 : 1}>
                {label(value, langs[value as LangCode])}
            </Box>
            <Select {...props} value={value} onChange={onChange} variant="flushed"
                rootProps={{ position: "absolute", inset: 0, height: "100%" }}
                sx={{ height: "100%", textIndent: "-9999px", option: { textIndent: 0 } }}>
                {Object.entries(langs).map(([code, name]) => (
                    <option value={code} key={code}>{label(code, name)}</option>
                ))}
            </Select>
        </Box>
    );
};

export default LangSelect;
