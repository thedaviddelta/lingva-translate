import { nllbVersions } from "./nllbVersions";

export const engineNames: Record<string, string> = {
    libretranslate: "LibreTranslate · local",
    "google-scraper": "Google Traduction · en ligne",
    ...Object.fromEntries(nllbVersions.map(v => [v.engine, v.name])),
    ollama: "Ollama", lmstudio: "LM Studio", custom: "API compatible OpenAI"
};
export const featureNames: Record<string, string> = {
    files: "Traduire des fichiers", audio: "Transcrire l’audio", books: "Traduire un livre",
    speech: "Synthèse vocale", dictionary: "Dictionnaires",
    automatic: "Traduction automatique"
};
export type Switches = Record<string, boolean>;
