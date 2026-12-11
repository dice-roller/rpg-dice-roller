import { ImportError } from "../../src/errors/ImportError.js";
import { Roll, Roller } from "../../src/index.js";
import type { ConciseRollData } from "../../src/index.js";
import { toBase64 } from "../../src/serialization/encode.js";
import { EXPORT_FORMATS } from "../../src/serialization/formats.js";

const notation = "8d10>=6=10:2#2cs=10#2cf<=7#2sd";
const targetPair = { modifierIndex: 0, ruleIndex: 1, setIndex: 0, value: 10 };
const successPair = { modifierIndex: 1, setIndex: 0, value: 10 };
const failurePair = { modifierIndex: 2, setIndex: 0, value: 7 };

describe("critical matching serialization", () => {
  test.each(EXPORT_FORMATS)(
    "round-trips rolls and histories through %s",
    (format) => {
      const source = new Roller();
      const draws = [10, 7, 10, 2, 10, 7, 10, 3, 10];
      jest
        .spyOn(source.generator, "integer")
        .mockImplementation((min) => draws.shift() ?? min);
      const rolls = [source.roll(notation), source.roll("d10cs")];
      const extended = rolls[0];

      expect(extended.result).toMatchObject({
        rolls: [
          {
            value: 10,
            flags: ["target-success", "critical-success"],
            matchingSets: [targetPair, successPair],
          },
          { value: 10, matchingSets: [targetPair, successPair] },
          {
            value: 10,
            matchingSets: [
              { ...targetPair, setIndex: 1 },
              { ...successPair, setIndex: 1 },
            ],
          },
          {
            value: 10,
            matchingSets: [
              { ...targetPair, setIndex: 1 },
              { ...successPair, setIndex: 1 },
            ],
          },
          {
            value: 7,
            flags: ["target-success", "critical-failure"],
            matchingSets: [failurePair],
          },
          { value: 7, matchingSets: [failurePair] },
          { value: 3 },
          { value: 2 },
        ],
      });

      for (const roll of rolls) {
        const restored = Roll.import(roll.export(format));
        expect(restored.result).toEqual(roll.result);
        expect(restored.toString()).toBe(roll.toString());
      }

      const restored = new Roller();
      restored.import(source.export(format));
      expect(restored.history.rolls.map(({ result }) => result)).toEqual(
        rolls.map(({ result }) => result),
      );
      expect(restored.history.total).toBe(source.history.total);
    },
  );

  test.each(EXPORT_FORMATS)(
    "round-trips variable critical sets alongside a fixed-size target through %s",
    (format) => {
      const source = new Roller();
      const draws = [10, 1, 10, 1, 10, 1];
      jest
        .spyOn(source.generator, "integer")
        .mockImplementation((min) => draws.shift() ?? min);
      const roll = source.roll("6d10>=6=10:2#2cs#cf#sd");
      const restoredRoll = Roll.import(roll.export(format));
      expect(restoredRoll.result).toEqual(roll.result);
      expect(restoredRoll.toString()).toBe(roll.toString());
      expect(restoredRoll.result).toMatchObject({
        node: {
          modifiers: [
            { name: "target", rules: [{ kind: "success" }, { matchSize: 2 }] },
            { name: "critical-success", matchSize: "any" },
            { name: "critical-failure", matchSize: "any" },
            { name: "sort" },
          ],
        },
        rolls: [
          { value: 10, matchingSets: [targetPair, successPair] },
          { value: 10, matchingSets: [targetPair, successPair] },
          { value: 10, matchingSets: [successPair] },
          ...Array.from({ length: 3 }, () => ({
            value: 1,
            matchingSets: [{ ...failurePair, value: 1 }],
          })),
        ],
      });
      const history = new Roller();
      history.import(source.export(format));
      expect(history.history.rolls[0].result).toEqual(restoredRoll.result);
    },
  );

  test("concise inputs retain supplied finished roll order, scores, flags and memberships", () => {
    const data: ConciseRollData = {
      notation: "8d10>=6=10:2#2cs=10#cf<=7#sd",
      rolls: [
        [
          {
            value: 10,
            initialValue: 5,
            calculationValue: -7,
            flags: ["critical-failure"],
            matchingSets: [targetPair, failurePair],
          },
          { value: 10, calculationValue: 2 },
          { value: 10, calculationValue: 11, useInTotal: false },
          10,
          7,
          7,
          3,
          2,
        ],
      ],
    };
    const next = jest.fn(() => {
      throw new Error("Unexpected draw");
    });
    const imported = Roll.import(toBase64(JSON.stringify(data)), {
      engine: { next },
    });
    expect(next).not.toHaveBeenCalled();
    expect(imported.total).toBe(24);
    if (imported.result.type !== "pool") throw new Error("Expected a pool");
    expect(imported.result.node.modifiers.slice(1, 3)).toMatchObject([
      { name: "critical-success", matchSize: "any" },
      { name: "critical-failure", matchSize: "any" },
    ]);
    expect(imported.result.rolls.map(({ value }) => value)).toEqual([
      10, 10, 10, 10, 7, 7, 3, 2,
    ]);
    expect(imported.result.rolls[0]).toMatchObject(data.rolls[0][0] as object);
    expect(imported.result.rolls[1].flags).toEqual([]);
    expect(imported.result.rolls[1]).not.toHaveProperty("matchingSets");
    expect(imported.result.rolls[2].useInTotal).toBe(false);
    expect(Roll.import(imported.export()).result).toEqual(imported.result);
  });

  test.each(["cs", "cf"])(
    "rejects bad sizes and memberships during %s import",
    (modifier) => {
      const matchingNotation = `2d{10}${modifier}#2`;
      for (const matchSize of [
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
      ]) {
        const data = new Roll(matchingNotation).export();
        const node = data.result.node;
        if (node.type !== "pool") throw new Error("Expected a pool");
        Object.assign(node.modifiers[0], { matchSize });
        expect(() => Roll.import(data)).toThrow(ImportError);
        expect(() => Roll.import(data)).toThrow(/\.matchSize/);
      }

      const data = new Roll(matchingNotation).export();
      if (data.result.type !== "pool") throw new Error("Expected a pool");
      const matchingSets = [{ modifierIndex: 0, setIndex: -1, value: 10 }];
      Object.assign(data.result.rolls[0], { matchingSets });
      expect(() => Roll.import(data)).toThrow(/\.matchingSets\[0\]\.setIndex/);
      expect(() =>
        Roll.import({
          notation: matchingNotation,
          rolls: [[{ value: 10, matchingSets }, 10]],
        }),
      ).toThrow(/\.matchingSets\[0\]\.setIndex/);
    },
  );
});
