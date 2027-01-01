import { TransferPanel } from "./ResourceStats";
import WhisperSettings from "./WhisperSettings";
import { nllbVersions } from "@utils/nllbVersions";
import ServerSettings from "./ServerSettings";
import PiperSettings from "./PiperSettings";
import Performance from "./Performance";
import { useUI } from "../locales";
import { useEffect, useState } from "react";
import { SettingsIcon } from "@chakra-ui/icons";
import { EngineForm, Profiles, requestSettings } from "./EngineForm";
import { Button, Tooltip, IconButton, Wrap, useColorModeValue, HStack, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader,
    ModalOverlay, Progress, Stack, Text, useDisclosure } from "@chakra-ui/react";

type Resource = { cached?: boolean, id: string, size: number, installed: boolean, protected: boolean };
type Inventory = { items: Resource[], busy?: string, error?: string, enabled: boolean };

// Poll only the public catalog so closing the dialog never retains the admin key.
function watchVersion(engine: string) {
    let delay = 1000;
    const deadline = Date.now() + 7200000;
    async function check() {
        try {
            const response = await fetch("/api/resources", { cache: "no-store" });
            if (response.ok && !response.headers.get("X-NLLB-Busy")) {
                window.dispatchEvent(new CustomEvent("lingva-engines", { detail: engine }));
                return;
            }
        } catch { /* Transient network interruption. */ }
        if (Date.now() < deadline) setTimeout(check, delay = Math.min(delay * 2, 15000));
    }
    setTimeout(check, delay);
}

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
    const { t, language, locale, error: translateError } = useUI();
    const modelCodes: Record<string, string> = { pb: "pt-BR", zt: "zh-Hant", zh: "zh-Hans" };
    const label = (id: string) => nllbVersions.find(v => "nllb:" + v.version === id)?.name ?? id.split(":").slice(1).map(code => language(modelCodes[code] ?? code)).join(" → ");
    const [profiles, setProfiles] = useState<Profiles>();
    const [password, setPassword] = useState("");
    const [filter, setFilter] = useState("");
    const [kind, setKind] = useState("engines");
    const [data, setData] = useState<Inventory>();
    const [error, setError] = useState("");
    const [refresh, setRefresh] = useState(0);
    const [sending, setSending] = useState(false);
    const adminKey = profiles ? password : "";
    useEffect(() => {

        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        async function load() {
            try {
                const response = await fetch("/api/resources", adminKey ? {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "list", password: adminKey })
                } : undefined);
                const state = await response.json();
                if (!response.ok) throw Error(state.error);
                if (cancelled) return;
                setData(state);
                if (state.busy) timer = setTimeout(load, 2000);
                else if (adminKey) window.dispatchEvent(new Event("lingva-engines"));
            } catch (e) {
                if (!cancelled) setError(e instanceof Error ? e.message : t("Inventaire indisponible."));
            }
        }
        void load();
        return () => { cancelled = true; clearTimeout(timer); };
    }, [refresh, adminKey]);

    async function change(item: Resource) {
        const action = item.installed ? "remove" : "install";
        const verb = !item.installed && item.cached ? "Installer depuis le serveur" : item.installed ? kind === "dict" ? "Supprimer ce dictionnaire" : "Supprimer ce modèle"
            : kind === "dict" ? "Télécharger ce dictionnaire" : "Télécharger ce modèle";
        if (!confirm(t(verb) + " · " + label(item.id) + " ?")) return;
        setSending(true);
        setError("");
        try {
            const response = await fetch("/api/resources", { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: item.id, password }) });
            const result = await response.json();
            if (!response.ok) throw Error(result.error);
            setData(old => old && { ...old, busy: item.id, error: "" });
            setRefresh(n => n + 1);
            const version = nllbVersions.find(v => "nllb:" + v.version === item.id);
            if (version) watchVersion(version.engine);
        } catch (e) {
            setError(e instanceof Error ? e.message : t("Opération impossible."));
        } finally { setSending(false); }
    }

    const resourceKind = kind === "engines" ? "nllb" : kind;
    const items = data?.items.filter(item => (profiles || item.installed) && item.id.startsWith(resourceKind + ":") &&
        (label(item.id) + " " + item.id.slice(resourceKind.length + 1)).toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => resourceKind === "nllb" ? a.size - b.size : Number(b.installed) - Number(a.installed) || label(a.id).localeCompare(label(b.id), locale));
    async function unlock() {
        setSending(true);
        setError("");
        try { setProfiles(await requestSettings(password, "unlock")); }
        catch (e) { setError(e instanceof Error ? e.message : t("Connexion impossible.")); }
        finally { setSending(false); }
    }

    const resources = <>
        {kind !== "engines" && <Input aria-label={t("Filtrer les langues")} placeholder={t("Rechercher une langue")} value={filter}
            onChange={event => setFilter(event.target.value)} />}
        {!data && !error && <Progress isIndeterminate />}
        {profiles && <TransferPanel password={password} endpoint="resources" active={!!data?.busy} />}
        {data?.busy && <Text role="status">{t("Opération en cours ·")} {label(data.busy)}</Text>}
        {data?.error && <Text role="alert">{translateError(data.error)}</Text>}
        {items?.map(item => <HStack key={item.id} justify="space-between" flexWrap="wrap" gap={2} spacing={0}>
            <Text>{label(item.id)} · {item.size > 0 ? <>
                {!item.installed && kind !== "engines" && "≈ "}
                {(item.size / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} {t("Mio")}
            </> : "?"}</Text>
            {!profiles ? null : item.protected && item.installed ? <Text fontSize="sm">{t("Requis")}</Text> :
                <Button size="sm" variant="outline" colorScheme={item.installed ? "red" : "lingva"}
                    isDisabled={!profiles || sending || !!data?.busy}
                    onClick={() => change(item)}>{item.installed ? t("Supprimer") : item.cached ? t("Installer depuis le serveur") : t("Télécharger")}</Button>}
        </HStack>)}
        {items?.length === 0 && <Text>{t("Aucun résultat.")}</Text>}
    </>;

    return <Modal isOpen onClose={onClose} size="4xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent sx={{
                "@media (max-height: 500px)": {
                    my: 1, maxH: "calc(100dvh - 0.5rem)",
                    ".chakra-modal__header": { py: 2, fontSize: "md" },
                    ".chakra-modal__body": { overscrollBehavior: "contain" }
                },
                "@media (pointer: coarse)": {
                    "button[aria-pressed]": { minH: 10, userSelect: "none" }
                }
            }} mx={2} my={[2, 8, 16]} maxH={["calc(100dvh - 1rem)", "calc(100dvh - 4rem)", "calc(100dvh - 8rem)"]}>
                <ModalHeader pr={12} py={[2, 4]} fontSize={["md", "xl"]}>{t("Paramètres de Lingva")}</ModalHeader>
                <Tooltip hasArrow label={t("Fermer")}><ModalCloseButton aria-label={t("Fermer")} /></Tooltip>
                {profiles && <HStack display="grid" gridTemplateColumns={["repeat(2, minmax(0, 1fr))", "repeat(3, minmax(0, 1fr))", null, "repeat(6, minmax(max-content, 1fr))"]} alignItems="stretch" spacing={0} gap={2} pb={3} mx={[3, 6]} flexShrink={0}>
                    {[
                        ["engines", t("Moteurs"), "help.Traduction"],
                        ["model", "LibreTranslate", "help.Modèles Argos"],
                        ["dict", t("Dictionnaires"), "help.Dictionnaires"],
                        ["whisper", "STT", "help.Whisper"],
                        ["piper", "TTS", "help.Piper"],
                        ["server", t("Configuration"), "help.Serveur"]
                    ].map(([id, label, hint]) => <Button key={id} data-tip={hint} size="sm" minW={0} fontSize={["13px", "sm"]} px={1} py={1} h="auto" minH={8} whiteSpace="normal" overflowWrap="anywhere"
                        colorScheme={kind === id ? "lingva" : "gray"} aria-pressed={kind === id}
                        onClick={() => { setKind(id); setFilter(""); setError(""); }}>
                        {label}</Button>)}
                </HStack>}
                <ModalBody key={kind} pb={6} px={[3, 6]} overflowWrap="anywhere">
                    <Stack spacing={3}>
                        {!profiles && (data?.enabled === false ? <Text>{t("Administration désactivée sur ce serveur.")}</Text> :
                            <Stack as="form" onSubmit={e => { e.preventDefault(); void unlock(); }}>
                                <Text fontSize="sm">{t("Déverrouillez les réglages avec la clé d’administration du serveur (LINGVA_ADMIN_TOKEN). La fermeture de cette fenêtre les verrouille.")}</Text>
                                <Input type="password" autoComplete="off" aria-label={t("Clé d’administration")} placeholder={t("Clé d’administration")}
                                    value={password} isDisabled={sending} onChange={event => setPassword(event.target.value)} />
                                <Button type="submit" size="sm" colorScheme="lingva" isDisabled={!password || sending}>{t("Déverrouiller")}</Button>
                            </Stack>)}
                        {error && <Text role="alert">{translateError(error)}</Text>}
                        {profiles && (kind === "server" ? <ServerSettings password={password} /> : kind === "whisper" ? <>
                            <Text fontWeight="bold">STT · {t("Reconnaissance vocale")}</Text>
                            <WhisperSettings password={password} />
                            {profiles && <Performance password={password} />}
                        </> : kind === "piper" ? <>
                            <Text fontWeight="bold">TTS · {t("Synthèse vocale")}</Text>
                            <PiperSettings password={adminKey} />
                        </> : kind === "engines" ? <EngineForm password={password} profiles={profiles} update={setProfiles} nllbResources={resources} /> : <>
                        {profiles && <Text fontSize="sm">{kind === "model" ?
                            t("LibreTranslate utilise un modèle Argos par sens de traduction. Installez les deux sens pour traduire dans les deux directions. Après modification, actualisez la page après une minute.") :
                            t("Les dictionnaires ajoutent des définitions et des exemples aux mots. Ils ne sont pas nécessaires pour traduire.")}</Text>}
                        {resources}
                        </>)}
                    </Stack>
                </ModalBody>
            </ModalContent>
        </Modal>;
}
