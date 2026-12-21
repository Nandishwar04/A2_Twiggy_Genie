import { describe, expect, it } from "vitest";
import { UTTERANCES, scoreTranscript } from "./voice-score";

const score = (n: number, heard: string) => scoreTranscript(UTTERANCES[n - 1]!, heard);
describe("transcript scoring", () => {
  it("passes each phrase as it was said", () => {
    for (const [i, u] of UTTERANCES.entries()) expect(score(i + 1, u.said)).toEqual({ pass: true, missing: [], roman: true, flipped: false, wordErrorRate: 0 });
  });
  it("accepts digits and other spellings, but still counts them as differences", () => {
    expect(score(2, "300 rupees ke andar best option batao")).toMatchObject({ pass: true, wordErrorRate: 0.25 });
  });
  it.each([
    [3, "Ek chicken biryani add kar do."], [3, "Do paneer biryani add kar do."], [2, "Teen thousand rupees ke andar best option batao."], [4, "Quantity ten kar do."],
    [7, "Order place karna."], [8, "Haan, confirm mat karo."], [10, "Order cancel mat karo."], [5, ""], [5, "कार्ट दिखाओ"],
  ] as const)("fails phrase %i heard as %j", (n, heard) => expect(score(n, heard).pass).toBe(false));
  it("fails a translation, even though an agent would understand it", () => { expect(score(7, "No, do not place the order.").pass).toBe(false); });
});
