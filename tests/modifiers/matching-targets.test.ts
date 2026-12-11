import { compare, target } from "../../src/ast/builders.js";
import { modifiers, results, Roll, RollSettings } from "../../src/index.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { evaluateGroup, evaluatePool } from "./helpers.js";

const notation = "4d10>=6=10:2#2";
const membership = (
  setIndex: number,
  ruleIndex = 1,
  modifierIndex = 0,
  value = 10,
) => ({
  modifierIndex,
  setIndex,
  ruleIndex,
  value,
});

describe("matching targets", () => {
  test.each<[number[], number, number[], (number | null)[]]>([
    [[2, 3, 7, 10], 2, [0, 0, 1, 1], [null, null, null, null]],
    [[2, 3, 10, 10], 4, [0, 0, 2, 2], [null, null, 0, 0]],
    [[2, 7, 10, 10], 5, [0, 1, 2, 2], [null, null, 0, 0]],
    [[2, 10, 10, 10], 5, [0, 2, 2, 1], [null, 0, 0, null]],
    [[10, 10, 10, 10], 8, [2, 2, 2, 2], [0, 0, 1, 1]],
    [[10, 7, 10, 2], 5, [2, 1, 2, 0], [0, null, 0, null]],
  ])("scores Hunter rolls %j as %i", (rolls, total, scores, sets) => {
    const result = evaluatePool(notation, { rolls });

    expect(result.value).toBe(total);
    expect(
      result.rolls.map(({ calculationValue }) => calculationValue),
    ).toEqual(scores);
    expect(result.rolls.map(({ flags }) => flags)).toEqual(
      scores.map((score) => (score > 0 ? ["target-success"] : [])),
    );
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual(
      sets.map((set) => (set === null ? undefined : [membership(set)])),
    );
  });

  test.each<[string, number, number[], (number | null)[], (number | null)[]]>([
    [
      "5d10>=6=10:2#=10:3#3",
      13,
      [3, 3, 3, 2, 2],
      [0, 0, 0, 1, 1],
      [2, 2, 2, 1, 1],
    ],
    [
      "5d10>=6=10:3#3=10:2#",
      10,
      [2, 2, 2, 2, 2],
      [0, 0, 0, 0, 0],
      [2, 2, 2, 2, 2],
    ],
    [
      "5d10>=6=10:2#2=10:3#3",
      13,
      [3, 3, 3, 2, 2],
      [0, 0, 0, 1, 1],
      [2, 2, 2, 1, 1],
    ],
    [
      "5d10>=6=10:3#3=10:2#2",
      9,
      [2, 2, 2, 2, 1],
      [0, 0, 1, 1, null],
      [2, 2, 2, 2, null],
    ],
    [
      "5d10>=6=10:2#2",
      9,
      [2, 2, 2, 2, 1],
      [0, 0, 1, 1, null],
      [1, 1, 1, 1, null],
    ],
    [
      "5d10=10:2#2>=6",
      5,
      [1, 1, 1, 1, 1],
      [null, null, null, null, null],
      [null, null, null, null, null],
    ],
  ])(
    "%s follows written rule priority",
    (notation, total, scores, sets, rules) => {
      const result = evaluatePool(notation, { rolls: [10, 10, 10, 10, 10] });

      expect(result.value).toBe(total);
      expect(
        result.rolls.map(({ calculationValue }) => calculationValue),
      ).toEqual(scores);
      expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual(
        sets.map((set, index) =>
          set === null
            ? undefined
            : [membership(set, rules[index] ?? undefined)],
        ),
      );
    },
  );

  test.each<[string, number[], number, number[], number[][], number]>([
    ["4d6>=4#", [4, 4, 4, 6], 3, [1, 1, 1, 0], [[0, 1, 2]], 0],
    ["4d6>=4#2", [4, 4, 4, 6], 2, [1, 1, 0, 0], [[0, 1]], 0],
    [
      "6d6>=4#",
      [4, 5, 4, 6, 5, 5],
      5,
      [1, 1, 1, 0, 1, 1],
      [
        [0, 2],
        [1, 4, 5],
      ],
      0,
    ],
    [
      "6d10>=6=10:2#",
      [10, 7, 10, 3, 10, 2],
      7,
      [2, 1, 2, 0, 2, 0],
      [[0, 2, 4]],
      1,
    ],
    [
      "6d10>=6=10:2#2",
      [10, 7, 10, 3, 10, 2],
      6,
      [2, 1, 2, 0, 1, 0],
      [[0, 2]],
      1,
    ],
    ["4d10>=6=10:2#", [10, 7, 3, 2], 2, [1, 1, 0, 0], [], 1],
    ["4d6>=4f=1#", [1, 1, 1, 5], -2, [-1, -1, -1, 1], [[0, 1, 2]], 1],
    ["4d6>=4f=1:2#", [1, 1, 1, 5], -5, [-2, -2, -2, 1], [[0, 1, 2]], 1],
    ["4d6>=4f=1#", [1, 2, 3, 5], 1, [0, 0, 0, 1], [], 1],
    [
      "6d10>=1=10:3#3f=10:2#",
      [10, 1, 10, 1, 10, 7],
      -3,
      [-2, 1, -2, 1, -2, 1],
      [[0, 2, 4]],
      2,
    ],
  ])(
    "%s with %j scores %i",
    (notation, rolls, total, scores, sets, ruleIndex) => {
      const result = evaluatePool(notation, { rolls });
      expect(result.value).toBe(total);
      expect(
        result.rolls.map(({ calculationValue }) => calculationValue),
      ).toEqual(scores);
      expect(result.rolls.map(({ flags }) => flags)).toEqual(
        scores.map((score) =>
          score === 0 ? [] : [score > 0 ? "target-success" : "target-failure"],
        ),
      );
      const expectedMemberships = rolls.map((value, index) => {
        const setIndex = sets.findIndex((set) => set.includes(index));
        return setIndex < 0
          ? undefined
          : [membership(setIndex, ruleIndex, 0, value)];
      });
      expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual(
        expectedMemberships,
      );
    },
  );

  test("scores complete sets of different qualifying values at the default weight", () => {
    const result = evaluatePool("6d10>=6#2", { rolls: [10, 6, 7, 6, 10, 5] });

    expect(result.value).toBe(4);
    expect(
      result.rolls.map(({ calculationValue }) => calculationValue),
    ).toEqual([1, 1, 0, 1, 1, 0]);
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      [membership(0, 0)],
      [membership(1, 0, 0, 6)],
      undefined,
      [membership(1, 0, 0, 6)],
      [membership(0, 0)],
      undefined,
    ]);
  });

  test("matches larger sets and leaves incomplete sets unscored without a fallback", () => {
    const result = evaluatePool("6d10=10:2#4", {
      rolls: [10, 7, 10, 10, 10, 10],
    });

    expect(result.value).toBe(8);
    expect(
      result.rolls.map(({ calculationValue }) => calculationValue),
    ).toEqual([2, 0, 2, 2, 2, 0]);
  });

  test("applies exclusivity across success and failure rules with signed per-item weights", () => {
    const result = evaluatePool("6d10>=1=10:3#3f=10:2#2f=1#2", {
      rolls: [10, 1, 10, 1, 10, 7],
    });

    expect(result.value).toBe(-4);
    expect(
      result.rolls.map(({ calculationValue }) => calculationValue),
    ).toEqual([-2, -1, -2, -1, 1, 1]);
    expect(result.rolls.map(({ flags }) => flags)).toEqual([
      ["target-failure"],
      ["target-failure"],
      ["target-failure"],
      ["target-failure"],
      ["target-success"],
      ["target-success"],
    ]);
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      [membership(1, 2)],
      [membership(0, 3, 0, 1)],
      [membership(1, 2)],
      [membership(0, 3, 0, 1)],
      undefined,
      undefined,
    ]);
  });

  test("supports negative and fractional values with distinct sets", () => {
    const result = evaluateGroup("{-2.5,2.5,-2.5,2.5}>=-2.5:2#2");

    expect(result.value).toBe(8);
    expect(result.members.map(({ matchingSets }) => matchingSets)).toEqual([
      [membership(0, 0, 0, -2.5)],
      [membership(1, 0, 0, 2.5)],
      [membership(0, 0, 0, -2.5)],
      [membership(1, 0, 0, 2.5)],
    ]);
  });

  test.each(["(0)d10>=6=10:2#2", "2d10=10#9007199254740991"])(
    "forms no sets when too few items are available for %s",
    (notation) => {
      const result = evaluatePool(notation, { rolls: [10, 10] });

      expect(result.value).toBe(0);
      expect(
        result.rolls.every((item) => !Object.hasOwn(item, "matchingSets")),
      ).toBe(true);
    },
  );

  test("uses current values and source indexes after deduplication and execution reordering", () => {
    const result = evaluatePool("3d10>=6=10:2#2min8min10", {
      rolls: [2, 4, 5],
    });

    expect(result.node.modifiers.map(({ name }) => name)).toEqual([
      "target",
      "min",
    ]);
    expect(result.value).toBe(5);
    expect(result.rolls.map(({ initialValue }) => initialValue)).toEqual([
      2, 4, 5,
    ]);
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      [membership(0)],
      [membership(0)],
      undefined,
    ]);
  });

  test.each<[string, number[], number, number[], number[]]>([
    ["3d10kh1", [10, 10, 7], 1, [1], []],
    ["3d10kh2", [10, 10, 7], 4, [0, 1], [0, 1]],
    ["4d10kh2", [10, 10, 10, 7], 4, [1, 2], [1, 2]],
    ["5d10kh3", [10, 10, 10, 10, 7], 5, [1, 2, 3], [1, 2]],
  ])(
    "%s claims sets only among kept items",
    (prefix, rolls, total, included, matched) => {
      const result = evaluatePool(`${prefix}>=6=10:2#2`, { rolls });

      expect(result.value).toBe(total);
      expect(
        result.rolls.map((item) => ({
          useInTotal: item.useInTotal,
          calculationValue: item.calculationValue,
          flags: item.flags,
          matchingSets: item.matchingSets,
        })),
      ).toEqual(
        rolls.map((_, index) => ({
          useInTotal: included.includes(index),
          calculationValue: matched.includes(index) ? 2 : 1,
          flags: included.includes(index)
            ? ["target-success"]
            : ["drop", "target-success"],
          matchingSets: matched.includes(index)
            ? [membership(0, 1, 1)]
            : undefined,
        })),
      );
    },
  );

  test("keeps the same allocation when target precedes Keep in notation", () => {
    const result = evaluatePool("4d10>=6=10:2#2kh2", {
      rolls: [10, 10, 10, 7],
    });

    expect(result.value).toBe(4);
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      undefined,
      [membership(0)],
      [membership(0)],
      undefined,
    ]);
  });

  test("scores excluded items ordinarily even when the whole pool is excluded", () => {
    const result = evaluatePool("3d10dh3>=6=10:2#2", { rolls: [10, 10, 7] });

    expect(result.value).toBe(0);
    for (const item of result.rolls) {
      expect(item).toMatchObject({
        useInTotal: false,
        calculationValue: 1,
        flags: ["drop", "target-success"],
      });
      expect(item).not.toHaveProperty("matchingSets");
    }
  });

  test("keeps metadata with sorted group members and leaves underlying dice alone", () => {
    const result = evaluateGroup("{d10,d10,d10,d10,d10}>=6=10:3#3=10:2#2sa", {
      rolls: [10, 7, 10, 2, 10],
    });

    expect(result.value).toBe(6);
    expect(result.members.map(({ value }) => value)).toEqual([
      2, 7, 10, 10, 10,
    ]);
    expect(result.members.map(({ matchingSets }) => matchingSets)).toEqual([
      undefined,
      undefined,
      [membership(0, 2)],
      [membership(0, 2)],
      undefined,
    ]);
    for (const { result: child } of result.members) {
      if (child.type !== "pool") {
        throw new Error("Expected a pool inside the group");
      }
      expect(child.rolls[0]).not.toHaveProperty("matchingSets");
    }
  });

  test("group exclusions affect only matching targets", () => {
    const result = evaluateGroup("{10,10,7}kh1>=6=10:2#2");

    expect(result.value).toBe(1);
    expect(
      result.members.map(
        ({ value, calculationValue, useInTotal, matchingSets }) => ({
          value,
          calculationValue,
          useInTotal,
          matchingSets,
        }),
      ),
    ).toEqual([
      {
        value: 10,
        calculationValue: 1,
        useInTotal: false,
        matchingSets: undefined,
      },
      {
        value: 10,
        calculationValue: 1,
        useInTotal: true,
        matchingSets: undefined,
      },
      {
        value: 7,
        calculationValue: 1,
        useInTotal: false,
        matchingSets: undefined,
      },
    ]);
  });

  test("groups transformed values after dropping a die and scores only eligible repeats", () => {
    const pool = evaluatePool("5d10min4dl1>=4:2#", { rolls: [4, 1, 3, 4, 7] });
    expect(pool.value).toBe(6);
    expect(
      pool.rolls.map(
        ({
          initialValue,
          value,
          calculationValue,
          useInTotal,
          matchingSets,
        }) => [initialValue, value, calculationValue, useInTotal, matchingSets],
      ),
    ).toEqual([
      [4, 4, 0, false, undefined],
      [1, 4, 2, true, [membership(0, 0, 2, 4)]],
      [3, 4, 2, true, [membership(0, 0, 2, 4)]],
      [4, 4, 2, true, [membership(0, 0, 2, 4)]],
      [7, 7, 0, true, undefined],
    ]);

    const group = evaluateGroup("{10,7,10,2,10,10}kh4>=6=10:2#");
    expect(group.value).toBe(8);
    expect(
      group.members.map(({ calculationValue, useInTotal, matchingSets }) => [
        calculationValue,
        useInTotal,
        matchingSets,
      ]),
    ).toEqual([
      [2, true, [membership(0, 1, 1)]],
      [1, false, undefined],
      [2, true, [membership(0, 1, 1)]],
      [0, false, undefined],
      [2, true, [membership(0, 1, 1)]],
      [2, true, [membership(0, 1, 1)]],
    ]);
  });

  test("a single group member is not flattened into its matching dice", () => {
    const result = evaluateGroup("{2d10}>=6=10:2#2", { rolls: [5, 5] });

    expect(result.value).toBe(1);
    expect(result.members[0]).not.toHaveProperty("matchingSets");
  });

  test("rescoring removes only its own memberships and respects exclusions without a flag", () => {
    const modifier = target([
      { kind: "success", comparePoint: compare("=", 10) },
      {
        kind: "success",
        comparePoint: compare("=", 10),
        matchSize: 2,
        amount: 2,
      },
    ]);
    const stale = membership(8);
    const unrelated = membership(0, 0, 1, 8);
    const die = results.createDieResult(10);
    const items = Object.freeze([
      Object.freeze(
        results.withMatchingSet(results.excludeFromTotal(die), stale),
      ),
      Object.freeze(
        results.withMatchingSet(results.withMatchingSet(die, stale), unrelated),
      ),
      Object.freeze(
        results.withFlags(die, "critical-success", "target-failure"),
      ),
    ]);

    const output = modifiers.targetHandler.apply(items, {
      modifier,
      modifierIndex: 0,
      ctx: createRollContext(),
    });

    expect(output).toEqual([
      {
        ...results.excludeFromTotal(die),
        calculationValue: 1,
        flags: ["target-success"],
      },
      {
        ...die,
        calculationValue: 2,
        flags: ["target-success"],
        matchingSets: [unrelated, membership(0)],
      },
      {
        ...die,
        calculationValue: 2,
        flags: ["critical-success", "target-success"],
        matchingSets: [membership(0)],
      },
    ]);
    expect(items[0].matchingSets).toEqual([stale]);
    expect(items[1].matchingSets).toEqual([stale, unrelated]);
  });

  test("a direct call without a source index scores matches and preserves supplied memberships", () => {
    const modifier = target([
      {
        kind: "success",
        comparePoint: compare("=", 10),
        matchSize: 2,
        amount: 2,
      },
    ]);
    const die = results.createDieResult(10);
    const unrelated = membership(0, 0, 3);
    const output = modifiers.targetHandler.apply(
      [results.withMatchingSet(die, unrelated), die],
      { modifier, ctx: createRollContext() },
    );

    expect(output).toEqual([
      {
        ...die,
        calculationValue: 2,
        flags: ["target-success"],
        matchingSets: [unrelated],
      },
      { ...die, calculationValue: 2, flags: ["target-success"] },
    ]);
  });

  test("presents weighted successes with existing symbols and leaves theoretical totals unavailable", () => {
    const settings = new RollSettings();
    jest
      .spyOn(settings.generator, "integer")
      .mockReturnValueOnce(2)
      .mockReturnValueOnce(7)
      .mockReturnValue(10);
    const roll = new Roll(notation, settings);

    expect(roll.toString()).toBe("4d10>=6=10:2#2: [2, 7*, 10**, 10**] = 5");
    expect([roll.minTotal, roll.maxTotal, roll.averageTotal]).toEqual([
      null,
      null,
      null,
    ]);
  });
});
