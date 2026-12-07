import { Parser } from "../../src/parser/Parser.js";

const parser = new Parser();

describe("descriptions", () => {
  test.each([
    ['2d6"Fire damage"', { text: "Fire damage", style: "block" }],
    ['2d6 "Fire damage"', { text: "Fire damage", style: "block" }],
    ['2d6 "  Fire damage  "', { text: "Fire damage", style: "block" }],
    ["2d6/* Fire damage */", { text: "Fire damage", style: "block" }],
    ["2d6 /* Fire damage */", { text: "Fire damage", style: "block" }],
    ["2d6// Fire damage", { text: "Fire damage", style: "inline" }],
    ["2d6 // Fire damage", { text: "Fire damage", style: "inline" }],
    [
      '2d6"Fire: \\"burning\\" and \\\\ ice"',
      { text: 'Fire: "burning" and \\ ice', style: "block" },
    ],
    ['2d6"Fire\nand ice"', { text: "Fire\nand ice", style: "block" }],
    [
      '2d6"Keep #, [], and /* comments */ as text"',
      { text: "Keep #, [], and /* comments */ as text", style: "block" },
    ],
  ])("%s", (notation, description) => {
    expect(parser.parse(notation)).toMatchObject({ type: "pool", description });
  });

  test("the first description is used", () => {
    expect(parser.parse('4d6 "first" /* second */')).toMatchObject({
      description: { text: "first", style: "block" },
    });
  });

  test("roll groups take descriptions", () => {
    expect(parser.parse('{4d6, 2d8}"attacks"')).toMatchObject({
      type: "group",
      description: { text: "attacks", style: "block" },
    });
  });

  test("group and pool descriptions remain attached in a composite roll", () => {
    expect(
      parser.parse('{2d6+5}"Fire damage" + 3d8 "Ice damage"'),
    ).toMatchObject({
      type: "binary",
      left: {
        type: "group",
        description: { text: "Fire damage", style: "block" },
      },
      right: {
        type: "pool",
        description: { text: "Ice damage", style: "block" },
      },
    });
  });

  test("a description can be followed by more notation", () => {
    expect(parser.parse('2d6"slashing" + 1d4"fire"')).toMatchObject({
      type: "binary",
      left: { description: { text: "slashing" } },
      right: { description: { text: "fire" } },
    });
    expect(parser.parse("2d6 // slashing\n+ 1d4")).toMatchObject({
      type: "binary",
      left: { description: { text: "slashing", style: "inline" } },
    });
  });

  test.each(["4d6 # fire", "4d6 [fire]", "4d6[fire]"])(
    "removed description syntax %s is rejected",
    (notation) => {
      expect(() => parser.parse(notation)).toThrow();
    },
  );

  test.each(['4d6""', '4d6"   "', '4d6"unfinished', '4d6"invalid\\'])(
    "%s is rejected",
    (notation) => {
      expect(() => parser.parse(notation)).toThrow();
    },
  );

  test("pools without a description have no description property", () => {
    expect(parser.parse("4d6")).not.toHaveProperty("description");
  });
});
