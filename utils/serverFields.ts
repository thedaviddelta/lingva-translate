export const serverFields = {
    LINGVA_OFFLINE: ["Démarrage sans téléchargement", 0],
    LINGVA_MANUAL_DOWNLOADS: ["Autoriser les téléchargements manuels hors ligne", 0],
    LINGVA_ENABLE_GOOGLE_SCRAPER: ["Google Traduction (service externe)", 0],
    LINGVA_NLLB: ["NLLB", 1],
    LINGVA_PIPER: ["Piper", 1],
    LINGVA_OPENVINO: ["Accélération matérielle", 1],
    LINGVA_DOCUMENT_MIB: ["Limite par fichier, audio et EPUB (Mio)", 20, 1, 200],
    LT_CHAR_LIMIT: ["Caractères par passage LibreTranslate (−1 pour illimité)", -1, -1, 2147483647],
    ARGOS_INTRA_THREADS: ["Threads Argos", 2, 1, 64],
    LINGVA_SBD_THREADS: ["Threads de segmentation", 1, 1, 64],
    LINGVA_BUILD_CPUS: ["Processeurs de compilation", 2, 1, 16]
} as const;

export type Field = keyof typeof serverFields;
export const fields = Object.keys(serverFields) as Field[];
export type ServerValues = Record<Field, number>;

export function validateServer(input: ServerValues) {
    return Object.fromEntries(fields.map(key => {
        const value = input[key];
        const [, , min = 0, max = 1] = serverFields[key];
        if (!Number.isSafeInteger(value) || value < min || value > max || (key === "LT_CHAR_LIMIT" && !value))
            throw Error("Invalid " + key);
        return [key, value];
    })) as ServerValues;
}
