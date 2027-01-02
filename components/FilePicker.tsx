import { forwardRef } from "react";
import { Box, Input, InputProps, Text } from "@chakra-ui/react";
import { useUI } from "../locales";

// Keep the real file input for keyboard, screen reader and drag-and-drop support.
const FilePicker = forwardRef<HTMLInputElement, InputProps & { filename?: string }>(
    function FilePicker({ filename, ...input }, ref) {
        const { t } = useUI();
        return <Box position="relative" borderWidth="1px" rounded="md" display="flex" alignItems="center"
            p={1} gap={3} _focusWithin={{ boxShadow: "outline" }} opacity={input.isDisabled ? 0.6 : 1}>
            <Text as="span" fontSize="sm" fontWeight="semibold" rounded="md" py={2} px={3} bg="blackAlpha.100">
                {t("Choisir un fichier")}
            </Text>
            <Text fontSize="sm" overflowWrap="anywhere" minW={0}>{filename || t("Aucun fichier sélectionné")}</Text>
            <Input {...input} ref={ref} position="absolute" inset={0} w="full" h="full" opacity={0}
                cursor={input.isDisabled ? "not-allowed" : "pointer"} />
        </Box>;
    }
);
export default FilePicker;
