import { useUI } from "../locales";
import { useState } from "react";
import { SettingsIcon } from "@chakra-ui/icons";
import { EngineForm, Profiles, requestSettings } from "./EngineForm";
import { Button, Tooltip, IconButton, useColorModeValue, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader,
    ModalOverlay, Stack, Text, useDisclosure } from "@chakra-ui/react";

export default function LanguageManager() {
    const { t } = useUI();
    const { isOpen, onOpen, onClose } = useDisclosure();
    return <>
        <Tooltip hasArrow label={t("Ouvrir les paramètres")}>
        <IconButton aria-label={t("Paramètres")} icon={<SettingsIcon />} colorScheme="lingva"
            variant={useColorModeValue("outline", "solid")} onClick={onOpen} />
        </Tooltip>
        {isOpen && <Settings onClose={onClose} />}
    </>;
}

function Settings({ onClose }: { onClose: () => void }) {
    const { t, error: translateError } = useUI();
    const [profiles, setProfiles] = useState<Profiles>();
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [sending, setSending] = useState(false);
    async function unlock() {
        setSending(true);
        setError("");
        try { setProfiles(await requestSettings(password, "unlock")); }
        catch (e) { setError(e instanceof Error ? e.message : t("Connexion impossible.")); }
        finally { setSending(false); }
    }

    return <Modal isOpen onClose={onClose} size="xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent mx={2}>
                <ModalHeader>{t("Paramètres de Lingva")}</ModalHeader>
                <Tooltip hasArrow label={t("Fermer")}><ModalCloseButton aria-label={t("Fermer")} /></Tooltip>
                <ModalBody pb={6}>
                    <Stack spacing={3}>
                        {!profiles && (
                            !window.isSecureContext ? <Text>{t("Ouvrez Lingva en HTTPS pour administrer le serveur.")}</Text> :
                            <Stack as="form" onSubmit={e => { e.preventDefault(); void unlock(); }}>
                                <Text fontSize="sm">{t("Déverrouillez les réglages avec la clé d’administration du serveur (LINGVA_ADMIN_TOKEN). La fermeture de cette fenêtre les verrouille.")}</Text>
                                <Input type="password" autoComplete="off" aria-label={t("Clé d’administration")} placeholder={t("Clé d’administration")}
                                    value={password} isDisabled={sending} onChange={event => setPassword(event.target.value)} />
                                <Button type="submit" size="sm" colorScheme="lingva" isDisabled={!password || sending}>{t("Déverrouiller")}</Button>
                            </Stack>)}
                        {error && <Text role="alert">{translateError(error)}</Text>}
                        {profiles && <EngineForm password={password} profiles={profiles} update={setProfiles} />}
                    </Stack>
                </ModalBody>
            </ModalContent>
        </Modal>;
}
