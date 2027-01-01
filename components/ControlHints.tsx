import { useEffect } from "react";
import { useUI } from "../locales";

// Shared hints for native controls, including dynamically added resources in modal portals.
// Never use the value of an input, a translation or a file name as tooltip text.
const hints: Record<string, string> = {
    "Traduire le texte": "help.Traduire le texte", "Traduire des fichiers": "help.Traduire des fichiers",
    "Transcrire l’audio": "help.Transcrire l’audio", "Traduire un livre": "help.Traduire un livre",
    "Source language": "help.Source language", "Target language": "help.Target language",
    "Moteur": "help.Moteur",
    "Translation query": "help.Traduire le texte", "Translation result": "Translation result",
    "Fichier texte": "help.Traduire des fichiers", "Fichier audio": "Choisir un fichier audio",
    "Livre EPUB": "help.Traduire un livre", "Transcrire": "help.Transcrire l’audio",
    "Démarrer l’enregistrement": "help.record", "Lister les micros": "help.Microphone",
    "Ouvrir la dictée": "Pour choisir un micro et enregistrer, ouvrez Lingva en HTTPS. Vous pouvez aussi importer un fichier ci-dessous.",
    "Traduire": "Traduire le texte saisi", "Pause": "help.pause", "Reprendre": "help.resume",
    "Exporter la traduction": "help.export", "Exporter la transcription": "help.export",
    "Déverrouiller": "Déverrouillez les réglages avec la clé d’administration du serveur (LINGVA_ADMIN_TOKEN). La fermeture de cette fenêtre les verrouille.",
    "Clé d’administration": "Déverrouillez les réglages avec la clé d’administration du serveur (LINGVA_ADMIN_TOKEN). La fermeture de cette fenêtre les verrouille.",
    "Traduction": "help.Traduction", "Modèles Argos": "help.Modèles Argos", "Dictionnaires": "help.Dictionnaires",
    "Whisper": "help.Whisper", "Piper": "help.Piper", "NLLB": "help.NLLB", "Serveur": "help.Serveur",
    "Clé API": "help.api", "Identifiant du modèle": "help.model", "Modèles disponibles": "help.model",
    "Enregistrer": "help.save", "Utiliser": "help.voice", "Supprimer": "help.remove", "Télécharger": "help.download",
    "Réglages du déploiement": "Remplacer les réglages enregistrés par ceux du déploiement ?",
    "Enregistrer et redémarrer Lingva": "Le redémarrage interrompt les travaux en cours pour tous les utilisateurs. Les profils externes restent indépendants des téléchargements.",
    "Filtrer les langues": "Rechercher une langue", "Modèle vocal": "help.Modèle vocal",
    "Microphone": "help.Microphone", "Original": "Transcription modifiable", "Traduction locale": "Translation result"
};
const selector = "button,select,input,textarea,summary,label,a[href],[data-tip]";

export default function ControlHints() {
    const { t } = useUI();
    useEffect(() => {
        const labels = new Map(Object.entries(hints).map(([label, hint]) => [t(label), t(hint)]));
        const bubble = document.createElement("div");
        bubble.id = "lingva-control-hint";
        bubble.setAttribute("role", "tooltip");
        bubble.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;width:max-content;max-width:min(22rem,90vw);padding:8px 12px;border-radius:6px;background:#17202c;color:white;font:14px/1.45 system-ui;box-shadow:0 2px 12px #0005;border:1px solid #718096;overflow-wrap:anywhere";
        let target: HTMLElement | null = null;
        let timer: ReturnType<typeof setTimeout>;
        function hide() {
            clearTimeout(timer);
            if (target?.getAttribute("aria-describedby") === bubble.id) target.removeAttribute("aria-describedby");
            bubble.remove();
            target = null;
        }
        function show(event: Event) {
            if (!(event.target instanceof Element)) return;
            const node = event.target.closest<HTMLElement>(selector);
            if (node === target) return;
            hide();
            if (!node || node.closest("[data-own-hint]") || node.matches(".chakra-modal__close-btn")) return;
            const key = node.closest<HTMLElement>("[data-tip]")?.dataset.tip;
            const label = node.getAttribute("aria-label") || node.querySelector("input")?.getAttribute("aria-label") ||
                (node.matches("button,label,a") ? (node.innerText ?? node.textContent ?? "").trim() : node.closest("label")?.firstChild?.textContent?.trim());
            // Icon buttons and the language picker already have Chakra tooltips.
            if (!key && (node.matches("button[aria-label],a[aria-label]") || label === t("Langue de l’interface"))) return;
            const message = key ? t(key) : node.matches("summary") ? t("help.details") :
                node.id === "book-size" ? t("help.Taille maximale des passages") :
                node.id.startsWith("engine-url-") ? t("Adresse accessible depuis le serveur Lingva") :
                label && (labels.get(label) || label);
            if (!message) return;
            target = node;
            timer = setTimeout(() => {
                if (!node.isConnected) return hide();
                const box = node.getBoundingClientRect();
                bubble.textContent = message;
                (node.closest('[role="dialog"]') || document.body).appendChild(bubble);
                if (!node.hasAttribute("aria-describedby")) node.setAttribute("aria-describedby", bubble.id);
                const x = Math.max(6, Math.min(innerWidth - bubble.offsetWidth - 6, box.left + (box.width - bubble.offsetWidth) / 2));
                const y = box.top > bubble.offsetHeight + 10 ? box.top - bubble.offsetHeight - 7 : box.bottom + 7;
                // Chakra animates dialogs using transforms, which can change the fixed positioning origin.
                bubble.style.left = bubble.style.top = "0px";
                const origin = bubble.getBoundingClientRect();
                bubble.style.left = x - origin.left + "px";
                bubble.style.top = Math.max(4, Math.min(innerHeight - bubble.offsetHeight - 6, y)) - origin.top + "px";
            }, 380);
        }
        // Touch focus follows a tap. Do not cover the newly opened panel
        // with a hover hint. A deliberate hold shows the hint without switching.
        let touch = false;
        let held: HTMLElement | null = null;
        function start(event: PointerEvent) {
            hide();
            touch = event.pointerType === "touch";
            held = touch && event.target instanceof Element
                ? event.target.closest<HTMLElement>("button[aria-pressed]") : null;
            if (held) show(event);
        }
        function release() {
            if (!held) return;
            if (bubble.isConnected) timer = setTimeout(hide, 3500);
            else hide();
        }
        function suppress(event: MouseEvent) {
            if (held && bubble.isConnected && event.target instanceof Node && held.contains(event.target)) {
                event.preventDefault();
                event.stopPropagation();
            }
        }
        function keyboard() {
            touch = false;
            held = null;
            hide();
        }
        function hover(event: PointerEvent) {
            if (event.pointerType === "touch") return;
            touch = false;
            show(event);
        }
        function focus(event: FocusEvent) {
            if (!touch) show(event);
        }
        function leave(event: PointerEvent) {
            if (event.pointerType === "touch") return;
            if (target && (!(event.relatedTarget instanceof Node) || !target.contains(event.relatedTarget))) hide();
        }
        const events = ["scroll", "pointercancel"];
        function blur() {
            if (!touch) hide();
        }
        window.addEventListener("resize", hide);
        events.forEach(name => document.addEventListener(name, hide, true));
        document.addEventListener("pointerdown", start, true);
        document.addEventListener("pointerup", release, true);
        document.addEventListener("click", suppress, true);
        document.addEventListener("contextmenu", suppress, true);
        document.addEventListener("keydown", keyboard, true);
        document.addEventListener("focusout", blur, true);
        document.addEventListener("pointerover", hover);
        document.addEventListener("pointerout", leave);
        document.addEventListener("focusin", focus);
        return () => {
            hide();
            window.removeEventListener("resize", hide);
            events.forEach(name => document.removeEventListener(name, hide, true));
            document.removeEventListener("pointerdown", start, true);
            document.removeEventListener("pointerup", release, true);
            document.removeEventListener("click", suppress, true);
            document.removeEventListener("contextmenu", suppress, true);
            document.removeEventListener("keydown", keyboard, true);
            document.removeEventListener("focusout", blur, true);
            document.removeEventListener("pointerover", hover);
            document.removeEventListener("pointerout", leave);
            document.removeEventListener("focusin", focus);
        };
    }, [t]);
    return null;
}
