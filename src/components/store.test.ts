import { describe, expect, it } from "vitest";
import { clearIfShown } from "./store";

describe("clearIfShown (#2898)", () => {
  const floor = "The floor is above the pay that would make you jump.";
  it("takes down the error a refused profile save showed", () => {
    expect(clearIfShown(floor, floor)).toBeNull();
  });
  it("keeps an error from something else", () => {
    expect(clearIfShown("That file is too big.", floor)).toBe("That file is too big.");
    expect(clearIfShown("That file is too big.", null)).toBe("That file is too big.");
  });
  it("leaves no error as none", () => {
    expect(clearIfShown(null, floor)).toBeNull();
  });
});
