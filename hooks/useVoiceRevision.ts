import { useEffect, useState } from "react";

export function useVoiceRevision(lang?: string) {
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        if (!lang) return;
        const changed = (event: Event) => {
            if (["*", lang].includes((event as CustomEvent<string>).detail)) setRevision(n => n + 1);
        };
        window.addEventListener("lingva-voice", changed);
        return () => window.removeEventListener("lingva-voice", changed);
    }, [lang]);
    return revision;
}
