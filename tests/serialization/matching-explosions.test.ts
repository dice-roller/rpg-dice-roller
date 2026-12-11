import type { ConciseRollData } from "../../src/index.js";
import { Roll, Roller } from "../../src/index.js";
import { toBase64 } from "../../src/serialization/encode.js";
import { EXPORT_FORMATS } from "../../src/serialization/formats.js";

describe("matching explosion serialization", () => {
  test.each(EXPORT_FORMATS)(
    "round-trips all variants and both set sizes through %s",
    (format) => {
      const source = new Roller();
      const faces = [6, 6, 6, 6, 4, 2];
      const sequence = Array.from({ length: 8 }, () => faces).flat();
      const draw = jest
        .spyOn(source.generator, "integer")
        .mockImplementation((min) => sequence.shift() ?? min);
      const restoredDraw = jest.fn(() => {
        throw new Error("Imported rolls must not draw");
      });
      const options = {
        drawDie: { drawMode: "sync" as const, callback: restoredDraw },
      };
      const rolls = ["!", "!!", "!p", "!!p"].flatMap((prefix) =>
        ["#2", "#"].map((size) =>
          source.roll(`2d6${prefix}${size}>=4cs>=4#sd`),
        ),
      );
      expect(draw).toHaveBeenCalledTimes(48);

      for (const roll of rolls) {
        const restored = Roll.import(roll.export(format), options);
        expect(restored.result).toEqual(roll.result);
        expect(restored.toString()).toBe(roll.toString());
        expect(restored.total).toBe(roll.total);
      }
      const history = new Roller(options);
      history.import(source.export(format));
      expect(history.history.rolls.map(({ result }) => result)).toEqual(
        rolls.map(({ result }) => result),
      );
      expect(history.history.total).toBe(source.history.total);
      expect(restoredDraw).not.toHaveBeenCalled();
    },
  );

  test.each(["#", "#2"])(
    "concise imports with %s retain supplied scores, flags and memberships",
    (size) => {
      const notation = `2d6!!p${size}sd`;
      const matchingSets = [
        { modifierIndex: 0, setIndex: 0, value: 6 },
        { modifierIndex: 0, setIndex: 1, value: 6 },
      ];
      const finished = {
        value: 14,
        initialValue: 6,
        calculationValue: 4,
        flags: ["explode", "compound", "penetrate"] as const,
        matchingSets,
      };
      const input: ConciseRollData = { notation, rolls: [[finished, 12]] };
      const draw = jest.fn(() => {
        throw new Error("Unexpected draw");
      });
      const options = {
        drawDie: { drawMode: "sync" as const, callback: draw },
      };
      const encodings = [
        input,
        JSON.stringify(input),
        toBase64(JSON.stringify(input)),
      ];
      for (const encoding of encodings) {
        const restored = Roll.import(encoding, options);
        expect(restored.total).toBe(16);
        expect(restored.result).toMatchObject({
          node: {
            modifiers: [
              { name: "explode", matchSize: size === "#" ? "any" : 2 },
              { name: "sort" },
            ],
          },
          rolls: [finished, { value: 12, flags: [] }],
        });
        expect(Roll.import(restored.export()).result).toEqual(restored.result);
      }
      expect(draw).not.toHaveBeenCalled();
    },
  );

  test.each([
    0,
    1,
    -2,
    2.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    "2",
    "ANY",
    true,
    null,
    {},
    [],
  ])("rejects an invalid full AST match size (%p)", (matchSize) => {
    const data = new Roll("2d6!1#2").export();
    const node = data.result.node;
    if (node.type !== "pool") throw new Error("Expected a pool");
    Object.assign(node.modifiers[0], { matchSize });
    expect(() => Roll.import(data)).toThrow(/\.matchSize/);
  });

  test("rejects malformed matching memberships in full and concise imports", () => {
    const data = new Roll("2d6!1#2").export();
    if (data.result.type !== "pool") throw new Error("Expected a pool");
    const matchingSets = [{ modifierIndex: 0, setIndex: -1, value: 6 }];
    Object.assign(data.result.rolls[0], { matchingSets });
    expect(() => Roll.import(data)).toThrow(/\.matchingSets\[0\]\.setIndex/);
    expect(() =>
      Roll.import({
        notation: "2d6!#",
        rolls: [[{ value: 6, matchingSets }, 6]],
      }),
    ).toThrow(/\.matchingSets\[0\]\.setIndex/);
  });
});
