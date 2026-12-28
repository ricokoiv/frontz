import { expect, test } from "vitest";
import { balance, wrap } from "../src/frontz/trophy";

const chars = (s: string) => s.length;

test("a card's text breaks between words and ends in time", () => {
  expect(wrap("one two three", 7, 2, chars)).toEqual(["one two", "three"]);
  expect(wrap("a, b, c, d, e", 5, 2, chars)).toEqual(["a, b,", "c, d…"]);
  // A word longer than the line still gets one.
  expect(wrap("overlong x", 4, 2, chars)).toEqual(["overlong", "x"]);
});

test("no word of a card's text is left on a line of its own", () => {
  const px = (s: string) => s.length * 10;
  expect(wrap("aa bb cc dd ee", 110, 2, px)).toEqual(["aa bb cc dd", "ee"]);
  expect(balance("aa bb cc dd ee", 110, 2, px)).toEqual(["aa bb cc", "dd ee"]);
  // Cut off already: it keeps all the room it has.
  expect(balance("aa bb cc dd ee ff", 50, 2, px)).toEqual(["aa bb", "cc dd…"]);
});
