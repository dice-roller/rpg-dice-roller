import { ast, Roll, Roller } from "../../src/index.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { explodeHandler } from "../../src/modifiers/handlers/explode.js";
import type { ModifierInput } from "../../src/modifiers/types.js";
import { createDieResult } from "../../src/results/die-result.js";
import { evaluatePool, rollsOf } from "./helpers.js";

function membership(setIndex: number, value = 6, modifierIndex = 0) {
  return { modifierIndex, setIndex, value };
}

function run(
  notation: string,
  faces: readonly number[],
  maxGeneratedRolls?: number,
  maxIterations?: number,
) {
  let index = 0;
  const callback = jest.fn(() => {
    if (index >= faces.length) throw new Error("Unexpected extra draw");
    return faces[index++];
  });
  const result = evaluatePool(notation, {
    drawDie: { drawMode: "sync", callback },
    limits: {
      ...(maxGeneratedRolls !== undefined && { maxGeneratedRolls }),
      ...(maxIterations !== undefined && { maxIterations }),
    },
  });
  expect(callback).toHaveBeenCalledTimes(faces.length);
  return result;
}

const crossSetFaces = [6, 4, 6, 3, 4, 2, 5, 1, 3, 5, 2, 4];
const crossSetOrder = [6, 5, 2, 4, 3, 6, 1, 3, 4, 5, 4, 2];

describe("matching-set explosions", () => {
  test.each([
    ["4d6!#2", [6, 3, 6, 2, 4, 5], 26],
    ["4d6!#2", [6, 3, 5, 2], 16],
    ["4d6!#2", [6, 6, 6, 2, 3, 4], 27],
    ["4d6!#3", [6, 6, 6, 2, 3, 4, 5], 32],
    ["4d6!#", [6, 6, 6, 2, 3, 4, 5], 32],
    ["4d6!#", [4, 4, 5, 5], 18],
    ["4d6!>=1#", [4, 4, 5, 5, 1, 2, 3, 6], 30],
    ["6d6!>=4#", crossSetFaces, 45],
    ["6d6!>=4#>=4", crossSetFaces, 7],
    ["6d6!>=4#>=4:2", crossSetFaces, 14],
    ["2d6!#9007199254740991", [6, 6], 12],
    ["4d6!1#", [6, 6, 6, 6, 4, 4, 5, 5], 42],
    ["(0)d6!#2", [], 0],
    ["(0)d1!#2", [], 0],
    ["2d6min6!1#", [1, 2, 3, 4], 19],
    ["2d6max4!#", [6, 6], 8],
    ["2d{-2.5,0,4.5}!<=-2.5#2", [-2.5, -2.5, 0, 4.5], -0.5],
    ["2d{-2.5,0,4.5}!#", [0, 0], 0],
  ] as const)(
    "%s spends exactly the supplied draws",
    (notation, faces, total) => {
      expect(run(notation, faces).value).toBe(total);
    },
  );

  test.each([">", ">=", "<", "<=", "=", "<>", "!="])(
    "filters included matching sets with %s",
    (operator) => {
      const compareValue = {
        ">": 4,
        ">=": 5,
        "<": 6,
        "<=": 5,
        "=": 5,
        "<>": 6,
        "!=": 6,
      }[operator];
      const result = run(`2d6!1${operator}${compareValue}#`, [5, 5, 1, 2]);
      expect(rollsOf(result)).toEqual(["5!", "1", "5!", "2"]);
    },
  );

  test("draws by set and generation, then displays by tree in input root order", () => {
    const result = run("6d6!>=4#", crossSetFaces);
    expect(result.rolls.map(({ value }) => value)).toEqual(crossSetOrder);
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      [membership(0)],
      [membership(2, 5)],
      undefined,
      [membership(1, 4)],
      undefined,
      [membership(0)],
      undefined,
      undefined,
      [membership(1, 4)],
      [membership(2, 5)],
      undefined,
      undefined,
    ]);
    expect(
      run("6d6!>=4#sa", crossSetFaces).rolls.map(({ value }) => value),
    ).toEqual([...crossSetOrder].sort((a, b) => a - b));
  });

  test("never carries an unmatched die into the next generation", () => {
    const result = run("3d6!>=4#", [6, 5, 6, 5, 3]);
    expect(rollsOf(result)).toEqual(["6!", "5", "5", "6!", "3"]);
  });

  test.each(["#2", "#"])(
    "rolls enough children for each member of %s and matches siblings",
    (suffix) => {
      const result = run(`2d6!2:2${suffix}`, [6, 6, 6, 6, 2, 3, 1, 2, 3, 4]);
      expect(rollsOf(result)).toEqual([
        "6!",
        "6!",
        "1",
        "2",
        "6!",
        "3",
        "4",
        "6!",
        "2",
        "3",
      ]);
      expect(result.rolls[1].matchingSets).toEqual([membership(1)]);
      expect(result.rolls[4].matchingSets).toEqual([membership(1)]);
      const compound = run(`2d6!!2:2${suffix}`, [6, 6, 6, 6, 2, 3, 1, 2, 3, 4]);
      expect(rollsOf(compound)).toEqual(["28!!", "11!!"]);
      expect(compound.rolls[0].matchingSets).toEqual([
        membership(0),
        membership(1),
      ]);
    },
  );

  test("uses the actual variable set size and can grow and shrink between generations", () => {
    const result = run(
      "2d6!3:2#",
      [6, 6, 6, 6, 2, 6, 6, 1, 6, 4, 5, 2, 3, 4, 5, 2],
    );
    expect(result.rolls).toHaveLength(16);
    expect(
      result.rolls.filter(({ flags }) => flags.includes("explode")),
    ).toHaveLength(7);
  });

  test.each([
    ["!1#2", 10, 1],
    ["!2#2", 10, 2],
    ["!2#2", 1, 1],
    ["!#", 2, 2],
  ] as const)(
    "%s limits generations to the smaller of notation and context",
    (suffix, cap, generations) => {
      const faces = [6, 3, 6, 2, ...Array<number>(generations * 2).fill(6)];
      const result = run(`4d6${suffix}`, faces, undefined, cap);
      expect(result.value).toBe(17 + 12 * generations);
      expect(
        result.rolls.filter(({ matchingSets }) => matchingSets),
      ).toHaveLength(2 * generations);
      expect(result.rolls[generations]).not.toHaveProperty("matchingSets");
      expect(result.rolls[generations].flags).toEqual([]);
    },
  );

  test.each([
    [1, 0],
    [2, 2],
    [3, 2],
    [4, 4],
  ])(
    "admits whole pairs only with a generated-roll budget of %i",
    (budget, children) => {
      const result = run(
        "4d6!1:1#2",
        [6, 6, 6, 6, ...Array<number>(children).fill(1)],
        budget,
      );
      expect(
        result.rolls.filter(({ matchingSets }) => matchingSets),
      ).toHaveLength(children);
      expect(result.rolls.filter(({ flags }) => flags.length > 0)).toHaveLength(
        children,
      );
      expect(result.value).toBe(24 + children);
    },
  );

  test("skips larger unaffordable sets and keeps consecutive successful indexes", () => {
    const result = run("5d6!>=4#", [6, 6, 6, 5, 5, 2, 3], 2);
    expect(rollsOf(result)).toEqual(["6", "6", "6", "5!", "2", "5!", "3"]);
    expect(
      result.rolls
        .filter(({ matchingSets }) => matchingSets)
        .map(({ matchingSets }) => matchingSets),
    ).toEqual([[membership(0, 5)], [membership(0, 5)]]);
  });

  test("skips an unaffordable set and spends the remaining budget on a smaller later set", () => {
    const result = run(
      "9d6!>=4#",
      [6, 6, 6, 5, 5, 5, 5, 4, 4, 1, 2, 3, 1, 2],
      5,
    );
    expect(rollsOf(result)).toEqual([
      "6!",
      "1",
      "6!",
      "2",
      "6!",
      "3",
      "5",
      "5",
      "5",
      "5",
      "4!",
      "1",
      "4!",
      "2",
    ]);
    expect(result.rolls[10].matchingSets).toEqual([membership(1, 4)]);
  });

  test("skips a later unaffordable set, then spends its remaining budget on eligible children", () => {
    const result = run("7d6!>=4#", [6, 6, 5, 5, 5, 5, 5, 4, 4, 1, 2], 6);
    expect(rollsOf(result)).toEqual([
      "6!",
      "4!",
      "1",
      "6!",
      "4!",
      "2",
      "5",
      "5",
      "5",
      "5",
      "5",
    ]);
    expect(result.rolls[1].matchingSets).toEqual([membership(1, 4)]);
    expect(result.rolls[4].matchingSets).toEqual([membership(1, 4)]);
  });

  test("shares generated rolls with matching-batch and later re-rolls", () => {
    const result = run("2d6!#2!m1r=1", [6, 6, 6, 6, 1, 2, 3], 5);
    expect(rollsOf(result)).toEqual(["6!m!", "3r", "6!m!", "2", "6", "6"]);
    expect(result.rolls[0].matchingSets).toEqual([membership(0)]);
    expect(result.rolls[4]).not.toHaveProperty("matchingSets");
    const exhausted = run("2d6!m1!#", [6, 6, 1, 2], 2);
    expect(rollsOf(exhausted)).toEqual(["6!m", "6!m", "1", "2"]);
    expect(
      exhausted.rolls.every(({ matchingSets }) => matchingSets === undefined),
    ).toBe(true);
    const partial = run("2d6!2:2", [6, 1, 6], 1);
    expect(rollsOf(partial)).toEqual(["6!", "6", "1"]);
  });

  test.each(["#2", "#"])(
    "penetrates raw faces and compounds only per root with %s",
    (suffix) => {
      const faces = [6, 6, 6, 6, 4, 2];
      const result = run(`2d6!p${suffix}`, faces);
      expect(rollsOf(result)).toEqual(["6!p", "5!p", "3", "6!p", "5!p", "1"]);
      expect(result.value).toBe(26);
      expect(result.rolls.map(({ initialValue }) => initialValue)).toEqual([
        6, 6, 4, 6, 6, 2,
      ]);
      expect(result.rolls[1].matchingSets).toEqual([membership(1)]);
      expect(result.rolls[2]).not.toHaveProperty("matchingSets");

      const compound = run(`2d6!!p${suffix}`, faces);
      expect(compound.value).toBe(26);
      expect(compound.rolls).toMatchObject([
        {
          initialValue: 6,
          value: 14,
          flags: ["explode", "compound", "penetrate"],
          matchingSets: [membership(0), membership(1)],
        },
        {
          initialValue: 6,
          value: 12,
          flags: ["explode", "compound", "penetrate"],
          matchingSets: [membership(0), membership(1)],
        },
      ]);

      const ordinaryCompound = run(`3d6!!${suffix}`, [6, 1, 6, 6, 6, 3, 4]);
      expect(rollsOf(ordinaryCompound)).toEqual(["15!!", "1", "16!!"]);
      expect(ordinaryCompound.rolls[1]).toEqual(createDieResult(1));
    },
  );

  test("keeps independent matching metadata after dropping, targeting, criticals, and sorting", () => {
    const result = run("4d6>=4:2#cs#sd!1#2dl1", [6, 4, 6, 1, 2, 3]);
    expect(result.value).toBe(4);
    const first = result.rolls[0];
    expect(first.flags).toEqual([
      "explode",
      "target-success",
      "critical-success",
    ]);
    expect(first.matchingSets).toEqual([
      membership(0, 6, 3),
      { ...membership(0, 6, 0), ruleIndex: 0 },
      membership(0, 6, 1),
    ]);
    const dropped = run("2d6!#dh2", [6, 6, 1, 2]).rolls[0];
    expect(dropped).toMatchObject({
      useInTotal: false,
      flags: ["explode", "drop"],
      matchingSets: [membership(0)],
    });
  });

  test("includes earlier modifier batches and their flags in a matching generation", () => {
    const result = run("2d6!m1!1#", [6, 6, 6, 6, 1, 2, 3, 4], 6);
    expect(rollsOf(result)).toEqual([
      "6!m!",
      "1",
      "6!m!",
      "2",
      "6!",
      "3",
      "6!",
      "4",
    ]);
    expect(result.rolls[6].matchingSets).toEqual([membership(0, 6, 1)]);
  });

  test("applies unique and map to finished explosions while preserving the original match", () => {
    const result = run("2d6!#uomap($$value * 2)", [6, 6, 1, 2, 3], 3);
    expect(rollsOf(result)).toEqual(["12!", "2", "6!uo", "4"]);
    expect(result.rolls[2]).toMatchObject({
      initialValue: 6,
      matchingSets: [membership(0)],
    });
  });

  test("records compound memberships in the order their sets were drawn", () => {
    const result = run(
      "2d6!!3:4>=4#2",
      [
        6, 6, 5, 5, 4, 4, 1, 2, 1, 2, 6, 6, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2,
        1, 2, 1, 2, 1, 2, 1, 2, 1, 2,
      ],
    );
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      [membership(0), membership(1, 5), membership(2, 4), membership(3)],
      [membership(0)],
    ]);
  });

  test("uses a remaining generation budget atomically for compound penetration", () => {
    const result = run("5d6!!p2>=4#", [6, 6, 6, 5, 5, 4, 4], 2);
    expect(rollsOf(result)).toEqual(["6", "6", "6", "8!!p", "8!!p"]);
    expect(result.rolls.map(({ matchingSets }) => matchingSets)).toEqual([
      undefined,
      undefined,
      undefined,
      [membership(0, 5)],
      [membership(0, 5)],
    ]);
  });

  test("replays seeded draws", () => {
    const a = new Roller({ engine: { name: "mersenne", seed: 42 } });
    const b = new Roller({ engine: { name: "mersenne", seed: 42 } });
    const original = a.roll("20d6!>=4#");
    expect(original.result).toEqual(b.roll("20d6!>=4#").result);
    expect(original.result.type).toBe("pool");
    if (original.result.type !== "pool") throw new Error("Expected a pool");
    expect(
      original.result.rolls.some(({ flags }) => flags.includes("explode")),
    ).toBe(true);
  });

  test("flattens deep trees iteratively", () => {
    const generations = 15_000;
    const result = run(
      "2d6!#2",
      Array<number>(2 + 2 * generations).fill(6),
      2 * generations,
      generations,
    );
    expect(result.rolls[generations].flags).toEqual([]);
    expect(result.rolls.at(-1)?.flags).toEqual([]);
    expect(result.value).toBe(6 * (2 + 2 * generations));
  });
});

describe("direct matching explosion calls", () => {
  const die = {
    notation: "6",
    min: 1,
    max: 6,
    average: 3.5,
    faceCount: 6,
    roll: () => 1,
    source: { min: 1, max: 6 },
  };
  const options = {
    die,
    ctx: createRollContext(),
    modifier: ast.explode({ matchSize: 2 }),
  };

  function apply(
    items: ReturnType<typeof createDieResult>[],
    input: ModifierInput<ast.ExplodeNode>,
  ) {
    const result = explodeHandler.apply(items, input);
    if (Array.isArray(result)) return result;
    const step = result.next();
    if (!step.done) throw new Error("Unexpected draw request");
    return step.value;
  }

  function batch(...faces: number[]) {
    return jest.fn(function* (_count: number) {
      yield* [];
      return faces.map(createDieResult);
    });
  }

  test("requires a repeatable pool die and atomic batch callback even with no matches", () => {
    const items = [createDieResult(1)];
    expect(() => apply(items, options)).toThrow(/only be used on a dice pool/);
    expect(() =>
      apply(items, { ...options, die: undefined, rollBatch: batch() }),
    ).toThrow(/only be used on a dice pool/);
    expect(() =>
      apply(items, { ...options, die: { ...die, min: 6 }, rollBatch: batch() }),
    ).toThrow(/can only roll 6/);
    expect(
      apply([], { ...options, die: { ...die, min: 6 }, rollBatch: batch() }),
    ).toEqual([]);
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
    true,
    null,
    {},
    [],
  ])("rejects invalid sizes (%p) even on an empty pool", (matchSize) =>
    expect(() =>
      apply([], {
        ...options,
        modifier: { ...options.modifier, matchSize: matchSize as number },
      }),
    ).toThrow(ValidationError),
  );

  test.each([0, 1.5, -1, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid direct limits and amounts (%p)",
    (invalid) => {
      expect(() =>
        apply([], {
          ...options,
          modifier: { ...options.modifier, limit: invalid },
        }),
      ).toThrow(/modifier limit/);
      expect(() =>
        apply([], {
          ...options,
          modifier: { ...options.modifier, amount: invalid },
        }),
      ).toThrow(/modifier amount/);
    },
  );

  test.each([2 ** 31, Number.MAX_SAFE_INTEGER])(
    "does not request an impossible batch with amount %i",
    (amount) => {
      const rollBatch = batch();
      const items = [6, 6].map(createDieResult);
      expect(
        apply(items, {
          ...options,
          rollBatch,
          ctx: createRollContext({
            limits: { maxGeneratedRolls: Number.MAX_SAFE_INTEGER },
          }),
          modifier: { ...options.modifier, amount },
        }),
      ).toEqual(items);
      expect(rollBatch).not.toHaveBeenCalled();
    },
  );

  test("uses current initial values, excludes dropped items and replaces stale memberships immutably", () => {
    const unrelated = membership(7, 2, 9);
    const stale = membership(50, 5, 2);
    const plain = createDieResult(6);
    const items = [
      Object.freeze({
        ...plain,
        initialValue: 3,
        value: 6,
        flags: Object.freeze(["min"] as const),
        matchingSets: Object.freeze([unrelated, stale]),
      }),
      Object.freeze({
        ...plain,
        useInTotal: false,
        matchingSets: Object.freeze([stale]),
      }),
      Object.freeze({ ...plain, matchingSets: Object.freeze([stale]) }),
    ];
    Object.freeze(items);
    const rollBatch = batch(1, 2);
    const output = apply(items, { ...options, modifierIndex: 2, rollBatch });
    expect(rollBatch.mock.calls).toEqual([[2]]);
    expect(output).toMatchObject([
      {
        flags: ["min", "explode"],
        initialValue: 3,
        matchingSets: [unrelated, membership(0, 6, 2)],
      },
      { value: 1, flags: [] },
      { useInTotal: false, flags: [] },
      { flags: ["explode"], matchingSets: [membership(0, 6, 2)] },
      { value: 2, flags: [] },
    ]);
    expect(output[2]).not.toHaveProperty("matchingSets");
    expect(output[1]).not.toHaveProperty("matchingSets");
    expect(items[0].matchingSets).toEqual([unrelated, stale]);

    const unindexed = apply(items, { ...options, rollBatch: batch(1, 2) });
    expect(unindexed[0].matchingSets).toEqual([unrelated, stale]);
    expect(unindexed[3].matchingSets).toEqual([stale]);
  });

  test("preserves an unchanged compound root's score while clearing stale memberships", () => {
    const items = [6, 6, 1].map(createDieResult);
    items[2] = {
      ...items[2],
      calculationValue: -7,
      matchingSets: [membership(5)],
    };
    const result = apply(items, {
      ...options,
      modifierIndex: 0,
      rollBatch: batch(1, 2),
      modifier: ast.explode({ compound: true, matchSize: 2 }),
    });
    expect(result[2]).toEqual({ ...createDieResult(1), calculationValue: -7 });
  });

  test("merges pre-existing root and child metadata in a compound direct call", () => {
    const rootMatch = membership(1, 5, 3);
    const childMatch = membership(2, 1, 3);
    const items = [
      {
        ...createDieResult(6),
        flags: ["min"] as const,
        matchingSets: [rootMatch],
      },
      createDieResult(6),
    ];
    const rollBatch = function* () {
      yield* [];
      return [
        {
          ...createDieResult(1),
          matchingSets: [rootMatch, childMatch, membership(5)],
        },
        createDieResult(2),
      ];
    };
    const result = apply(items, {
      ...options,
      modifierIndex: 0,
      rollBatch,
      modifier: ast.explode({ compound: true, matchSize: 2 }),
    });
    expect(result[0]).toMatchObject({
      value: 7,
      initialValue: 6,
      flags: ["min", "explode", "compound"],
      matchingSets: [rootMatch, membership(0), childMatch],
    });
    expect(result[1].matchingSets).toEqual([membership(0)]);
  });
});

test("a driver error during an admitted matching batch propagates", () => {
  const cause = new Error("face unavailable");
  let count = 0;
  let thrown: unknown;
  try {
    new Roll("2d6!#", {
      drawDie: {
        drawMode: "sync",
        callback: () => {
          if (++count === 4) throw cause;
          return 6;
        },
      },
    });
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toHaveProperty("cause", cause);
  expect(count).toBe(4);
});

test("matching explosions keep raw faces and independent children across interleaved sets", () => {
  const result = run("4d6!p2>=4#2", [6, 4, 6, 4, 5, 5, 5, 5, 1, 2, 3, 4]);
  expect(result.rolls.map((r) => r.value)).toEqual([
    6, 4, 0, 4, 4, 2, 6, 4, 1, 4, 4, 3,
  ]);
  expect(result.rolls[1].matchingSets).toEqual([membership(2, 5)]);
  expect(result.rolls[4].matchingSets).toEqual([membership(3, 5)]);
});
