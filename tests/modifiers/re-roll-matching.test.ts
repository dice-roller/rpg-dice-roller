import { createReRoll } from "../../src/ast/factory.js";
import { ModifierRegistry } from "../../src/modifiers/ModifierRegistry.js";
import { ast, Roll, Roller } from "../../src/index.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { reRollHandler } from "../../src/modifiers/handlers/re-roll.js";
import type { ModifierInput } from "../../src/modifiers/types.js";
import { createDieResult } from "../../src/results/die-result.js";
import { evaluatePool, rollsOf } from "./helpers.js";

function membership(setIndex: number, value = 1, modifierIndex = 0) {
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

const facesAcrossSets = [1, 2, 1, 3, 2, 4, 5, 6, 3, 5, 2, 4];

test.each([
  ["4d6r#2", [1, 3, 1, 2, 4, 5], [4, 3, 5, 2], 14],
  ["4d6r#2", [1, 3, 4, 2], [1, 3, 4, 2], 10],
  ["4d6r#2", [1, 1, 1, 2, 3, 4], [3, 4, 1, 2], 10],
  ["4d6r#3", [1, 1, 1, 2, 3, 4, 5], [3, 4, 5, 2], 14],
  ["4d6r#", [1, 1, 1, 2, 3, 4, 5], [3, 4, 5, 2], 14],
  ["4d6r#", [4, 4, 5, 5], [4, 4, 5, 5], 18],
  ["4d6ro>=1#", [4, 4, 5, 5, 1, 2, 3, 6], [1, 2, 3, 6], 12],
  ["4d6ro:2#2", [1, 3, 1, 2, 4, 5, 2, 6], [4, 5, 3, 2, 6, 2], 22],
  ["4d6r>=1#2", [6, 3, 6, 2, 3, 4], [3, 3, 4, 2], 12],
  ["6d6r>=1#", facesAcrossSets, [2, 3, 6, 3, 4, 4], 22],
  ["4d6r#", [1, 1, 1, 1, 2, 1, 1, 3, 5, 6], [2, 5, 6, 3], 16],
  ["2d6r#9007199254740991", [1, 1], [1, 1], 2],
  ["(0)d1r#", [], [], 0],
  ["2d{-2.5,0,4.5}r#", [-2.5, -2.5, 0, 4.5], [0, 4.5], 4.5],
  ["2d{-2.5,0,4.5}r>=4.5#2", [4.5, 4.5, -2.5, 0], [-2.5, 0], -2.5],
] as const)(
  "%s replaces only complete sets",
  (notation, faces, values, total) => {
    const result = run(notation, faces);
    expect(result.rolls.map((r) => r.value)).toEqual(values);
    expect(result.value).toBe(total);
  },
);

test.each([">1", ">=2", "<3", "<=2", "=2", "<>3", "!=3"])(
  "filters matches with %s",
  (op) => {
    expect(rollsOf(run(`2d6ro${op}#`, [2, 2, 4, 4]))).toEqual(["4ro", "4ro"]);
  },
);

test("draws across sets and restores parent order with inherited histories", () => {
  const { rolls } = run("6d6r>=1#", facesAcrossSets);
  expect(rolls.map((r) => r.initialValue)).toEqual([1, 2, 1, 3, 2, 4]);
  expect(rolls.map((r) => r.matchingSets)).toEqual([
    [membership(0), membership(2, 5)],
    [membership(1, 2)],
    [membership(0)],
    undefined,
    [membership(1, 2), membership(2, 5)],
    undefined,
  ]);
  expect(rolls[0].flags).toEqual(["re-roll"]);
});

test("matches siblings and flattens only terminal descendants", () => {
  const { rolls } = run("3d6r2:2#2", [1, 4, 1, 1, 1, 2, 3, 6, 5, 4, 3]);
  expect(rolls.map((r) => r.value)).toEqual([6, 5, 4, 3, 4, 2, 3]);
  for (const [i, r] of rolls.entries()) {
    expect(r.initialValue).toBe(r.value);
    expect(r.calculationValue).toBe(r.value);
    expect(r.matchingSets).toEqual(
      i < 4
        ? [membership(0), membership(1)]
        : i === 4
          ? undefined
          : [membership(0)],
    );
  }
});

test.each([
  ["ro#", 1, 4],
  ["r2#2", 2, 4],
  ["r5:1#", 2, 2],
  ["r#", 3, 3],
] as const)("caps %s by generation", (suffix, count, cap) => {
  const { rolls } = run(
    "2d6" + suffix,
    Array<number>(2 + count * 2).fill(1),
    20,
    cap,
  );
  for (const r of rolls) {
    expect(r.flags).toEqual([suffix === "ro#" ? "re-roll-once" : "re-roll"]);
    expect(r.matchingSets).toEqual(
      Array.from({ length: count }, (_, i) => membership(i)),
    );
  }
});

test("processes a deep replacement chain without recursion", () => {
  const depth = 15000;
  const { rolls } = run(
    "2d6r#",
    Array<number>(2 + 2 * depth).fill(1),
    2 * depth,
    depth,
  );
  expect(rolls).toHaveLength(2);
  expect(rolls[1].matchingSets).toHaveLength(depth);
});

test.each([
  ["4d6ro#2", [1, 1, 1, 1], 1, ["1", "1", "1", "1"]],
  ["4d6ro#2", [1, 1, 1, 1, 4, 5], 3, ["4ro", "5ro", "1", "1"]],
  ["4d6ro#2", [1, 1, 1, 1, 4, 5, 2, 3], 4, ["4ro", "5ro", "2ro", "3ro"]],
  ["2d6ro:2#", [1, 1], 3, ["1", "1"]],
  ["2d6ro:2#", [1, 1, 2, 3, 4, 5], 4, ["2ro", "3ro", "4ro", "5ro"]],
  ["2d6ro:2", [1, 1, 2, 3, 4], 3, ["2ro", "3ro", "4ro"]],
  ["2d6r#", [1, 1, 1, 1], 3, ["1r", "1r"]],
  ["2d6!m1ro#", [6, 6, 1, 1], 2, ["6!m", "6!m", "1", "1"]],
  ["2d6!1ro#", [6, 1, 1, 4, 5], 3, ["6!", "4ro", "5ro"]],
  ["4d6ro#2uo", [1, 1, 1, 1, 4, 5, 3], 3, ["4ro", "5ro", "1", "3uo"]],
  ["2d6max1ro#", [4, 5, 2, 3], 2, ["2vro", "3vro"]],
  ["2d6min3ro=3#", [1, 2, 4, 5], 2, ["4^ro", "5^ro"]],
] as const)(
  "%s respects shared budget and execution order",
  (notation, faces, budget, expected) => {
    const result = run(notation, faces, budget);
    expect(rollsOf(result)).toEqual(expected);
    for (const r of result.rolls)
      if (!r.flags.some((f) => f.startsWith("re-roll")))
        expect(r.matchingSets).toBeUndefined();
  },
);

test("skips larger sets without consuming indexes or carrying skipped members forward", () => {
  const { rolls } = run("5d6ro>=1#", [1, 1, 1, 2, 2, 4, 5], 2);
  expect(rolls.map((r) => r.value)).toEqual([1, 1, 1, 4, 5]);
  expect(rolls.map((r) => r.matchingSets)).toEqual([
    undefined,
    undefined,
    undefined,
    [membership(0, 2)],
    [membership(0, 2)],
  ]);
  const result = run("7d6r>=1#", [2, 2, 1, 1, 1, 1, 1, 1, 1, 4, 5], 6);
  expect(rollsOf(result)).toEqual(["4r", "5r", "1", "1", "1", "1", "1"]);
  expect(result.rolls[0].matchingSets).toEqual([
    membership(0, 2),
    membership(1),
  ]);
});

test("preserves explosion history through branching, keep, targets, criticals and sort", () => {
  const result = run("2d6>=4#cs#sd!1#ro:2=6#kh2", [6, 6, 1, 2, 6, 3, 4, 6]);
  expect(result.value).toBe(2);
  expect(result.rolls.map((r) => r.value)).toEqual([6, 6, 4, 3, 2, 1]);
  const history = [membership(0, 6, 3), membership(0, 6, 4)];
  expect(result.rolls[0].matchingSets).toEqual([
    ...history,
    { ...membership(0, 6), ruleIndex: 0 },
    membership(0, 6, 1),
  ]);
  expect(result.rolls[2]).toMatchObject({
    useInTotal: false,
    flags: ["explode", "re-roll-once", "drop"],
    matchingSets: history,
  });
});
test("later modifiers see final values and preserve histories", () => {
  const result = run("2d6ro#uomap($$value * 2)dl1>=6cs=6", [1, 1, 2, 2, 3]);
  expect(result.rolls[1]).toMatchObject({
    value: 6,
    calculationValue: 1,
    matchingSets: [membership(0)],
    flags: [
      "re-roll-once",
      "unique-once",
      "target-success",
      "critical-success",
    ],
  });
  expect(result.rolls[0].matchingSets).toEqual([membership(0)]);
});
test("repeated re-roll notation follows last-wins modifier rules", () => {
  expect(rollsOf(run("2d6ror#", [1, 2]))).toEqual(["1", "2"]);
  expect(rollsOf(run("2d6r#ro", [1, 2, 3]))).toEqual(["3ro", "2"]);
});

test("matches earlier batch dice against original dice", () => {
  expect(rollsOf(run("2d6!m1ro=6#2", [6, 6, 6, 6, 1, 2, 3, 4]))).toEqual([
    "1!mro",
    "2!mro",
    "3ro",
    "4ro",
  ]);
});

test("uses identical requests for synchronous and asynchronous drivers", async () => {
  const notation = "6d6r>=1#";
  const syncFaces = [...facesAcrossSets];
  const asyncFaces = [...facesAcrossSets];
  const sync = jest.fn(() => syncFaces.shift()!);
  const asyncDraw = jest.fn(() => Promise.resolve(asyncFaces.shift()!));
  const result = Roll.create(notation, {
    drawDie: { drawMode: "sync", callback: sync },
  });
  const other = await Roll.create(notation, {
    drawDie: { drawMode: "async", callback: asyncDraw },
  });
  expect(other.result).toEqual(result.result);
  expect(sync.mock.calls).toEqual(
    facesAcrossSets.map(() => [
      { notation: "6", min: 1, max: 6, factoryName: "standard" },
    ]),
  );
  expect(asyncDraw.mock.calls).toEqual(sync.mock.calls);
});
test("replays seeded matching draws", () => {
  const replay = () =>
    new Roller({ engine: { name: "mersenne", seed: 42 } }).roll("20d6r2>=1#")
      .result;
  expect(replay()).toEqual(replay());
});
test("propagates a failure during an admitted batch", async () => {
  const cause = new Error("draw failed");
  const callback = jest
    .fn(() => Promise.resolve(1))
    .mockResolvedValueOnce(1)
    .mockResolvedValueOnce(1)
    .mockResolvedValueOnce(2)
    .mockRejectedValueOnce(cause);
  await expect(
    Roll.create("2d6r#", { drawDie: { drawMode: "async", callback } }),
  ).rejects.toHaveProperty("cause", cause);
  expect(callback).toHaveBeenCalledTimes(4);
});

describe("direct matching re-rolls", () => {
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
    modifier: ast.reRoll({ matchSize: 2 }),
  };
  function apply(
    items: ReturnType<typeof createDieResult>[],
    input: ModifierInput<ast.ReRollNode>,
  ) {
    const result = reRollHandler.apply(items, input);
    if (Array.isArray(result)) return result;
    const step = result.next();
    if (!step.done) throw new Error("Unexpected draw");
    return step.value;
  }
  const batch = () =>
    jest.fn(function* (_count: number) {
      yield* [];
      return [4, 5].map(createDieResult);
    });

  test("requires batch support, validates amounts and rejects constant dice", () => {
    expect(() => apply([], options)).toThrow(/dice pool/);
    expect(() =>
      apply([], { ...options, modifier: { ...options.modifier, amount: 0 } }),
    ).toThrow(/modifier amount/);
    expect(() => run("2d1r#", [1, 1])).toThrow(/can only roll 1/);
  });
  test.each([2 ** 31, Number.MAX_SAFE_INTEGER])(
    "rejects an impossible batch before drawing %i per member",
    (amount) => {
      const rollBatch = batch();
      const items = [1, 1].map(createDieResult);
      expect(
        apply(items, {
          ...options,
          modifierIndex: 0,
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
  test("clears only stale memberships and preserves frozen inputs and excluded items", () => {
    const prior = membership(3, 6, 1);
    const stale = membership(5, 2, 2);
    const original = Object.freeze({
      ...createDieResult(1),
      flags: Object.freeze(["min"] as const),
      initialValue: 0,
      calculationValue: 9,
      matchingSets: Object.freeze([prior, stale]),
      label: "root",
    });
    const excluded = Object.freeze({
      ...original,
      useInTotal: false,
      matchingSets: Object.freeze([stale]),
    });
    const items = [original, excluded, original];
    Object.freeze(items);
    const rollBatch = batch();
    const output = apply(items, { ...options, modifierIndex: 2, rollBatch });
    expect(rollBatch.mock.calls).toEqual([[2]]);
    expect(output[0]).toMatchObject({
      value: 4,
      initialValue: 0,
      calculationValue: 4,
      label: "root",
      flags: ["min", "re-roll"],
      matchingSets: [prior, membership(0, 1, 2)],
    });
    expect(output[1]).not.toHaveProperty("matchingSets");
    expect(output[1]).toMatchObject({
      useInTotal: false,
      value: 1,
      calculationValue: 9,
      flags: ["min"],
    });
    expect(output[2].value).toBe(5);
    expect(original.matchingSets).toEqual([prior, stale]);
    const unindexed = apply(items, { ...options, rollBatch: batch() });
    expect(unindexed[0]).toMatchObject({
      value: 4,
      matchingSets: [prior, stale],
    });
    expect(unindexed[1]).toBe(excluded);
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
  ])("rejects %p before any handler can execute", (invalid) => {
    const matchSize = invalid as number;
    const modifier = { ...options.modifier, matchSize };
    const modifiers = new ModifierRegistry();
    const handler = jest.fn(() => []);
    modifiers.register({
      name: "re-roll",
      order: 5,
      appliesTo: ["pool"],
      apply: handler,
    });
    const pool = ast.pool(2, 6, { modifiers: [modifier] });
    expect(() =>
      createReRoll(false, undefined, undefined, undefined, matchSize),
    ).toThrow(ValidationError);
    expect(() => ast.reRoll({ matchSize })).toThrow(ValidationError);
    expect(() => apply([], { ...options, modifier })).toThrow(ValidationError);
    expect(() => evaluatePool(pool)).toThrow(ValidationError);
    expect(() => evaluatePool(pool, { modifiers })).toThrow(ValidationError);
    expect(handler).not.toHaveBeenCalled();
  });
});

test("the next generation follows draw order even when parent order would pair different dice", () => {
  // Twos occupy indexes 1 and 3, but receive the last two draws of generation one.
  const result = run("4d6r2>=1#2", [1, 2, 1, 2, 5, 5, 5, 5, 1, 2, 3, 4]);
  expect(result.rolls.map((r) => r.value)).toEqual([1, 3, 2, 4]);
  expect(result.rolls.map((r) => r.matchingSets)).toEqual([
    [membership(0), membership(2, 5)],
    [membership(1, 2), membership(3, 5)],
    [membership(0), membership(2, 5)],
    [membership(1, 2), membership(3, 5)],
  ]);
});
