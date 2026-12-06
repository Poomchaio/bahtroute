import { describe, expect, it } from "vitest";
import { BITKUB } from "../src/lib/exchanges";
import { fromBaseUnits, toBaseUnits } from "../src/lib/tokens";

describe("toBaseUnits", () => {
  it("converts whole and fractional amounts exactly", () => {
    expect(toBaseUnits("1500", 6)).toBe(1_500_000_000n);
    expect(toBaseUnits("0.1", 6)).toBe(100_000n);
    expect(toBaseUnits("12.345678", 6)).toBe(12_345_678n);
    expect(toBaseUnits(".5", 9)).toBe(500_000_000n);
  });

  it("keeps precision that a float would lose", () => {
    expect(toBaseUnits("123456789.123456789", 9)).toBe(123_456_789_123_456_789n);
  });

  it("drops digits beyond the token's precision", () => {
    expect(toBaseUnits("1.23456789", 6)).toBe(1_234_567n);
  });

  it("accepts thousands separators", () => {
    expect(toBaseUnits("1,500.5", 2)).toBe(150_050n);
  });

  it("rejects anything that is not a plain positive number", () => {
    for (const bad of ["", ".", "abc", "-5", "1e6", "1.2.3"]) {
      expect(() => toBaseUnits(bad, 6), bad).toThrow();
    }
  });
});

describe("fromBaseUnits", () => {
  it("reverses toBaseUnits", () => {
    expect(fromBaseUnits(toBaseUnits("215.9838", 6), 6)).toBeCloseTo(215.9838);
    expect(fromBaseUnits("1000000000", 9)).toBe(1);
  });
});

describe("Bitkub withdrawal fee", () => {
  it("follows the published tiers", () => {
    expect(BITKUB.withdrawFeeThb(21)).toBe(20);
    expect(BITKUB.withdrawFeeThb(100_000)).toBe(20);
    expect(BITKUB.withdrawFeeThb(100_000.01)).toBe(75);
    expect(BITKUB.withdrawFeeThb(500_000)).toBe(75);
    expect(BITKUB.withdrawFeeThb(500_000.01)).toBe(200);
  });
});
