import { useEffect, useState } from "react";
import { Button, HStack, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader,
    ModalOverlay, Progress, Stack, Text, useDisclosure } from "@chakra-ui/react";

type Resource = { id: string, size: number, installed: boolean, protected: boolean };
type Inventory = { items: Resource[], busy: string, error: string, enabled: boolean, downloads: boolean };

function label(id: string) {
    const names = new Intl.DisplayNames(["en"], { type: "language" });
    return id.split(":").slice(1).map(code => {
        try { return names.of(code.replace("_", "-")) || code; } catch { return code; }
    }).join(" → ");
}

export default function LanguageManager() {
    const { isOpen, onOpen, onClose } = useDisclosure();
    const [password, setPassword] = useState("");
    const [filter, setFilter] = useState("");
    const [kind, setKind] = useState("dict");
    const [data, setData] = useState<Inventory>();
    const [error, setError] = useState("");
    const [refresh, setRefresh] = useState(0);
    const [sending, setSending] = useState(false);
    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        async function load() {
            try {
                const response = await fetch("/api/resources");
                const state = await response.json();
                if (!response.ok) throw Error(state.error);
                if (cancelled) return;
                setData(state);
                if (state.busy) timer = setTimeout(load, 2000);
            } catch (e) {
                if (!cancelled) setError(e instanceof Error ? e.message : "Language list unavailable.");
            }
        }
        void load();
        return () => { cancelled = true; clearTimeout(timer); };
    }, [isOpen, refresh]);

    async function change(item: Resource) {
        const action = item.installed ? "remove" : "install";
        const resource = label(item.id) + (kind === "dict" ? " dictionary" : " model");
        const question = item.installed
            ? `Remove the ${resource} for all users?`
            : `Download the ${resource} from the internet?`;
        if (!confirm(question)) return;
        setSending(true);
        setError("");
        try {
            const response = await fetch("/api/resources", { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: item.id, password }) });
            const result = await response.json();
            if (!response.ok) throw Error(result.error);
            setData(old => old && { ...old, busy: item.id, error: "" });
            setRefresh(n => n + 1);
        } catch (e) {
            setError(e instanceof Error ? e.message : "Operation failed.");
        } finally { setSending(false); }
    }

    const items = data?.items.filter(item => item.id.startsWith(kind + ":") &&
        (label(item.id) + " " + item.id.slice(kind.length + 1)).toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => Number(b.installed) - Number(a.installed) || label(a.id).localeCompare(label(b.id), "en"));
    return <>
        <Button size="sm" variant="outline" onClick={() => { setError(""); onOpen(); }}>Manage languages</Button>
        <Modal isOpen={isOpen} onClose={() => { setPassword(""); onClose(); }} size="xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>Local languages</ModalHeader>
                <ModalCloseButton />
                <ModalBody pb={6}>
                    <Stack spacing={3}>
                        <HStack>
                            {["dict", "model"].map(id => <Button key={id} size="sm" isActive={kind === id}
                                onClick={() => { setKind(id); setFilter(""); }}>
                                {id === "dict" ? "Dictionaries" : "Argos models"}</Button>)}
                        </HStack>
                        <Input aria-label="Filter languages" placeholder="Search for a language" value={filter}
                            onChange={event => setFilter(event.target.value)} />
                        {data && (data.enabled ? <Input type="password" autoComplete="off" aria-label="Admin key"
                            placeholder="Admin key required to make changes" value={password}
                            onChange={event => setPassword(event.target.value)} /> : <Text>Administration is disabled.</Text>)}
                        {data && !data.downloads && <Text>Downloads are disabled in offline mode.</Text>}
                        {kind === "model" && <Text fontSize="sm">Install both directions for two-way translation. After making changes, wait one minute and refresh the page.</Text>}
                        {(!data && !error || data?.busy) && <Progress isIndeterminate />}
                        {data?.busy && <Text role="status">Working on {label(data.busy)}</Text>}
                        {(error || data?.error) && <Text role="alert">{error || data?.error}</Text>}
                        {items?.map(item => <HStack key={item.id} justify="space-between">
                            <Text>{label(item.id)} {item.installed && " · " + (item.size / 1048576).toFixed(1) + " MiB"}</Text>
                            {item.protected && item.installed ? <Text fontSize="sm">Required</Text> :
                                <Button size="sm" variant="outline" colorScheme={item.installed ? "red" : "lingva"}
                                    isDisabled={!password || sending || !!data?.busy || !item.installed && !data?.downloads}
                                    onClick={() => change(item)}>{item.installed ? "Remove" : "Download"}</Button>}
                        </HStack>)}
                        {items?.length === 0 && <Text>No results.</Text>}
                    </Stack>
                </ModalBody>
            </ModalContent>
        </Modal>
    </>;
}
