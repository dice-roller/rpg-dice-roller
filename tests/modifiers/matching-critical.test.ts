import { createRollContext } from "../../src/evaluator/RollContext.js";
import { ast, modifiers, results, Roller } from "../../src/index.js";
import { evaluatePool } from "./helpers.js";

function memberships(pool: results.PoolResult) {
  return pool.rolls.map(({ matchingSets }) => matchingSets);
}

type MatchingExample = [notation: string, rolls: number[], sets: number[][]];

describe("matching critical flags", () => {
  test.each<MatchingExample>([
    ["4d10cs#", [10, 10, 10, 7], [[0, 1, 2]]],
    ["4d10cs#2", [10, 10, 10, 7], [[0, 1]]],
    ["4d10cs#", [10, 7, 7, 1], []],
    ["4d10cf#", [1, 1, 1, 7], [[0, 1, 2]]],
    ["4d10cf#", [1, 7, 7, 10], []],
    [
      "6d6cs>=4#",
      [4, 5, 4, 6, 5, 5],
      [
        [0, 2],
        [1, 4, 5],
      ],
    ],
    [
      "6d6cf<=3#",
      [1, 2, 1, 3, 2, 2],
      [
        [0, 2],
        [1, 4, 5],
      ],
    ],
    ["(0)d6cf#", [], []],
    ["4d10cs=10#2", [10, 3, 10, 7], [[0, 2]]],
    ["4d10cs=10#2", [10, 3, 6, 7], []],
    ["4d10cs=10#2", [10, 10, 10, 7], [[0, 1]]],
    [
      "4d10cs=10#2",
      [10, 10, 10, 10],
      [
        [0, 1],
        [2, 3],
      ],
    ],
    ["4d10cf=1#2", [1, 3, 1, 7], [[0, 2]]],
    ["4d10cf=1#2", [1, 3, 6, 7], []],
    [
      "6d6cs>=4#2",
      [4, 5, 4, 6, 5, 3],
      [
        [0, 2],
        [1, 4],
      ],
    ],
    ["6d6cs>=4#3", [4, 5, 4, 6, 4, 5], [[0, 2, 4]]],
    ["4d6cf<=3#2", [1, 2, 1, 3], [[0, 2]]],
    ["4d6cs>=1#5", [6, 6, 6, 6], []],
    ["3d6cs>=4#2", [4, 5, 6], []],
    ["(0)d6cf#2", [], []],
    ["2d6cs#9007199254740991", [6, 6], []],
    ["6d10cs#2", [10, 10, 7, 7, 1, 1], [[0, 1]]],
    ["6d10cf#2", [10, 10, 7, 7, 1, 1], [[4, 5]]],
    [
      "6d10cs>=1#2",
      [10, 10, 7, 7, 1, 1],
      [
        [0, 1],
        [2, 3],
        [4, 5],
      ],
    ],
    [
      "6d10cf>=1#2",
      [10, 10, 7, 7, 1, 1],
      [
        [0, 1],
        [2, 3],
        [4, 5],
      ],
    ],
    ["4d10cs#2", [7, 7, 1, 1], []],
    ["4d10cf#2", [7, 7, 10, 10], []],
  ])("%s with %j forms %j", (notation, rolls, sets) => {
    const result = evaluatePool(notation, { rolls });
    const flag = notation.includes("cs")
      ? "critical-success"
      : "critical-failure";
    const expected = rolls.map((value, index) => {
      const setIndex = sets.findIndex((set) => set.includes(index));
      const die = results.createDieResult(value);
      return setIndex < 0
        ? die
        : {
            ...die,
            flags: [flag],
            matchingSets: [{ modifierIndex: 0, setIndex, value }],
          };
    });

    expect(result.rolls).toEqual(expected);
    expect(result.value).toBe(rolls.reduce((sum, value) => sum + value, 0));
  });

  test.each<[ast.CompareOperator, number, number[]]>([
    ["=", 0, [0]],
    ["!=", 0, [-2.5, 2.5]],
    ["<>", 0, [-2.5, 2.5]],
    ["<", 0, [-2.5]],
    ["<=", 0, [-2.5, 0]],
    [">", 0, [2.5]],
    [">=", -2.5, [-2.5, 0, 2.5]],
    ["=", 2.5, [2.5]],
  ])("compares custom faces with %s%s", (operator, point, values) => {
    const result = evaluatePool(
      `6d{-2.5,0,2.5}cs${operator}${point}#2cf${operator}${point}#2`,
      {
        rolls: [0, 1, 2, 0, 1, 2],
      },
    );

    expect(
      result.rolls
        .filter(({ flags }) => flags.includes("critical-success"))
        .map(({ value }) => value),
    ).toEqual([...values, ...values]);
    expect(
      result.rolls
        .filter(({ flags }) => flags.includes("critical-failure"))
        .map(({ value }) => value),
    ).toEqual([...values, ...values]);
    expect(result.value).toBe(0);
  });

  test.each(["#2", "#"])(
    "resolves default compare points alongside %s",
    (suffix) => {
      const notation = `6d{-4,2,12}cs${suffix}cf${suffix}`;
      const all = evaluatePool(notation, { rolls: [0, 1, 2, 0, 1, 2] });
      expect(all.rolls.map(({ flags }) => flags)).toEqual([
        ["critical-failure"],
        [],
        ["critical-success"],
        ["critical-failure"],
        [],
        ["critical-success"],
      ]);

      const interior = evaluatePool(notation, { rolls: [1, 1, 1, 1, 1, 1] });
      expect(
        interior.rolls.every(
          ({ flags, matchingSets }) =>
            flags.length === 0 && matchingSets === undefined,
        ),
      ).toBe(true);
    },
  );

  test.each<
    [prefix: string, suffix: string, draws: number[], currentValue: number]
  >([
    ["2d6min4>=1", "cs=4#2", [1, 3], 4],
    ["2d6max3>=1", "cf=3#2", [5, 6], 3],
    ["2d6map(2.5)>=1", "cs=2.5#2", [2, 3], 2.5],
    ["2d6!!=6>=1", "cs=8#2", [6, 6, 2, 2], 8],
    ["2d6ro<=2>=1", "cf=5#2", [1, 2, 5, 5], 5],
    ["3d6min4>=1", "cs=4#", [1, 3, 2], 4],
    ["3d6max3>=1", "cf=3#", [5, 6, 4], 3],
  ])(
    "uses current values after earlier modifiers in %s%s",
    (prefix, suffix, rolls, value) => {
      const plain = evaluatePool(prefix, { rolls });
      const result = evaluatePool(prefix + suffix, { rolls });
      const membership = { modifierIndex: 2, setIndex: 0, value };
      const flag = suffix.startsWith("cs")
        ? "critical-success"
        : "critical-failure";

      expect(plain.rolls.map(({ initialValue }) => initialValue)).not.toContain(
        value,
      );
      expect(
        plain.rolls.map(({ calculationValue }) => calculationValue),
      ).toEqual(plain.rolls.map(() => 1));
      expect(result.rolls).toEqual(
        plain.rolls.map((item) => ({
          ...item,
          flags: [...item.flags, flag],
          matchingSets: [membership],
        })),
      );
      expect(result.value).toBe(plain.value);
    },
  );

  test.each<MatchingExample>([
    ["3d10kh1cs#2", [10, 10, 7], []],
    ["3d10kh2cs#2", [10, 10, 7], [[0, 1]]],
    ["4d10kh2cs#2", [10, 10, 10, 7], [[1, 2]]],
    ["3d10kl1cf#2", [1, 1, 7], []],
    ["3d10kl2cf#2", [1, 1, 7], [[0, 1]]],
    ["4d10cs#2dl1", [10, 10, 10, 10], [[1, 2]]],
    ["3d10cs#2kh1dh1", [10, 10, 7], []],
    ["4d10kh1cs#", [10, 10, 10, 7], []],
    ["4d10cs#dl1", [10, 10, 10, 10], [[1, 2, 3]]],
    ["4d10kl2cf#", [1, 1, 1, 7], [[0, 1]]],
  ])("uses final eligibility for %s", (notation, rolls, sets) => {
    const critical = notation.includes("cs") ? "cs" : "cf";
    const plain = evaluatePool(notation.replace(/c[fs]#2?/, ""), {
      rolls,
    });
    const result = evaluatePool(notation, { rolls });
    const ordinary = evaluatePool(notation.replace(/#2?/, ""), { rolls });
    const flag = critical === "cs" ? "critical-success" : "critical-failure";
    const modifierIndex = result.node.modifiers.findIndex(
      ({ name }) => name === flag,
    );

    expect(result.rolls).toEqual(
      plain.rolls.map((item, index) =>
        sets.flat().includes(index)
          ? {
              ...item,
              flags: [...item.flags, flag],
              matchingSets: [{ modifierIndex, setIndex: 0, value: item.value }],
            }
          : item,
      ),
    );
    expect(result.value).toBe(plain.value);
    expect(
      ordinary.rolls.filter(({ flags }) => flags.includes(flag)),
    ).toHaveLength(
      rolls.filter((value) => value === (critical === "cs" ? 10 : 1)).length,
    );
  });

  test("adds critical memberships alongside weighted target memberships", () => {
    const roller = new Roller();
    const draws = [10, 7, 10, 3, 10, 2];
    jest
      .spyOn(roller.generator, "integer")
      .mockImplementation((min) => draws.shift() ?? min);
    const roll = roller.roll("6d10>=6=10:2#2cs=10#2");

    expect(roll.toString()).toBe(
      "6d10>=6=10:2#2cs=10#2: [10**cs, 7*, 10**cs, 3, 10*, 2] = 6",
    );
    if (roll.result.type !== "pool") throw new Error("Expected a pool");
    const pair = [
      { modifierIndex: 0, ruleIndex: 1, setIndex: 0, value: 10 },
      { modifierIndex: 1, setIndex: 0, value: 10 },
    ];
    expect(memberships(roll.result)).toEqual([
      pair,
      undefined,
      pair,
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("keeps independent memberships in execution order after sorting", () => {
    const result = evaluatePool("6d10cf>=1#2cs>=1#2sd", {
      rolls: [1, 10, 5, 1, 10, 5],
    });
    expect(result.rolls.map(({ value }) => value)).toEqual([
      10, 10, 5, 5, 1, 1,
    ]);
    expect(memberships(result)).toEqual(
      [1, 1, 2, 2, 0, 0].map((setIndex) =>
        [1, 0].map((modifierIndex) => ({
          modifierIndex,
          setIndex,
          value: [1, 10, 5][setIndex],
        })),
      ),
    );
    expect(
      result.rolls.every(
        ({ flags }) => flags.join(",") === "critical-success,critical-failure",
      ),
    ).toBe(true);
  });

  test("keeps independent fixed and variable memberships alongside target scores after sorting", () => {
    const result = evaluatePool("6d10>=1:2#cf>=1#2cs>=1#sd", {
      rolls: [1, 10, 1, 10, 1, 5],
    });
    const target = (setIndex: number, value: number) => ({
      modifierIndex: 0,
      setIndex,
      ruleIndex: 0,
      value,
    });
    const critical = (
      modifierIndex: number,
      setIndex: number,
      value: number,
    ) => ({ modifierIndex, setIndex, value });
    expect(result.value).toBe(10);
    expect(result.rolls.map(({ value }) => value)).toEqual([
      10, 10, 5, 1, 1, 1,
    ]);
    expect(
      result.rolls.map(({ calculationValue }) => calculationValue),
    ).toEqual([2, 2, 0, 2, 2, 2]);
    const tens = [target(1, 10), critical(2, 1, 10), critical(1, 1, 10)];
    const ones = [target(0, 1), critical(2, 0, 1)];
    expect(memberships(result)).toEqual([
      tens,
      tens,
      undefined,
      [...ones, critical(1, 0, 1)],
      [...ones, critical(1, 0, 1)],
      ones,
    ]);
  });

  test.each([
    [modifiers.criticalSuccessHandler, ast.criticalSuccess, 2],
    [modifiers.criticalFailureHandler, ast.criticalFailure, 2],
    [modifiers.criticalSuccessHandler, ast.criticalSuccess, "any"],
    [modifiers.criticalFailureHandler, ast.criticalFailure, "any"],
  ] as const)(
    "only clears memberships from its own indexed matching application",
    (handler, build, size) => {
      const modifier: ast.CriticalSuccessNode | ast.CriticalFailureNode = build(
        ast.compare("=", 4),
        size,
      );
      const direct: modifiers.ModifierHandler<typeof modifier> = handler;
      const stale = { modifierIndex: 1, setIndex: 0, value: 7 };
      const unrelated = {
        modifierIndex: 2,
        setIndex: 3,
        ruleIndex: 0,
        value: 3,
      };
      const fresh = { modifierIndex: 1, setIndex: 0, value: 4 };
      const die = results.withCalculationValue(
        results.withValue(results.createDieResult(2), 4),
        9,
      );
      const items = Object.freeze([
        Object.freeze({
          ...results.excludeFromTotal(die),
          matchingSets: Object.freeze([stale]),
        }),
        Object.freeze({
          ...results.withFlags(die, "drop"),
          matchingSets: Object.freeze([stale, unrelated]),
        }),
        Object.freeze(die),
        Object.freeze(results.withFlags(die, handler.name)),
        Object.freeze(results.createDieResult(6)),
      ]);
      const input = { modifier, ctx: createRollContext() };
      const indexed = direct.apply(items, { ...input, modifierIndex: 1 });
      const unindexed = direct.apply(items, input);

      expect(indexed).toEqual([
        results.excludeFromTotal(die),
        {
          ...items[1],
          flags: ["drop", handler.name],
          matchingSets: [unrelated, fresh],
        },
        { ...die, flags: [handler.name], matchingSets: [fresh] },
        size === "any" ? { ...items[3], matchingSets: [fresh] } : items[3],
        items[4],
      ]);
      expect(unindexed).toEqual([
        items[0],
        { ...items[1], flags: ["drop", handler.name] },
        { ...die, flags: [handler.name] },
        items[3],
        items[4],
      ]);
      expect(direct.apply(items.map(results.excludeFromTotal), input)).toEqual(
        items.map(results.excludeFromTotal),
      );
      expect(items[1].matchingSets).toEqual([stale, unrelated]);
    },
  );
});
