import { render, screen, fireEvent } from "./reactUtils";
import ControlHints from "../components/ControlHints";

it("keeps a touch hold on a menu hint separate from a tap and cancels it on scroll", () => {
    jest.useFakeTimers();
    try {
        const activate = jest.fn();
        const { unmount } = render(<>
            <ControlHints />
            <button aria-pressed="false" data-tip="help.Dictionnaires" onClick={activate}>Dictionary tab</button>
        </>);
        const tab = screen.getByText("Dictionary tab");
        const touch = (type: string) => fireEvent(tab, Object.assign(new Event(type, { bubbles: true }), { pointerType: "touch" }));
        touch("pointerdown");
        touch("pointerup");
        fireEvent.click(tab);
        jest.advanceTimersByTime(500);
        expect(activate).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("tooltip")).toBeNull();

        touch("pointerdown");
        jest.advanceTimersByTime(500);
        touch("pointerup");
        fireEvent.click(tab);
        expect(activate).toHaveBeenCalledTimes(1);
        expect(tab).toHaveAttribute("aria-describedby", "lingva-control-hint");
        expect(screen.getByRole("tooltip")).toBeVisible();
        fireEvent.scroll(document);
        expect(tab).not.toHaveAttribute("aria-describedby");

        touch("pointerdown");
        touch("pointercancel");
        jest.advanceTimersByTime(500);
        expect(screen.queryByRole("tooltip")).toBeNull();
        unmount();
    } finally {
        jest.useRealTimers();
    }
});
