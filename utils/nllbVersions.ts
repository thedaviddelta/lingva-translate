export const nllbVersions = [
    { engine: "nllb-3.3b", version: "3.3b", name: "NLLB-200 · 3,3B" }
];

export const isNllb = (engine: string) => nllbVersions.some(entry => entry.engine === engine);
