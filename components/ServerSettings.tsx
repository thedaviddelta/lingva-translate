import { StoragePanel } from "./ResourceStats";
import Help from "./Help";
import { Features } from "./Features";
import { useEffect, useState } from "react";
import { Button, Checkbox, FormLabel, Input, Stack, Text } from "@chakra-ui/react";
import { serverFields, ServerValues } from "@utils/serverFields";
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
        <StoragePanel password={password} />
        <Text fontWeight="bold">{t("Réglages nécessitant un redémarrage")}</Text>
        {values && groups.map(({ title, items }) => <Stack key={title} spacing={3}>
            <Text fontWeight="semibold">{t(title)}</Text>
            {items.map(([key, hint]) => {
                const [label, , min, max] = serverFields[key];
                return min === undefined ?
                    <Help key={key} label={label} hint={hint}>
                        <Checkbox isChecked={Boolean(values[key])} isDisabled={saving}
                            onChange={e => setValues({ ...values, [key]: Number(e.target.checked) })}>
                            {t(label)}
                        </Checkbox>
                    </Help> :
                    <div key={key}>
                        <Help label={label} hint={hint}>
                            <FormLabel htmlFor={key} m={0}>{t(label)}</FormLabel>
                        </Help>
                        <Input id={key} type="number" min={min} max={max} isDisabled={saving} value={Number.isNaN(values[key]) ? "" : values[key]}
                            onChange={e => setValues({ ...values, [key]: e.target.valueAsNumber })} />
                    </div>;
            })}
        </Stack>)}
        <Text fontSize="sm">{warning}</Text>
        {failed && <Text role="alert">{t("Vérifiez les limites, les dictionnaires anglais et français et les droits du volume.")}</Text>}
        {saving && <Text role="status">{t("Redémarrage en cours. Rechargez la page dans quelques instants.")}</Text>}
        <Button isDisabled={saving || !values} onClick={apply}>{t("Enregistrer et redémarrer Lingva")}</Button>
    </Stack>;
}

const groups = [
    { title: "Performances du serveur", items: [
        ["LINGVA_OPENVINO", "help.gpu"],
        ["LINGVA_DOCUMENT_MIB", "help.limit"],
        ["LINGVA_AUDIO_MIB", "Taille maximale de chaque fichier audio, de 1 à 200 Mio."],
        ["LINGVA_AUDIO_MINUTES", "Durée de chaque enregistrement, de 1 à 120 minutes."],
        ["LT_CHAR_LIMIT", "help.ltLimit"],
        ["ARGOS_INTRA_THREADS", "help.argos"],
        ["LINGVA_SBD_THREADS", "help.split"],
        ["LINGVA_BUILD_CPUS", "help.build"]
    ] }
] as const;
