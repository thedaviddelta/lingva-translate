import { useVoiceRevision } from "@hooks/useVoiceRevision";
import { Button, Stack, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useUI } from "../locales";
import { download } from "@hooks/useFileJob";
import { fullSpeech, asWav } from "@utils/voice";

export default function VoiceClip({ text, lang, name, automatic = false }: {
    text: string, lang: string, name: string, automatic?: boolean
}) {
    const { t } = useUI();
    const revision = useVoiceRevision(lang);
    const [generate, setGenerate] = useState(automatic ? 1 : 0);
    const [clip, setClip] = useState<{ blob: Blob, url: string }>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!generate) return;
        setClip(undefined);
        setFailed(false);
        const controller = new AbortController();
        const { signal } = controller;
        let url = "";
        async function synthesize() {
            const blob = await fullSpeech(text, lang, signal);
            signal.throwIfAborted();
            url = URL.createObjectURL(blob);
            setClip({ blob, url });
        }
        synthesize().catch(() => { if (!signal.aborted) setFailed(true); });
        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [text, lang, generate, revision]);
    return <Stack>
        {failed && <Text role="alert">{t("An error occurred while retrieving the audio")}</Text>}
        {clip ? <>
            <audio controls preload="metadata" style={{ width: "100%" }} aria-label={t("Play audio")} src={clip.url} />
            <Button onClick={() => download(name + ".mp3", clip.blob)}>{t("Télécharger")} · MP3</Button>
            <Button onClick={async () => {
                try { download(name + ".wav", await asWav(clip.blob)); }
                catch { setFailed(true); }
            }}>{t("Télécharger")} · WAV</Button>
        </> : <Button isDisabled={!text.trim()} isLoading={!!generate && !failed} loadingText="MP3" onClick={() => {
            setFailed(false);
            setGenerate(n => n + 1);
        }}>{t("Play audio")} · MP3</Button>}
    </Stack>;
}
