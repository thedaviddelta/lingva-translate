import { render, screen } from "./reactUtils";
import userEvent from "@testing-library/user-event";
import LanguageManager from "@components/LanguageManager";

it("describes shared changes in English and does not send canceled requests", async () => {
    const user = userEvent.setup();
    const previous = global.fetch;
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({
        enabled: true, downloads: true, items: [
            { id: "dict:ms", installed: false },
            { id: "model:en:de", installed: true, size: 1048576 }
        ]
    }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
        render(<LanguageManager />);
        await user.click(screen.getByRole("button", { name: "Manage languages" }));
        await user.type(await screen.findByLabelText("Admin key"), "example");
        await user.click(screen.getByRole("button", { name: "Download" }));
        expect(confirm).toHaveBeenLastCalledWith("Download the Malay dictionary from the internet?");
        await user.click(screen.getByRole("button", { name: "Argos models" }));
        await user.click(screen.getByRole("button", { name: "Remove" }));
        expect(confirm).toHaveBeenLastCalledWith("Remove the English → German model for all users?");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
        global.fetch = previous;
        confirm.mockRestore();
    }
});
