import { Button, Flex, Progress, Stack, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import type { Transfer } from "@utils/transfer";
import { useUI } from "../locales";

type Endpoint = "resources" | "voices" | "whisper";
type Storage = { sizes: Record<string, number>, free: number };

async function read(endpoint: Endpoint, action: string, password: string, signal: AbortSignal) {
    const response = await fetch("/api/" + endpoint, { method: "POST", signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, password }) });
    if (!response.ok) throw Error();
    return response.json();
}

function useBytes() {
    const { locale, t } = useUI();
    return (n: number) => {
        const large = n >= 1073741824;
        const value = n / (large ? 1073741824 : 1048576);
        return value.toLocaleString(locale, { maximumFractionDigits: 2 }) + " " + t(large ? "GiB" : "Mio");
    };
}

export function StoragePanel({ password }: { password: string }) {
    const { t } = useUI();
    const bytes = useBytes();
    const [data, setData] = useState<Storage>();
    const [failed, fail] = useState(false);
    const [version, refresh] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        async function load() {
            try {
                const result = await read("resources", "storage", password, controller.signal);
                if (!controller.signal.aborted) { setData(result); fail(false); }
            } catch { if (!controller.signal.aborted) fail(true); }
            if (!controller.signal.aborted) timer = setTimeout(load, 15000);
        }
        void load();
        return () => { controller.abort(); clearTimeout(timer); };
    }, [password, version]);
    const labels: Record<string, string> = { argos: t("Modèles Argos"), dict: t("Dictionnaires"),
        nllb: "NLLB", whisper: "Whisper / TinyASR", piper: "Piper / Qwen3-TTS" };
    return <Stack spacing={2} borderBottomWidth="1px" pb={4}>
        <Flex justify="space-between" align="center">
            <Text fontWeight="bold">{t("storage.title")}</Text>
            <Button size="sm" aria-label={t("help.refresh")} onClick={() => refresh(n => n + 1)}>↻</Button>
        </Flex>
        {failed ? <Text role="alert">{t("Inventaire indisponible.")}</Text> : !data ? <Progress isIndeterminate /> : <>
            {Object.entries(labels).map(([id, label]) => <Flex key={id} justify="space-between">
                <Text>{label}</Text><Text>{bytes(data.sizes[id])}</Text>
            </Flex>)}
            <Flex justify="space-between" fontWeight="semibold">
                <Text>{t("storage.total")}</Text><Text>{bytes(Object.values(data.sizes).reduce((a, b) => a + b, 0))}</Text>
            </Flex>
            <Flex justify="space-between"><Text>{t("storage.free")}</Text><Text>{bytes(data.free)}</Text></Flex>
        </>}
    </Stack>;
}

export function TransferPanel({ password, endpoint, active }: {
    password: string, endpoint: Endpoint, active: boolean
}) {
    const { t } = useUI();
    const bytes = useBytes();
    const [info, setInfo] = useState<Transfer | null>(null);
    useEffect(() => {
        if (!password) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        async function poll() {
            let progress = null;
            try { progress = await read(endpoint, "progress", password, controller.signal); }
            catch { /* The owning form reports installation errors. */ }
            if (controller.signal.aborted) return;
            setInfo(progress);
            if (active || progress) timer = setTimeout(poll, 750);
        }
        void poll();
        return () => { controller.abort(); clearTimeout(timer); };
    }, [password, endpoint, active]);
    if (!info) return active ? <Progress isIndeterminate /> : null;
    const { phase, done, total, rate } = info;
    const moving = phase === "download" || phase === "copy";
    const percent = total ? Math.min(100, Math.floor(100 * done / total)) : 0;
    const seconds = rate && total > done ? Math.ceil((total - done) / rate) : 0;
    return <Stack spacing={1}>
        <Text fontSize="sm" role="status">{t("transfer." + phase)}{moving && total > 0 && " · " + percent + " %"}</Text>
        <Progress aria-label={t("transfer." + phase)} colorScheme="lingva" isIndeterminate={!moving || !total} value={percent} />
        {moving && <Text fontSize="sm">{bytes(done)}{total > 0 && " / " + bytes(total)}
            {rate > 0 && " · " + bytes(rate) + "/s"}
            {seconds > 0 && " · " + t("transfer.eta") + " ≈ " + (seconds >= 60 ? Math.floor(seconds / 60) + " min " : "") + seconds % 60 + " s"}
        </Text>}
    </Stack>;
}
