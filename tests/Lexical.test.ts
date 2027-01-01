import { pick } from "../utils/lexical";

it.each(["ami", "friend", "Freund", "amigo", "amico", "amiga", "朋友", "친구", "猫"])(
    "identifies %s on either side", word => {
        for (const reverse of [false, true]) {
            const text = "… " + word + " !";
            expect(pick(text, 2, 2, reverse)).toMatchObject({ term: word, reverse });
            expect(pick(text, 2, 2 + word.length, reverse)?.term).toBe(word);
        }
    });
it("preserves selected phrases, ignores punctuation and limits context", () => {
    expect(pick("« bon ami »", 0, 11, false)?.term).toBe("bon ami");
    expect(pick("...  ...", 4, 4, false)).toBeUndefined();
    expect(pick("x".repeat(101), 0, 101, false)).toBeUndefined();
    expect(pick("a ".repeat(10000), 5000, 5000, true)?.context.length).toBeLessThanOrEqual(300);
});
