import { Button, Checkbox, Text, Wrap } from "@chakra-ui/react";
import { useState } from "react";
import { useUI } from "../locales";
import { forgetUnfinished } from "@utils/recovery";

export default function Recovery({ enabled, change, busy }: {
    enabled: boolean, change: (v: boolean) => void, busy: boolean
}) {
    const { t } = useUI();
    const [status, setStatus] = useState("");
    if (typeof window === "undefined" || !window.isSecureContext || !window.indexedDB) return null;
    return <Wrap align="center">
        <Checkbox isChecked={enabled} isDisabled={busy} onChange={event => {
            setStatus("");
            change(event.target.checked);
        }}>{t("Reprise locale")}</Checkbox>
        {enabled && <>
            <Button size="xs" isDisabled={busy} onClick={async () => {
                if (!window.confirm(t("Effacer les reprises") + " ?")) return;
                try { await forgetUnfinished(); setStatus("✓"); }
                catch { setStatus(t("Traitement impossible.")); }
            }}>{t("Effacer les reprises")}</Button>
            <Text role="status" fontSize="sm">{status}</Text>
        </>}
    </Wrap>;
}
