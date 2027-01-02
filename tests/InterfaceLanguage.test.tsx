import { render, screen, fireEvent } from "./reactUtils";
import { localStorageSetMock } from "@mocks/localStorage";
import { catalogs, languages, Locale } from "../locales";
import Page, { ResponseType } from "@pages/[[...slug]]";

it("keeps all nine catalogs complete", () => {
    expect(Object.keys(catalogs)).toHaveLength(9);
    for (const catalog of Object.values(catalogs)) {
        expect(Object.keys(catalog).sort()).toEqual(Object.keys(catalogs.fr).sort());
        expect(Object.values(catalog).every(value => value.trim().length > 0)).toBe(true);
    }
});

it("changes interface language independently from the text and language pair", () => {
    render(<Page type={ResponseType.HOME} />);
    const picker = screen.getByRole("combobox", { name: "Interface language" });
    const text = screen.getByLabelText("Text to translate");
    const source = screen.getByLabelText("Source language") as HTMLSelectElement;
    const target = screen.getByLabelText("Target language") as HTMLSelectElement;
    const pair = [source.value, target.value];
    fireEvent.change(text, { target: { value: "Bonjour 東京" } });
    for (const id of Object.keys(languages) as Locale[]) {
        fireEvent.change(picker, { target: { value: id } });
        expect(picker).toHaveValue(id);
        expect(document.documentElement.lang).toBe(id === "zh" ? "zh-Hans" : id);
        expect(localStorageSetMock).toHaveBeenCalledWith("lingva.ui.language", id);
        expect(text).toHaveValue("Bonjour 東京");
        expect([source.value, target.value]).toEqual(pair);
        expect(screen.getByLabelText(catalogs[id]["Translation query"])).toBeVisible();
    }
});

it("translates every server setting, feature and help topic in all menu languages", async () => {
    const { serverFields } = await import("../utils/serverFields");
    const { featureNames } = await import("../utils/switches");
    const keys = [...Object.values(serverFields).map(field => field[0]), ...Object.values(featureNames),
        ...Object.keys(catalogs.fr).filter(key => key.startsWith("help."))];
    for (const catalog of Object.values(catalogs)) {
        for (const key of keys.filter(k => !["Piper", "NLLB"].includes(k)))
            expect((catalog as Record<string, string>)[key]?.trim()).toBeTruthy();
    }
});

it("localizes unavailable dictation models and explains the current settings tabs", () => {
    for (const catalog of Object.values(catalogs)) {
        expect(catalog["help.audioSize"]).toContain("200");
        expect(catalog["help.audioMinutes"]).toContain("120");
        expect(catalog["Stop audio"].trim()).toBeTruthy();
        expect(catalog["Indisponible"].trim()).toBeTruthy();
        expect(catalog["Installez un modèle Whisper ou TinyASR dans les paramètres."]).toContain("TinyASR");
        expect(catalog["help.Traduction"]).toContain("NLLB");
        expect(catalog["help.Whisper"]).toContain("TinyASR");
        expect(catalog["help.readAloud"]).toContain("TTS");
    }
});

it("uses the visible action names in localized file and dictation guidance", () => {
    for (const catalog of Object.values(catalogs)) {
        expect(catalog["help.Microphone"]).toContain(catalog["Lister les micros"]);
        expect(catalog["help.Transcrire l’audio"]).toContain(catalog["Transcrire"]);
        expect(catalog["Ouvrez cet EPUB dans « Traduire un livre »."]).toContain(catalog["Traduire des fichiers"]);
        expect(catalog["Installez un modèle Whisper ou TinyASR dans les paramètres."]).toContain("STT");
    }
});
