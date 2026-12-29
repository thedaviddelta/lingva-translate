export type VoiceOptions = {
    language: "auto" | "fr" | "en";
    model: string;
    mic: string;
    punctuation: boolean;
    translate: boolean;
    style: "off" | "clear" | "formal" | "concise";
};

export const defaults: VoiceOptions = {
    language: "auto", model: "tiny", mic: "", punctuation: true, translate: false, style: "off"
};

export const presets: Record<string, VoiceOptions> = {
    "Dictée fidèle": defaults,
    "Notes": { ...defaults, style: "concise" },
    "Courriel": { ...defaults, style: "formal" },
    "Sous-titres": { ...defaults, punctuation: false },
    "Traduction": { ...defaults, translate: true }
};

export function punctuate(text: string, enabled: boolean) {
    if (!enabled) return text.replace(/[ \t]*[,;:!?….]+(?=\s|$)/g, "").trim();
    return text.split("\n").map(line => {
        const value = line.trim();
        if (!value) return "";
        return value[0].toLocaleUpperCase() + value.slice(1) + (/[.!?…»”"]$/.test(value) ? "" : ".");
    }).join("\n");
}
