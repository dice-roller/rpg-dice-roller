import { ImportError } from "../../src/errors/ImportError.js";
import { Roll, Roller } from "../../src/index.js";
import type { ConciseRollData } from "../../src/index.js";
import { toBase64 } from "../../src/serialization/encode.js";
import { EXPORT_FORMATS } from "../../src/serialization/formats.js";

const pair = { modifierIndex: 0, setIndex: 0, ruleIndex: 1, value: 10 };
const other = { modifierIndex: 2, setIndex: 3, value: 8 };

describe("matching target serialization", () => {
  test.each(EXPORT_FORMATS)(
    "round-trips sorted pools, groups and legacy rolls through %s",
    (format) => {
      const source = new Roller();
      jest
        .spyOn(source.generator, "integer")
        .mockReturnValueOnce(10)
        .mockReturnValueOnce(7)
        .mockReturnValue(10);
      const rolls = [
        "4d10>=6=10:2#2sa",
        "{10,7,10,2}>=6=10:2#2sa",
        "{1,2}>=1",
        "{10,7,10,2,10}>=6=10:2#sa",
      ].map((notation) => source.roll(notation));

      for (const roll of rolls) {
        const imported = Roll.import(roll.export(format));

        expect(imported.result).toEqual(roll.result);
        expect(imported.toString()).toBe(roll.toString());
      }

      expect(rolls[0].result).toMatchObject({
        type: "pool",
        rolls: [
          { value: 7, calculationValue: 1 },
          { value: 10, matchingSets: [pair] },
          { value: 10, matchingSets: [pair] },
          { value: 10, calculationValue: 1 },
        ],
      });
      expect(rolls[1].result).toMatchObject({
        type: "group",
        members: [
          { value: 2 },
          { value: 7 },
          { value: 10, matchingSets: [pair] },
          { value: 10, matchingSets: [pair] },
        ],
      });
      expect(rolls[3].result).toMatchObject({
        type: "group",
        node: {
          modifiers: [
            { rules: [{ kind: "success" }, { matchSize: "any" }] },
            { name: "sort" },
          ],
        },
        members: [
          { value: 2 },
          { value: 7 },
          ...Array.from({ length: 3 }, () => ({
            value: 10,
            matchingSets: [pair],
          })),
        ],
      });

      const restored = new Roller();
      restored.import(source.export(format));

      expect(restored.history.rolls.map(({ result }) => result)).toEqual(
        rolls.map(({ result }) => result),
      );
      expect(restored.history.total).toBe(source.history.total);
    },
  );

  test.each(EXPORT_FORMATS)(
    "preserves non-finite historical values through %s",
    (format) => {
      const roll = new Roll("{1/0,1/0,-1/0,-1/0}<>0#2");
      const imported = Roll.import(roll.export(format));

      expect(imported.total).toBe(4);
      expect(imported.result).toEqual(roll.result);
      expect(imported.result).toMatchObject({
        members: [
          { matchingSets: [{ value: Infinity }] },
          { matchingSets: [{ value: Infinity }] },
          { matchingSets: [{ value: -Infinity }] },
          { matchingSets: [{ value: -Infinity }] },
        ],
      });
    },
  );

  test("concise imports preserve supplied scores, member order and multiple memberships", () => {
    const data: ConciseRollData = {
      notation: "{2d10>=6=10:2#,10,10}>=6=10:2#sa",
      rolls: [
        [
          {
            value: 10,
            calculationValue: -3,
            flags: ["target-failure"],
            matchingSets: [pair, other],
          },
          { value: 10, calculationValue: 0, useInTotal: false },
        ],
      ],
      groups: {
        0: {
          order: [2, 0, 1],
          members: {
            1: { calculationValue: 2, matchingSets: [pair] },
            2: { calculationValue: 3, matchingSets: [pair, other] },
          },
        },
      },
    };
    const next = jest.fn(() => {
      throw new Error("Unexpected roll");
    });
    const roll = Roll.import(toBase64(JSON.stringify(data)), {
      engine: { next },
    });

    expect(roll.total).toBe(2);
    expect(roll.result).toMatchObject({
      type: "group",
      members: [
        { value: 10, calculationValue: 3, matchingSets: [pair, other] },
        {
          value: -3,
          result: {
            type: "pool",
            rolls: [
              {
                calculationValue: -3,
                flags: ["target-failure"],
                matchingSets: [pair, other],
              },
              { calculationValue: 0, useInTotal: false },
            ],
          },
        },
        { value: 10, calculationValue: 2, matchingSets: [pair] },
      ],
    });
    expect(next).not.toHaveBeenCalled();
    expect(Roll.import(roll.export()).result).toEqual(roll.result);
  });

  test("concise results without supplied memberships keep their default or supplied scores", () => {
    const roll = Roll.import({
      notation: "2d10>=6=10:2#2",
      rolls: [[10, { value: 10, calculationValue: 1, matchingSets: [] }]],
    });

    expect(roll.total).toBe(11);
    expect(roll.result).toMatchObject({
      rolls: [
        { calculationValue: 10, flags: [] },
        { calculationValue: 1, flags: [] },
      ],
    });
    if (roll.result.type !== "pool") {
      throw new Error("Expected a pool");
    }
    for (const item of roll.result.rolls) {
      expect(item).not.toHaveProperty("matchingSets");
    }
  });

  test("normalizes empty membership arrays in full imports", () => {
    const data = new Roll("d{10}=10#2").export();
    if (data.result.type !== "pool") {
      throw new Error("Expected a pool");
    }
    Object.assign(data.result.rolls[0], { matchingSets: [] });
    const restored = Roll.import(data);

    expect(restored.result).toEqual(new Roll("d{10}=10#2").result);
    expect(data.result.rolls[0].matchingSets).toEqual([]);
  });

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
    null,
    true,
    {},
    [],
  ])("rejects invalid imported AST matchSize %p", (matchSize) => {
    const data = new Roll("2d{10}=10#2").export();
    const node = data.result.node;
    if (node.type !== "pool" || node.modifiers[0].name !== "target") {
      throw new Error("Expected a pool with a target");
    }
    Object.assign(node.modifiers[0].rules[0], { matchSize });

    expect(() => Roll.import(data)).toThrow(/\.matchSize/);
    expect(() => Roll.import(data)).toThrow(ImportError);
  });

  test.each<[string, unknown]>([
    ["", null],
    ["", {}],
    ["[0]", [null]],
    ["[0].modifierIndex", [{ ...pair, modifierIndex: -1 }]],
    ["[0].modifierIndex", [{ ...pair, modifierIndex: undefined }]],
    ["[0].setIndex", [{ ...pair, setIndex: 2.5 }]],
    ["[0].setIndex", [{ ...pair, setIndex: Number.MAX_SAFE_INTEGER + 1 }]],
    ["[0].ruleIndex", [{ ...pair, ruleIndex: "1" }]],
    ["[0].ruleIndex", [{ ...pair, ruleIndex: null }]],
    ["[0].value", [{ ...pair, value: "10" }]],
    ["[0].value", [{ ...pair, value: undefined }]],
  ])(
    "rejects malformed matchingSets%s in full and concise imports",
    (field, matchingSets) => {
      const data = new Roll("2d{10}=10#2").export();
      if (data.result.type !== "pool") {
        throw new Error("Expected a pool");
      }
      Object.assign(data.result.rolls[0], { matchingSets });
      const concise = {
        notation: "2d{10}=10#2",
        rolls: [[{ value: 10, matchingSets }, 10]],
      } as ConciseRollData;

      expect(() => Roll.import(data)).toThrow(
        `data.result.rolls[0].matchingSets${field}`,
      );
      expect(() => Roll.import(concise)).toThrow(
        `data.rolls[0][0].matchingSets${field}`,
      );
    },
  );

  test("rejects malformed group memberships and non-finite concise matching values", () => {
    const data = new Roll("{10,10}=10#2").export();
    if (data.result.type !== "group") {
      throw new Error("Expected a group");
    }
    Object.assign(data.result.members[0], { matchingSets: [null] });

    expect(() => Roll.import(data)).toThrow(
      "data.result.members[0].matchingSets[0]",
    );
    expect(() =>
      Roll.import({
        notation: "{10,10}=10#2",
        rolls: [],
        groups: {
          0: {
            members: { 0: { matchingSets: [{ ...pair, value: Infinity }] } },
          },
        },
      }),
    ).toThrow("data.groups.0.members.0.matchingSets[0].value");
  });
});
