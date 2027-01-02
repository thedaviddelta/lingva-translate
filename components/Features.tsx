import { useEffect, useState } from "react";
import Help from "./Help";
import { Checkbox, Stack, Text } from "@chakra-ui/react";
import { useUI } from "../locales";
import { featureNames, Switches } from "@utils/switches";
import { requestSettings } from "@utils/requestSettings";

export function useSwitches(password: string) {
    const [values, set] = useState<Switches>();
    const [busy, setBusy] = useState(false);
    const [error, fail] = useState("");
    useEffect(() => {
        requestSettings(password, "switches").then(set).catch(() => fail("Serveur indisponible."));
    }, [password]);
    async function toggle(id: string, enabled: boolean) {
        setBusy(true);
        fail("");
        try {
            set(await requestSettings(password, "toggle", { id, enabled }));
            window.dispatchEvent(new CustomEvent("lingva-engines", { detail: id }));
        } catch (e) { fail(e instanceof Error ? e.message : "Traitement impossible."); }
        finally { setBusy(false); }
    }
    return { values, busy, error, toggle };
}

export function Features({ password }: { password: string }) {
    const { t } = useUI();
    const { values, busy, error, toggle } = useSwitches(password);
    return <Stack spacing={2} borderBottomWidth="1px" pb={4}>
        <Text fontWeight="bold">{t("Fonctions")} · {t("Application immédiate")}</Text>
        {Object.entries(featureNames).map(([id, label]) =>
            <Help key={id} label={label} hint={id === "speech" ? "help.readAloud" : id === "automatic" ? "help.autoText" : "help." + label}>
                <Checkbox isChecked={!!values?.[id]} isDisabled={!values || busy}
                onChange={event => toggle(id, event.target.checked)}>
                    {t(label)}{id === "files" ? " (EPUB, DOCX, TXT, SRT, VTT)" : id === "audio" ? " (Whisper / TinyASR)" : id === "speech" ? " (Piper)" : ""}
                </Checkbox>
            </Help>)}
        {error && <Text role="alert">{t(error)}</Text>}
    </Stack>;
}
