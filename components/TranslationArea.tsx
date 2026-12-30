import { useUI } from "../locales";
import CharacterCount from "./CharacterCount";
import { FC } from "react";
import {
    VStack,
    HStack,
    Text,
    Textarea,
    IconButton,
    Tooltip,
    Spinner,
    TextareaProps,
    useBreakpointValue,
    useColorModeValue,
    useClipboard
} from "@chakra-ui/react";
import { FaCopy, FaCheck, FaPlay, FaStop } from "react-icons/fa";
import { useAudioFromBuffer } from "@hooks";

type Props =  {
    value: string,
    onChange?: TextareaProps["onChange"],
    onSubmit?: () => void,
    readOnly?: true,
    audio?: number[],
    speechLang?: string,
    canCopy?: boolean,
    isLoading?: boolean,
    [key: string]: any
};

const TranslationArea: FC<Props> = ({ value, onChange, onSubmit, readOnly, audio, hideSpeech, speechLang, canCopy, isLoading, pronunciation, countLimit, ...props }) => {
    const { t } = useUI();
    const { hasCopied, onCopy } = useClipboard(value);
    const { audioExists, isAudioPlaying, playOrSave, rate, setRate, failed } = useAudioFromBuffer(audio, speechLang, value);
    const spinnerProps = {
        size: useBreakpointValue(["lg", null, "xl"]) ?? "lg",
        color: useColorModeValue("lingva.500", "lingva.200"),
        emptyColor: useColorModeValue("gray.300", "gray.600")
    };

    return (
        <VStack
            w="full"
            minW={0}
            flex={[null, null, "1 1 0%"]}
            h={useBreakpointValue([44, null, 80]) ?? 44}
            align="stretch"
            spacing={0}
            position="relative"
            isolation="isolate"
            border="1px solid"
            borderColor={useColorModeValue("lingva.500", "lingva.200")}
            borderRadius="md"
            _hover={{
                borderColor: useColorModeValue("lingva.800", "lingva.400"),
            }}
            _readOnly={{
                userSelect: "auto"
            }}
        >
            <Textarea
                value={value}
                onChange={onChange}
                readOnly={readOnly}
                dir="auto"
                resize="none"
                size="lg"
                variant="ghost"
                boxShadow={`inset 0 0 1px ${useColorModeValue("hsl(146 100% 17% / 25%)", "hsl(142 40% 82% / 25%)")}`}
                data-gramm_editor={false}
                onKeyPress={e => (e.ctrlKey || e.metaKey) && e.key === "Enter" && onSubmit?.()}
                flex={1}
                bgColor="transparent"
                _focus={{
                    bgColor: useColorModeValue("hsl(0deg 0% 0% / 2.5%)", "hsl(0deg 0% 100% / 2.5%)")
                }}
                {...props}
            />
            <HStack>
                <HStack justify="space-between" px={[2, 5]} h={useBreakpointValue([12, null, 14]) ?? 12} w="0px" flex={1}>
                    <Tooltip label={pronunciation}>
                        <Text flex={1} minW={0} opacity={0.75} whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
                            {pronunciation}
                        </Text>
                    </Tooltip>
                    <CharacterCount count={value.length} limit={countLimit} />
                    <HStack flexWrap="wrap" justify="end">
                        {canCopy && (
                            <Tooltip hasArrow shouldWrapChildren label={hasCopied ? t("Copied!") : t("Copy to clipboard")}>
                                <IconButton
                                    aria-label={t("Copy to clipboard")}
                                    icon={hasCopied ? <FaCheck /> : <FaCopy />}
                                    onClick={onCopy}
                                    colorScheme="lingva"
                                    variant="ghost"
                                    disabled={!value}
                                />
                            </Tooltip>
                        )}
                        {audioExists && speechLang && <>
                            <select data-tip="help.speed" aria-label={t("Play audio") + " ×"} style={{ background: "transparent", fontSize: "0.8rem" }}
                                value={rate} onChange={event => setRate(Number(event.target.value))}>
                                {[0.75, 1, 1.25, 1.5, 2].map(n => <option key={n} value={n}>{n}×</option>)}
                            </select>
                            {!isAudioPlaying && (["mp3", "wav"] as const).map(format =>
                                <Tooltip key={format} label={t("Télécharger") + " " + format.toUpperCase()}>
                                    <button data-own-hint="" style={{ fontSize: "0.75rem" }} onClick={() => playOrSave(format)}>{format.toUpperCase()}</button>
                                </Tooltip>)}
                        </>}
                        {failed && <Text role="alert">{t("An error occurred while retrieving the audio")}</Text>}
                        {!hideSpeech && <Tooltip hasArrow shouldWrapChildren label={isAudioPlaying ? t("Stop audio") : t("Play audio")}>
                            <IconButton
                                aria-label={isAudioPlaying ? t("Stop audio") : t("Play audio")}
                                icon={isAudioPlaying ? <FaStop /> : <FaPlay />}
                                onClick={() => playOrSave()}
                                colorScheme="lingva"
                                variant="ghost"
                                disabled={!audioExists}
                            />
                        </Tooltip>}
                    </HStack>
                </HStack>
            </HStack>
            {isLoading && <Spinner
                position="absolute"
                inset={0}
                m="auto !important"
                thickness="3px"
                label={t("Loading translation")}
                {...spinnerProps}
            />}
        </VStack>
    );
};

export default TranslationArea;
