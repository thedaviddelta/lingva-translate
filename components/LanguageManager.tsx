import { nllbVersions } from "@utils/nllbVersions";
import PiperSettings from "./PiperSettings";
import Performance from "./Performance";
import { useUI } from "../locales";
import { useEffect, useState } from "react";
import { SettingsIcon } from "@chakra-ui/icons";
import { EngineForm, Profiles, requestSettings } from "./EngineForm";
import { Button, Tooltip, IconButton, Wrap, useColorModeValue, HStack, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader,
    ModalOverlay, Progress, Stack, Text, useDisclosure } from "@chakra-ui/react";

type Resource = { cached?: boolean, id: string, size: number, installed: boolean, protected: boolean };
type Inventory = { items: Resource[], busy?: string, error?: string, enabled: boolean, downloads?: boolean };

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

function AvailableEngines({ whisper = false }: { whisper?: boolean }) {
    const { t } = useUI();
    const [models, setModels] = useState<Record<string, string>>();
    const [voice, setVoice] = useState<string[]>([]);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        const read = async (path: string) => {
            const response = await fetch(path, { signal: controller.signal });
            if (!response.ok) throw Error();
            return response.json();
        };
        const failure = () => { if (!controller.signal.aborted) setFailed(true); };
        if (!whisper) read("/api/engines").then(setModels).catch(failure);
        if (whisper) read("/api/dictation").then(data => setVoice(data.models)).catch(failure);
        return () => controller.abort();
    }, [whisper]);
    if (whisper) return <Text>{t("Modèles disponibles")} · {voice.join(", ") || "—"}</Text>;
    return <Stack spacing={2}>
        <Text fontWeight="semibold">{t("Modèles disponibles")}</Text>
        <Text>{t("LibreTranslate · local")} · Argos</Text>
        {nllbVersions.filter(v => models?.[v.engine]).map(v => <Text key={v.engine}>{v.name}</Text>)}
        {models?.["google-scraper"] && <Text>{t("Google Traduction · en ligne")}</Text>}
        {Object.entries({ ollama: "Ollama", lmstudio: "LM Studio", custom: "API compatible OpenAI" })
            .map(([id, name]) => models?.[id] && <Text key={id} overflowWrap="anywhere">{t(name)} · {models[id]}</Text>)}
        {!models && !failed && <Progress isIndeterminate />}
        {failed && <Text role="alert">{t("Inventaire indisponible.")}</Text>}
    </Stack>;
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

    const items = data?.items.filter(item => (profiles || item.installed) && item.id.startsWith(kind + ":") &&
        (label(item.id) + " " + item.id.slice(kind.length + 1)).toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => kind === "nllb" ? a.size - b.size : Number(b.installed) - Number(a.installed) || label(a.id).localeCompare(label(b.id), locale));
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
                        <Wrap>
                            {["engines", "model", "nllb", "dict", "whisper", "piper"].map((id, i) => <Button key={id} size="sm"
                                colorScheme={kind === id ? "lingva" : "gray"} aria-pressed={kind === id}
                                onClick={() => { setKind(id); setFilter(""); setError(""); }}>
                                {[t("Traduction"), t("Modèles Argos"), "NLLB", t("Dictionnaires"), "Whisper", "Piper"][i]}</Button>)}
                        </Wrap>
                        {!profiles && (data?.enabled === false ? <Text>{t("Administration désactivée sur ce serveur.")}</Text> :
                            !window.isSecureContext ? <Text>{t("Ouvrez Lingva en HTTPS pour administrer le serveur.")}</Text> :
                            <Stack as="form" onSubmit={e => { e.preventDefault(); void unlock(); }}>
                                <Text fontSize="sm">{t("Déverrouillez les réglages avec la clé d’administration du serveur (LINGVA_ADMIN_TOKEN). La fermeture de cette fenêtre les verrouille.")}</Text>
                                <Input type="password" autoComplete="off" aria-label={t("Clé d’administration")} placeholder={t("Clé d’administration")}
                                    value={password} isDisabled={sending} onChange={event => setPassword(event.target.value)} />
                                <Button type="submit" size="sm" colorScheme="lingva" isDisabled={!password || sending}>{t("Déverrouiller")}</Button>
                            </Stack>)}
                        {error && <Text role="alert">{translateError(error)}</Text>}
                        {kind === "whisper" ? <>
                            <Text fontWeight="bold">{t("Reconnaissance vocale")}</Text>
                            <AvailableEngines whisper />
                            {profiles && <Performance password={password} />}
                        </> : kind === "piper" ? <>
                            <Text fontWeight="bold">{t("Synthèse vocale")}</Text>
                            <PiperSettings password={adminKey} />
                        </> : kind === "engines" ? profiles ? <EngineForm password={password} profiles={profiles} update={setProfiles} /> :
                            <AvailableEngines /> : <>
                        {profiles && <Text fontSize="sm">{kind === "nllb" ?
                            t("Choisissez les versions à installer. Un seul modèle NLLB est chargé à la fois.") :
                            kind === "model" ?
                            t("LibreTranslate utilise un modèle Argos par sens de traduction. Installez les deux sens pour traduire dans les deux directions. Après modification, actualisez la page après une minute.") :
                            t("Les dictionnaires ajoutent des définitions et des exemples aux mots. Ils ne sont pas nécessaires pour traduire.")}</Text>}
                        {profiles && kind !== "nllb" && <Text fontSize="sm">{t("Les ressources requises au démarrage sont protégées.")}</Text>}
                        {kind !== "nllb" && <Input aria-label={t("Filtrer les langues")} placeholder={t("Rechercher une langue")} value={filter}
                            onChange={event => setFilter(event.target.value)} />}
                        {profiles && data && data.downloads === false && <Text>{t("Téléchargements désactivés sur le serveur.")}</Text>}
                        {(!data && !error || data?.busy) && <Progress isIndeterminate />}
                        {data?.busy && <Text role="status">{t("Opération en cours ·")} {label(data.busy)}</Text>}
                        {data?.error && <Text role="alert">{translateError(data.error)}</Text>}
                        {items?.map(item => <HStack key={item.id} justify="space-between">
                            <Text>{label(item.id)} · {item.size > 0 ? <>
                                {!item.installed && kind !== "nllb" && "≈ "}
                                {(item.size / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} {t("Mio")}
                            </> : "?"}</Text>
                            {!profiles ? null : item.protected && item.installed ? <Text fontSize="sm">{t("Requis")}</Text> :
                                <Button size="sm" variant="outline" colorScheme={item.installed ? "red" : "lingva"}
                                    isDisabled={!profiles || sending || !!data?.busy || !item.installed && !item.cached && !data?.downloads}
                                    onClick={() => change(item)}>{item.installed ? t("Supprimer") : item.cached ? t("Installer depuis le serveur") : t("Télécharger")}</Button>}
                        </HStack>)}
                        {items?.length === 0 && <Text>{t("Aucun résultat.")}</Text>}
                        </>}
                    </Stack>
                </ModalBody>
            </ModalContent>
        </Modal>;
}
