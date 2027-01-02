export type Selection = { term: string, context: string, reverse: boolean };

export function pick(value: string, start: number, end: number, reverse: boolean): Selection | undefined {
    if (end - start > 100) return;
    const offset = Math.max(0, start - 150);
    const context = value.slice(offset, end + 150);
    let term = value.slice(start, end).trim();
    if (start === end) {
        const pos = start - offset;
        if (typeof Intl.Segmenter === "function") {
            const segments = new Intl.Segmenter(undefined, { granularity: "word" }).segment(context);
            const here = segments.containing(pos);
            const part = here?.isWordLike ? here : segments.containing(pos - 1);
            if (part?.isWordLike) term = part.segment;
        } else {
            const match = Array.from(context.matchAll(/[\p{L}\p{M}\d]+/gu))
                .find(m => m.index! <= pos && m.index! + m[0].length >= pos);
            if (match) term = match[0];
        }
    }
    term = term.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
    return term && term.length <= 100 ? { term, context, reverse } : undefined;
}

export function code(lang: string) {
    return lang.split(/[-_]/)[0].toLowerCase();
}
