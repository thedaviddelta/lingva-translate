export const imageFormats = [".png", ".jpg", ".jpeg", ".webp"];

export function isOmni(engine: string, model = "") {
    return (engine === "custom" || engine === "lmstudio") && /index[-_ ]translate[-_ ]omni/i.test(model);
}

export const imageType = (file?: File) =>
    !!file && imageFormats.some(ext => file.name.toLowerCase().endsWith(ext));
