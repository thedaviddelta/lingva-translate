declare module "gpt-tokenizer/encoding/cl100k_base" {
    export function countTokens(input: string, options?: { disallowedSpecial: Set<string> }): number;
}
