import { Flex, IconButton, Tooltip } from "@chakra-ui/react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { FaRegQuestionCircle } from "react-icons/fa";
import { useUI } from "../locales";

export default function Help({ label, hint, children }: { label: string, hint?: string, children: ReactNode }) {
    const { t } = useUI();
    const closeOnTap = useRef(false);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!open) return;
        const dismiss = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        const close = () => setOpen(false);
        window.addEventListener("resize", close);
        document.addEventListener("scroll", close, true);
        document.addEventListener("keydown", dismiss);
        return () => {
            window.removeEventListener("resize", close);
            document.removeEventListener("scroll", close, true);
            document.removeEventListener("keydown", dismiss);
        };
    }, [open]);
    return <Flex data-own-hint="" align="center" gap={1} minW={0}
        onPointerEnter={e => { if (e.pointerType === "mouse") setOpen(true); }}
        onPointerLeave={e => { if (e.pointerType === "mouse") setOpen(false); }}
        onFocus={e => { if (e.target.matches(":focus-visible")) setOpen(true); }} onBlur={() => setOpen(false)}
        onKeyDown={event => {
            if (open && event.key === "Escape") {
                event.stopPropagation();
                setOpen(false);
            }
        }}>
        {children}
        <Tooltip hasArrow isOpen={open} label={t(hint ?? "help." + label)} maxW="min(21rem, 90vw)" p={3}>
            <IconButton type="button" aria-label={t("Aide") + " · " + t(label)}
                icon={<FaRegQuestionCircle />} variant="ghost" size="xs" flexShrink={0}
                sx={{ "@media (pointer: coarse)": { minW: 10, minH: 10 } }}
                aria-expanded={open}
                onPointerDown={e => { closeOnTap.current = e.pointerType === "touch" && open; }}
                onClick={event => {
                    event.currentTarget.focus({ preventScroll: true });
                    setOpen(!closeOnTap.current);
                    closeOnTap.current = false;
                }} />
        </Tooltip>
    </Flex>;
}
