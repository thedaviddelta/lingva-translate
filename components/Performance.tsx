import { useState, useEffect } from "react";
import { Button, Checkbox, Stack, Text, Wrap } from "@chakra-ui/react";
import { useUI } from "../locales";
import type { Limits } from "@utils/performance";

export default function Performance({ password }: { password: string }) {
    const { t } = useUI();
    const [stats, setStats] = useState<Limits & { cores: number, memory: number | null, cpu: number | null }>();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    async function refresh(settings?: Limits) {
        setBusy(true);
        setFailed(false);
        try {
            const response = await fetch("/api/performance", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password, settings })
            });
            if (!response.ok) throw Error();
            setStats(await response.json());
        } catch { setFailed(true); }
        finally { setBusy(false); }
    }
    useEffect(() => { void refresh(); }, []);
    return <Stack>
        <Button data-tip="help.refresh" size="sm" isLoading={busy} onClick={() => refresh()}>CPU · RAM · Whisper ↻</Button>
        {failed && <Text role="alert">{t("Traitement impossible.")}</Text>}
        {stats && <>
            <Text>RAM {stats.memory ?? "—"} {t("Mio")} · CPU Σ {stats.cpu ?? "—"} s</Text>
            <Wrap align="center" spacing={3}>
                <Checkbox data-tip="help.cpu" isChecked={!!stats.auto} isDisabled={busy}
                    onChange={e => setStats({ ...stats, auto: e.target.checked, threads: stats.cores })}>
                    {t("Détection automatique")} · {stats.cores} CPU
                </Checkbox>
                <label data-tip="Cœurs CPU">{t("Cœurs CPU")} ({stats.cores}) <select style={{ color: "black", background: "white" }} disabled={stats.auto} value={stats.threads}
                    onChange={e => setStats({ ...stats, threads: Number(e.target.value) })}>
                    {Array.from({ length: stats.cores }, (_, i) => i + 1).map(n => <option key={n}>{n}</option>)}
                </select></label>
                <label data-tip="help.idle">{t("Inactivité")} <select style={{ color: "black", background: "white" }} value={stats.idle}
                    onChange={e => setStats({ ...stats, idle: Number(e.target.value) })}>
                    {[0, 15, 30, 60, 90, 300, 900].map(n => <option key={n} value={n}>{n} s</option>)}
                </select></label>
                <Button isDisabled={busy} size="sm" onClick={() => refresh({ threads: stats.threads, idle: stats.idle, auto: stats.auto })}>
                    {t("Enregistrer")}
                </Button>
            </Wrap>
        </>}
    </Stack>;
}
