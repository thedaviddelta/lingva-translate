export const nllbVersions = [
    { engine: "nllb", version: "600m", name: "NLLB-200 · 600M" },
    { engine: "nllb-1.3b", version: "1.3b", name: "NLLB-200 · 1,3B" },
    { engine: "nllb-3.3b", version: "3.3b", name: "NLLB-200 · 3,3B" }
];

export const isNllb = (engine: string) => nllbVersions.some(entry => entry.engine === engine);
