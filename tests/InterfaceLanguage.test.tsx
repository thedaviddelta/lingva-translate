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
