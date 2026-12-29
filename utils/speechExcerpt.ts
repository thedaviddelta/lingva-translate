// Keep the existing pronunciation limit, without splitting surrogate pairs.
export function speechExcerpt(text: string) {
    const chars = Array.from(text.trim().slice(0, 402));
    const excerpt = chars.slice(0, 200).join("");
    const space = excerpt.lastIndexOf(" ");
    return chars.length > 200 && space > 0 ? excerpt.slice(0, space) : excerpt;
}
