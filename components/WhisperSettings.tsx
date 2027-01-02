import { asrPackNames } from "@utils/asrPacks";
import { TransferPanel } from "./ResourceStats";
import { useEffect, useState } from "react";
import { Button, Stack, Text, Wrap } from "@chakra-ui/react";
import { useUI } from "../locales";

type Model = { name: string, size: number, installed: boolean, online: boolean, bundled: boolean };
const names: Record<string, string> = { ...asrPackNames, turbo: "Whisper Large v3 Turbo" };
export default function WhisperSettings({ password }: { password: string }) {
    const { t, locale } = useUI();
    const [items, setItems] = useState<Model[]>([]);
    const [busy, setBusy] = useState("");
    const [failed, setFailed] = useState(false);
    const dedicatedEnglish = items.some(item => item.name === "tinyasr-en" && item.installed);
    const label = (id: string) => dedicatedEnglish && id === "tinyasr-en-es-it-pt"
        ? "TinyASR · ES / IT / PT" : names[id];
    async function change(action: string, name = "") {
        if (action === "remove" && !confirm(t("Supprimer") + " " + label(name) + " ?")) return;
        setBusy(name || "list");
        setFailed(false);
        try {
            const response = await fetch("/api/whisper", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password, action, name }) });
            if (!response.ok) throw Error();
            setItems(await response.json());
            if (action !== "list") {
                window.dispatchEvent(new Event("lingva-engines"));
                window.dispatchEvent(new Event("lingva-whisper"));
            }
        } catch { setFailed(true); }
        finally { setBusy(""); }
    }
    useEffect(() => { void change("list"); }, [password]);
    return <Stack>
        {password && <TransferPanel password={password} endpoint="whisper" active={!!busy} />}
        {failed && <Text role="alert">{t("Traitement impossible.")}</Text>}
        {items.map(item => <Wrap key={item.name} align="center" justify="space-between">
            <Text>{label(item.name)} · {(item.size / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} {t("Mio")}</Text>
            {item.bundled ? <Text>{t("Lecture seule")}</Text> :
                <Button size="sm" variant="outline" colorScheme={item.installed ? "red" : "lingva"}
                    isDisabled={!!busy || (!item.installed && !item.online)} isLoading={busy === item.name}
                    onClick={() => change(item.installed ? "remove" : "install", item.name)}>
                    {item.installed ? t("Supprimer") : t("Télécharger")}
                </Button>}
        </Wrap>)}
    </Stack>;
}
