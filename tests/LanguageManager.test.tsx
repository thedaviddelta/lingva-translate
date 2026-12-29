import { render, screen, waitFor } from "./reactUtils";
import userEvent from "@testing-library/user-event";
import LanguageManager from "@components/LanguageManager";
import { catalogs } from "../locales";

it("keeps inventory read-only before unlock and cancels changes before sending them", async () => {
    const user = userEvent.setup();
    const previous = global.fetch;
    const secure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
    const fetchMock = jest.fn(async (url: string) => ({ ok: true, json: async () => url === "/api/settings" ? { ollama: {}, lmstudio: {}, custom: {} } :
        url === "/api/engines" ? { ollama: "sample-model" } :
        url === "/api/dictation" ? { models: ["tiny"] } : {
        enabled: true, downloads: true, items: [
            { id: "dict:ms", installed: false, size: 6197038 },
            { id: "model:en:de", installed: true, size: 1048576 }
        ]
    }}));
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
        render(process.env.NEXT_PUBLIC_LINGVA_MANAGER === "1" ? <></> : <LanguageManager />);
        const t = document.documentElement.lang === "en" ? catalogs.en : catalogs.fr;
        const button = (name: string) => screen.getByRole("button", { name });
        await user.click(button(t["Paramètres"]));
        await waitFor(() => expect(screen.getByText(/sample-model/)).toBeVisible());
        expect(screen.queryByText(/LM Studio/)).toBeNull();
        expect(screen.queryByLabelText(t["Clé API"])).toBeNull();
        await user.click(button(t["Dictionnaires"]));
        expect(screen.queryByRole("button", { name: t["Télécharger"] })).toBeNull();
        await user.type(screen.getByLabelText(t["Clé d’administration"]), "example");
        await user.click(button(t["Déverrouiller"]));
        await user.click(button(t["Télécharger"]));
        expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining(t["Télécharger ce dictionnaire"]));
        await user.click(button(t["Modèles Argos"]));
        await user.click(button(t["Supprimer"]));
        expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining(t["Supprimer ce modèle"]));
        const requests = fetchMock.mock.calls.filter(([url]) => url === "/api/resources");
        expect(requests).toHaveLength(2);
        expect(requests[1]).toEqual(["/api/resources", expect.objectContaining({
            method: "POST", body: JSON.stringify({ action: "list", password: "example" })
        })]);
    } finally {
        global.fetch = previous;
        confirm.mockRestore();
        if (secure) Object.defineProperty(window, "isSecureContext", secure);
        else Reflect.deleteProperty(window, "isSecureContext");
    }
});
