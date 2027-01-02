import { getAudio, getTranslationInfo, isValidCode, LanguageType } from "lingva-scraper";
import { TranslationProviderError, translationProvider } from "lingva-local/dist/providers";
import * as local from "lingva-local/dist/server";
import { getPronunciationAudio as localAudio } from "./speech";
import { googleText } from "./googleText";

// Keep the original speech and metadata providers for default installations.
export const getPronunciationAudio: typeof local.getPronunciationAudio = async (...args) =>
    translationProvider() === "google-scraper" ? (isValidCode(args[0], LanguageType.TARGET) ? getAudio(args[0], args[1], args[2]) : null) : localAudio(...args);

export const getEnrichedTranslation: typeof local.getEnrichedTranslation = async (source, target, query) => {
    if (translationProvider() !== "google-scraper")
        return local.getEnrichedTranslation(source, target, query);
    if (!isValidCode(source, LanguageType.SOURCE) || !isValidCode(target, LanguageType.TARGET))
        throw new TranslationProviderError("Unsupported Google language");
    const translation = await googleText(source, target, query).catch(() => null);
    if (!translation) throw new TranslationProviderError("Google translation unavailable");
    const info = await getTranslationInfo(source, target, query);
    return { translation, info };
};
