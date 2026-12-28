import { getAudio, getTranslationInfo } from "lingva-scraper";
import { TranslationProviderError, translationProvider } from "lingva-local/dist/providers";
import * as local from "lingva-local/dist/server";
import { googleText } from "./googleText";

// Keep the original speech and metadata providers for default installations.
export const getPronunciationAudio: typeof local.getPronunciationAudio = (...args) =>
    translationProvider() === "google-scraper" ? getAudio(...args) : local.getPronunciationAudio(...args);

export const getEnrichedTranslation: typeof local.getEnrichedTranslation = async (source, target, query) => {
    if (translationProvider() !== "google-scraper")
        return local.getEnrichedTranslation(source, target, query);
    const translation = await googleText(source, target, query).catch(() => null);
    if (!translation) throw new TranslationProviderError("Google translation unavailable");
    const info = await getTranslationInfo(source, target, query);
    return { translation, info };
};
