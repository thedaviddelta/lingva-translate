import { Features } from "./Features";
import { useEffect, useState } from "react";
import { Button, Checkbox, FormLabel, Input, Stack, Text } from "@chakra-ui/react";
import { fields, serverFields, ServerValues } from "@utils/serverFields";
import { requestSettings } from "./EngineForm";
import { useUI } from "../locales";

export default function ServerSettings({ password }: { password: string }) {
    const { t } = useUI();
    const [values, setValues] = useState<ServerValues>();
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        requestSettings(password, "server").then(setValues).catch(() => setFailed(true));
    }, [password]);
    const warning = t("Le redémarrage interrompt les travaux en cours pour tous les utilisateurs. Les profils externes restent indépendants des téléchargements.");
    async function apply() {
        if (!window.confirm(warning)) return;
        setSaving(true);
        setFailed(false);
        try {
            await requestSettings(password, "saveServer", { values });
        } catch { setSaving(false); setFailed(true); }
    }
    return <Stack spacing={3}>
        <Features password={password} />
        <Text fontWeight="bold">{t("Réglages nécessitant un redémarrage")}</Text>
        {values && fields.filter(key => key !== "LINGVA_ENABLE_GOOGLE_SCRAPER" && key !== "LINGVA_NLLB").map(key => {
            const [label, , min, max] = serverFields[key];
            const hint = {
                LINGVA_OFFLINE: "help.offline", LINGVA_MANUAL_DOWNLOADS: "help.manual",
                LINGVA_PIPER: "help.Piper", LINGVA_OPENVINO: "help.gpu",
                LINGVA_DOCUMENT_MIB: "help.limit", LT_CHAR_LIMIT: "help.Taille maximale des passages",
                ARGOS_INTRA_THREADS: "help.argos", LINGVA_SBD_THREADS: "help.split", LINGVA_BUILD_CPUS: "help.build"
            }[key as Exclude<typeof key, "LINGVA_ENABLE_GOOGLE_SCRAPER" | "LINGVA_NLLB">];
            return min === undefined ?
                <Checkbox data-tip={hint} key={key} isChecked={!!values[key]} isDisabled={saving}
                    onChange={e => setValues({ ...values, [key]: Number(e.target.checked) })}>{t(label)}</Checkbox> :
                <FormLabel data-tip={hint} key={key}>{t(label)}
                    <Input type="number" min={min} max={max} isDisabled={saving} value={Number.isNaN(values[key]) ? "" : values[key]}
                        onChange={e => setValues({ ...values, [key]: e.target.valueAsNumber })} />
                </FormLabel>;
        })}
        <Text fontSize="sm">{warning}</Text>
        {failed && <Text role="alert">{t("Vérifiez les limites, les dictionnaires anglais et français et les droits du volume.")}</Text>}
        {saving && <Text role="status">{t("Redémarrage en cours. Rechargez la page dans quelques instants.")}</Text>}
        <Button isDisabled={saving || !values} onClick={apply}>{t("Enregistrer et redémarrer Lingva")}</Button>
    </Stack>;
}
