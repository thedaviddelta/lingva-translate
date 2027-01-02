export const asrPacks = ["fr-de", "en", "en-es-it-pt", "ja", "ko", "zh"];
export const asrPackNames = Object.fromEntries(asrPacks.map(pack =>
    ["tinyasr-" + pack, "TinyASR · " + pack.toUpperCase().split("-").join(" / ")]));
