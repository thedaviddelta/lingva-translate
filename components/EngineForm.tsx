import { engineNames } from "@utils/switches";
import { requestSettings } from "@utils/requestSettings";
import { useSwitches } from "./Features";
export { requestSettings } from "@utils/requestSettings";
import Help from "./Help";
import { useUI } from "../locales";
import { useEffect, useState } from "react";
import { Button, Checkbox, FormLabel, Input, Select, Stack, Text, Wrap } from "@chakra-ui/react";

type Profile = { url: string, model: string, hasKey: boolean };
export type Profiles = Record<string, Profile>;
type Props = { profiles: Profiles, password: string, update: (profiles: Profiles) => void };
export function EngineForm(props: Props) {
    const { t } = useUI();
    const { values, busy, error, toggle } = useSwitches(props.password);
    const [installed, setInstalled] = useState<string[]>([]);
    useEffect(() => {
        requestSettings(props.password, "installed").then(setInstalled).catch(() => setInstalled([]));
    }, [props.password]);
    return <Stack spacing={2}>
        <Text fontSize="sm">{t("Application immédiate")} · {t("Les réglages s’appliquent à tous les utilisateurs.")}</Text>
        {error && <Text role="alert">{t(error)}</Text>}
        {Object.entries(engineNames).map(([id, label]) => {
            const profile = props.profiles[id];
            const ready = id === "libretranslate" || id.startsWith("nllb") ? installed.includes(id) : !profile || !!(profile.url && profile.model);
            return <Stack key={id} direction="row" align="start" borderWidth="1px" rounded="md" p={3}>
                <Checkbox data-tip={ready ? "help.engine" : "Installez ou configurez ce moteur avant de l’activer."} mt={1} aria-label={t(label)} isChecked={ready && !!values?.[id]} isDisabled={busy || !values || !ready}
                    onChange={e => toggle(id, e.target.checked)} />
                <details style={{ flex: 1, minWidth: 0 }}>
                    <summary data-tip="help.details" style={{ cursor: "pointer", overflowWrap: "anywhere" }}>{t(label)}
                        {!ready ? " · " + t("non configuré") : profile && " · " + profile.model}</summary>
                    {profile ? <ProfileEditor {...props} id={id} /> :
                        <Text mt={2} fontSize="sm">{id === "google-scraper" ?
                            t("google.text") :
                            id === "libretranslate" ? t("LibreTranslate utilise un modèle Argos par sens de traduction. Installez les deux sens pour traduire dans les deux directions. Après modification, actualisez la page après une minute.") :
                            t("Choisissez les versions à installer. Un seul modèle NLLB est chargé à la fois.")}</Text>}
                </details>
            </Stack>;
        })}
    </Stack>;
}

function ProfileEditor({ id, profiles, password, update }: Props & { id: string }) {
    const { t, error } = useUI();
    const [url, setUrl] = useState(profiles[id].url);
    const [model, setModel] = useState(profiles[id].model);
    const [key, setKey] = useState("");
    const [clearKey, setClearKey] = useState(false);
    const [models, setModels] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    function load(next: string, source: Profiles) {
        setUrl(source[next].url);
        setModel(source[next].model);
        setKey("");
        setClearKey(false);
        setModels([]);
        setMessage("");
    }
    async function apply(action: string) {
        if (action === "reset" && !confirm(t("Remplacer les réglages enregistrés par ceux du déploiement ?"))) return;
        setBusy(true);
        setMessage("");
        try {
            const result = await requestSettings(password, action, { id, url, model, key, clearKey });
            if (action === "models") {
                setModels(result.models);
                setMessage(result.models.length ? t("Connexion réussie. Sélectionnez un modèle dans la liste.") : t("Aucun modèle annoncé."));
            } else {
                update(result);
                load(id, result);
                window.dispatchEvent(new CustomEvent("lingva-engines", { detail: id }));
                setMessage("Configuration enregistrée sur le serveur.");
            }
        } catch (e) { setMessage(e instanceof Error ? e.message : t("Serveur indisponible.")); }
        finally { setBusy(false); }
    }
    return <Stack spacing={3} mt={3} sx={{ ".chakra-button": { maxWidth: "100%", height: "auto", minHeight: 8, py: 1, whiteSpace: "normal", overflowWrap: "anywhere" } }}>
        <FormLabel htmlFor={"engine-url-" + id} mb={0}>{t("Adresse accessible depuis le serveur Lingva")}</FormLabel>
        <Input id={"engine-url-" + id} type="url" value={url} isDisabled={busy} autoComplete="off"
            placeholder={id === "ollama" ? "http://server:11434" : "http://server:1234/v1"}
            onChange={e => { setUrl(e.target.value); setKey(""); setModels([]); setMessage(""); }} />
        <Text fontSize="sm">{id === "ollama" ? t("Adresse de base sans /api.") : t("Incluez le chemin de base de l’API, généralement /v1.")} {t("Utilisez uniquement un serveur de confiance.")}</Text>
        <Input type="password" aria-label={t("Clé API")} autoComplete="new-password" value={key} isDisabled={busy || clearKey}
            placeholder={profiles[id].hasKey && url === profiles[id].url ? t("Clé enregistrée · laisser vide pour la conserver") : t("Clé API facultative")}
            onChange={e => { setKey(e.target.value); setModels([]); }} />
        {profiles[id].hasKey && <Help label="Effacer la clé enregistrée"><Checkbox isChecked={clearKey} isDisabled={busy}
            onChange={e => { setClearKey(e.target.checked); setKey(""); }}>{t("Effacer la clé enregistrée")}</Checkbox></Help>}
        <Button size="sm" isDisabled={busy || !url.trim()} onClick={() => apply("models")}>{t("Tester et lister les modèles")}</Button>
        {models.length > 0 && <Select aria-label={t("Modèles disponibles")} placeholder={t("Choisir un modèle")} value={models.includes(model) ? model : ""}
            isDisabled={busy} onChange={e => setModel(e.target.value)}>
            {models.map(m => <option key={m} value={m}>{m}</option>)}
        </Select>}
        <Input aria-label={t("Identifiant du modèle")} placeholder={t("Identifiant du modèle")} isDisabled={busy}
            value={model} onChange={e => setModel(e.target.value)} />
        <Wrap>
            <Button colorScheme="lingva" size="sm" isDisabled={busy || !url.trim() || !model.trim()} onClick={() => apply("save")}>{t("Enregistrer")}</Button>
            <Button size="sm" isDisabled={busy} onClick={() => apply("reset")}>{t("Réglages du déploiement")}</Button>
        </Wrap>
        <Text role="status" fontSize="sm">{busy ? t("Connexion en cours…") : error(message)}</Text>
    </Stack>;
}
