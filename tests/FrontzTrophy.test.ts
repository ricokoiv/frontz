import { expect, test } from "vitest";
import { balance, shore, wrap } from "../src/frontz/trophy";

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

test("a match always gets the same shore, clear of the text below", () => {
  const line = shore("Rio 12:34", 190);
  expect(shore("Rio 12:34", 190)).toEqual(line);
  expect(shore("Rio 12:35", 190)).not.toEqual(line);
  // From one side of the card to the other.
  expect(line[0][0]).toBeCloseTo(0);
  expect(line[line.length - 1][0]).toBeCloseTo(1000);
  for (const [, y] of line) {
    expect(y).toBeGreaterThanOrEqual(772 - 190);
    expect(y).toBeLessThanOrEqual(772);
  }
});
