export const speakers = ["Ryan", "Aiden", "Serena", "Vivian", "Uncle_Fu", "Ono_Anna", "Sohee", "Eric", "Dylan"];
export const qwenLanguages = ["en", "fr", "it", "es", "de", "pt", "ja", "ko", "zh", "ru"];
export function speakerFor(lang: string) {
    try {
        const name = localStorage.getItem("lingva.speaker");
        if (name && speakers.includes(name) && qwenLanguages.includes(lang)) return name;
    } catch {}
    return undefined;
}
