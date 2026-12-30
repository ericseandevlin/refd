import { describe, expect, it, vi } from "vitest";
import { menuEscape, showLabel } from "./shared";

describe("menuEscape (#1662)", () => {
  it("closes the menu on Escape and keeps the drawer from closing too", () => {
    const close = vi.fn();
    const stopPropagation = vi.fn();
    menuEscape(close)({ key: "Escape", stopPropagation });
    expect(close).toHaveBeenCalledOnce();
    expect(stopPropagation).toHaveBeenCalledOnce();
  });
  it("ignores other keys", () => {
    const close = vi.fn();
    const stopPropagation = vi.fn();
    menuEscape(close)({ key: "ArrowDown", stopPropagation });
    expect(close).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();
  });
});

describe("showLabel (#2896)", () => {
  it("says one role or find without an s", () => {
    expect(showLabel(1, true)).toBe("Show 1 role");
    expect(showLabel(1, false)).toBe("Show 1 find");
  });
  it("uses the plural for none and many", () => {
    expect(showLabel(0, true)).toBe("Show 0 roles");
    expect(showLabel(12, false)).toBe("Show 12 finds");
  });
});
