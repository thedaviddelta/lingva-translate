import { useUI } from "../locales";
import { useState } from "react";
import { Button, Checkbox, FormLabel, Input, Select, Stack, Text, Wrap } from "@chakra-ui/react";

type Profile = { url: string, model: string, hasKey: boolean };
export type Profiles = Record<string, Profile>;
export async function requestSettings(password: string, action: string, fields = {}) {
    const response = await fetch("/api/settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, password, action })
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    return data;
}

const names: Record<string, string> = { ollama: "Ollama", lmstudio: "LM Studio", custom: "API compatible OpenAI" };
export function EngineForm({ profiles, password, update }: {
    profiles: Profiles, password: string, update: (profiles: Profiles) => void
}) {
    const { t, error } = useUI();
    const [id, setId] = useState("ollama");
    const [url, setUrl] = useState(profiles[id].url);
    const [model, setModel] = useState(profiles[id].model);
    const [key, setKey] = useState("");
    const [clearKey, setClearKey] = useState(false);
    const [models, setModels] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    function load(next: string, source: Profiles) {
        setId(next);
        setUrl(source[next].url);
        setModel(source[next].model);
        setKey("");
        setClearKey(false);
        setModels([]);
        setMessage("");
    }
    async function apply(action: string) {
        if (action === "disable" && !confirm(t("Désactiver ce moteur pour tous les utilisateurs ?"))) return;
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
    return <Stack spacing={3}>
        <Text fontSize="sm">{t("LibreTranslate fonctionne localement. Google demande confirmation avant chaque envoi. Les réglages ci-dessous s’appliquent à tous les utilisateurs.")}</Text>
        <Select aria-label={t("Moteur à configurer")} value={id} onChange={e => load(e.target.value, profiles)} isDisabled={busy}>
            {Object.keys(names).map(k => <option key={k} value={k}>{t(names[k])} · {profiles[k].url ? profiles[k].model : t("non configuré")}</option>)}
        </Select>
        <FormLabel htmlFor="engine-url" mb={0}>{t("Adresse accessible depuis le serveur Lingva")}</FormLabel>
        <Input id="engine-url" type="url" value={url} isDisabled={busy} autoComplete="off"
            placeholder={id === "ollama" ? "http://server:11434" : "http://server:1234/v1"}
            onChange={e => { setUrl(e.target.value); setKey(""); setModels([]); setMessage(""); }} />
        <Text fontSize="sm">{id === "ollama" ? t("Adresse de base sans /api.") : t("Incluez le chemin de base de l’API, généralement /v1.")} {t("Utilisez uniquement un serveur de confiance.")}</Text>
        <Input type="password" aria-label={t("Clé API")} autoComplete="new-password" value={key} isDisabled={busy || clearKey}
            placeholder={profiles[id].hasKey && url === profiles[id].url ? t("Clé enregistrée · laisser vide pour la conserver") : t("Clé API facultative")}
            onChange={e => { setKey(e.target.value); setModels([]); }} />
        {profiles[id].hasKey && <Checkbox isChecked={clearKey} isDisabled={busy}
            onChange={e => { setClearKey(e.target.checked); setKey(""); }}>{t("Effacer la clé enregistrée")}</Checkbox>}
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
            <Button size="sm" variant="outline" colorScheme="red" isDisabled={busy || !profiles[id].url} onClick={() => apply("disable")}>{t("Désactiver")}</Button>
        </Wrap>
        <Text role="status" fontSize="sm">{busy ? t("Connexion en cours…") : error(message)}</Text>
    </Stack>;
}
