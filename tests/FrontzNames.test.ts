import { describe, expect, it } from "vitest";
import { cutAtNames } from "../src/frontz/names";

describe("cutAtNames", () => {
  it("puts the names at every other place", () => {
    expect(cutAtNames("A-Team broke Söders", ["Söders", "A-Team"])).toEqual([
      "",
      "A-Team",
      " broke ",
      "Söders",
      "",
    ]);
  });
  it("takes the longest name", () => {
    expect(
      cutAtNames("Truce with Old Town Boys", ["Old Town", "Old Town Boys"]),
    ).toEqual(["Truce with ", "Old Town Boys", ""]);
  });
  it("leaves parts of words alone, and takes any characters", () => {
    expect(cutAtNames("Truce over", ["ru", ""])).toEqual(["Truce over"]);
    expect(cutAtNames("(x|y)* 👋", ["(x|y)*"])).toEqual(["", "(x|y)*", " 👋"]);
  });
});
