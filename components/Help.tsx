import { Flex, IconButton, Tooltip } from "@chakra-ui/react";
import { ReactNode, useEffect, useState } from "react";
import { FaRegQuestionCircle } from "react-icons/fa";
import { useUI } from "../locales";

export default function Help({ label, hint, children }: { label: string, hint?: string, children: ReactNode }) {
    const { t } = useUI();
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!open) return;
        const dismiss = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        document.addEventListener("keydown", dismiss);
        return () => document.removeEventListener("keydown", dismiss);
    }, [open]);
    return <Flex data-own-hint="" align="center" gap={1} minW={0}
        onPointerEnter={e => { if (e.pointerType === "mouse") setOpen(true); }}
        onPointerLeave={e => { if (e.pointerType === "mouse") setOpen(false); }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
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
                onClick={event => { event.currentTarget.focus(); setOpen(true); }} />
        </Tooltip>
    </Flex>;
}
