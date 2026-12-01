import { EvaluationError } from "../../src/errors/EvaluationError.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { map as mapBuilder } from "../../src/ast/builders.js";
import { createDieResult } from "../../src/results/die-result.js";
import { Evaluator } from "../../src/evaluator/Evaluator.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { DieRegistry } from "../../src/dice/DieRegistry.js";
import { ModifierRegistry } from "../../src/modifiers/ModifierRegistry.js";
import { mapHandler } from "../../src/modifiers/handlers/map.js";
import { keepHandler } from "../../src/modifiers/handlers/keep.js";
import { minHandler } from "../../src/modifiers/handlers/min.js";
import type { MinNode } from "../../src/ast/nodes.js";
import type { ModifierHandler } from "../../src/modifiers/types.js";
import { Parser } from "../../src/parser/Parser.js";
import { evaluate, evaluateGroup, evaluatePool } from "./helpers.js";

const parser = new Parser();

function minForNestedPoolsOnly(): ModifierHandler<MinNode> {
  return {
    ...minHandler,
    order: 12,
    appliesTo: ["pool", "group"],
    groupHandling: "each-pool",
    apply(items, input) {
      return items.every((item) => "result" in item)
        ? [...items]
        : minHandler.apply(items, input);
    },
  };
}

describe("map", () => {
  test("binds each current value, zero-based index and item count", () => {
    const result = evaluatePool("3d6map($$value + $$index + $$count)", {
      rolls: [1, 2, 3],
    });

    expect(result.rolls).toMatchObject([
      {
        initialValue: 1,
        value: 4,
        calculationValue: 4,
        mapResult: { value: 4 },
      },
      {
        initialValue: 2,
        value: 6,
        calculationValue: 6,
        mapResult: { value: 6 },
      },
      {
        initialValue: 3,
        value: 8,
        calculationValue: 8,
        mapResult: { value: 8 },
      },
    ]);
    expect(result.value).toBe(18);
  });

  test("maps after preceding generation in result order", () => {
    const result = evaluatePool("2d6!map($$value + $$index + $$count)", {
      rolls: [6, 3, 4],
    });

    expect(result.rolls).toMatchObject([
      { initialValue: 6, value: 9, mapResult: { value: 9 } },
      { initialValue: 4, value: 8, mapResult: { value: 8 } },
      { initialValue: 3, value: 8, mapResult: { value: 8 } },
    ]);
    expect(result.rolls.map(({ flags }) => flags)).toEqual([
      ["explode"],
      [],
      [],
    ]);
  });

  test("maps each immediate group member, including nested groups", () => {
    const result = evaluateGroup(
      "{{2d6, 1d6}, {2d6}}map($$value + $$index + $$count)",
      {
        rolls: [1, 2, 3, 4, 5],
      },
    );

    expect(result.value).toBe(20);
    expect(result.members).toMatchObject([
      {
        value: 8,
        mapResult: { value: 8 },
        result: { type: "group", value: 6 },
      },
      {
        value: 12,
        mapResult: { value: 12 },
        result: { type: "group", value: 9 },
      },
    ]);
  });

  test("maps group members independently of another handler's group handling", () => {
    const modifiers = new ModifierRegistry().register({
      ...keepHandler,
      groupHandling: "each-pool",
    });
    const result = evaluateGroup(
      "{2d6, 2d6}map($$value + $$index + $$count)kh1",
      { rolls: [1, 2, 3, 4], modifiers },
    );

    expect(result.value).toBe(10);
    expect(result.members).toMatchObject([
      { value: 5, mapResult: { value: 5 }, flags: ["drop"] },
      { value: 10, mapResult: { value: 10 }, flags: [] },
    ]);
  });

  test("preserves mapped scores while later group handling rebuilds member pools", () => {
    const modifiers = new ModifierRegistry().register(minForNestedPoolsOnly());
    const result = evaluateGroup("{2d6, 2d6}map($$value * $$value)min5", {
      rolls: [1, 2, 1, 2],
      modifiers,
    });

    expect(result.value).toBe(18);
    expect(result.members).toMatchObject([
      {
        value: 9,
        calculationValue: 9,
        flags: [],
        mapResult: { value: 9 },
        result: { type: "pool", value: 10 },
      },
      {
        value: 9,
        calculationValue: 9,
        flags: [],
        mapResult: { value: 9 },
        result: { type: "pool", value: 10 },
      },
    ]);
  });

  test("keeps prior group scores when a later per-pool handler changes member results", () => {
    const modifiers = new ModifierRegistry().register(minForNestedPoolsOnly());
    const result = evaluateGroup("{2d6, 2d6}>=2min5", {
      rolls: [1, 2, 1, 2],
      modifiers,
    });

    expect(result.members).toMatchObject([
      { value: 10, calculationValue: 1, result: { type: "pool", value: 10 } },
      { value: 10, calculationValue: 1, result: { type: "pool", value: 10 } },
    ]);
  });

  test.each([
    ["kh1", 4],
    ["dl1", 9],
    ["sd", 10],
  ])(
    "preserves the mapped single-member group total after %s updates its dice",
    (modifier, underlyingTotal) => {
      const result = evaluateGroup(`{4d6}map($$value * $$value)${modifier}`, {
        rolls: [1, 2, 3, 4],
      });

      expect(result.value).toBe(100);
      expect(result.members[0]).toMatchObject({
        value: 100,
        calculationValue: 100,
        mapResult: { value: 100 },
        result: { type: "pool", value: underlyingTotal },
      });
    },
  );

  test("preserves nested dice results independently for each item", () => {
    const result = evaluatePool("2d6map($$value * 1d6)", {
      rolls: [2, 3, 4, 5],
    });

    expect(result.rolls).toMatchObject([
      {
        value: 8,
        initialValue: 2,
        mapResult: {
          value: 8,
          right: { type: "pool", value: 4, rolls: [{ initialValue: 4 }] },
        },
      },
      {
        value: 15,
        initialValue: 3,
        mapResult: {
          value: 15,
          right: { type: "pool", value: 5, rolls: [{ initialValue: 5 }] },
        },
      },
    ]);
  });

  test("nested maps shadow outer bindings and parent ternaries remain available", () => {
    const nested = evaluatePool(
      "1d6map($$value * 10 + 2d6map($$value + $$index + $$count))",
      { rolls: [3, 4, 5] },
    );

    expect(nested.rolls[0]).toMatchObject({
      value: 44,
      initialValue: 3,
      mapResult: {
        value: 44,
        right: {
          type: "pool",
          value: 14,
          rolls: [{ value: 6 }, { value: 8 }],
        },
      },
    });

    expect(
      evaluate(
        "(2) ? (1d6map(($$value >= $$condition) ? ($$value + $$condition) : ($$value - $$condition)) + $$condition) : (0)",
        { rolls: [3] },
      ).value,
    ).toBe(6);
  });

  test("inherits caller data and surrounding system bindings", () => {
    expect(
      evaluatePool("2d6map($$value + $bonus + $$condition)", {
        rolls: [1, 2],
        data: { bonus: 3 },
        system: { condition: 4 },
      }).rolls.map(({ value }) => value),
    ).toEqual([8, 9]);
  });

  test("map variables are unavailable outside their scope", () => {
    expect(() => evaluate("1d6map($$value) + $$index", { rolls: [2] })).toThrow(
      ValidationError,
    );
  });

  test("requires an evaluator callback when used directly", () => {
    expect(() =>
      mapHandler.apply([createDieResult(1)], {
        modifier: mapBuilder(2),
        ctx: createRollContext(),
      }),
    ).toThrow(EvaluationError);
  });

  test("reuses a stored map expression when a callback is not needed", () => {
    const item = evaluatePool("1d6map($$value * 2)", { rolls: [3] }).rolls[0];
    const application = mapHandler.apply([item], {
      modifier: mapBuilder(2),
      ctx: createRollContext(),
    });
    if (Array.isArray(application)) {
      throw new Error("Expected a generator-based map handler");
    }
    const mapped = application.next();

    expect(mapped).toMatchObject({
      done: true,
      value: [{ value: 6, mapResult: { value: 6 } }],
    });
  });

  test("does not leak bindings when nested evaluation throws", () => {
    const evaluator = new Evaluator({
      dice: new DieRegistry(),
      modifiers: new ModifierRegistry(),
    });
    const context = createRollContext({ system: { outer: 7 } });

    expect(() =>
      evaluator.evaluate(parser.parse("1d6map(sqrt(-1))"), context),
    ).toThrow(EvaluationError);
    expect(context.system).toEqual({ outer: 7 });
    expect(() => evaluator.evaluate(parser.parse("$$value"), context)).toThrow(
      ValidationError,
    );
  });

  test("runs after min/max and before keep regardless of notation order", () => {
    const result = evaluatePool("2d6kh1map($$value * 2)max4", {
      rolls: [6, 2],
    });

    expect(result.rolls).toMatchObject([
      { initialValue: 6, value: 8, flags: ["max"], useInTotal: true },
      { initialValue: 2, value: 4, flags: ["drop"], useInTotal: false },
    ]);
    expect(result.value).toBe(8);
  });

  test("allows negative, zero, decimal and out-of-range mapped values", () => {
    const result = evaluatePool("3d6map($$index - $$value / 2)", {
      rolls: [6, 2, 1],
    });

    expect(result.rolls.map(({ value }) => value)).toEqual([-3, 0, 1.5]);
    expect(result.value).toBe(-1.5);
  });

  test("uses the asynchronous driver for nested map rolls", async () => {
    const values = [2, 3, 4, 5];
    const callback = jest.fn(async () => {
      await Promise.resolve();
      return values.shift() ?? 1;
    });
    const evaluator = new Evaluator({
      dice: new DieRegistry(),
      modifiers: new ModifierRegistry(),
    });
    const context = createRollContext({
      drawDie: { drawMode: "async", callback },
    });
    const result = await evaluator.evaluateAsync(
      parser.parse("2d6map($$value * 1d6)"),
      context,
    );

    expect(result).toMatchObject({
      type: "pool",
      rolls: [
        { value: 8, mapResult: { right: { type: "pool", value: 4 } } },
        { value: 15, mapResult: { right: { type: "pool", value: 5 } } },
      ],
    });
    expect(callback).toHaveBeenCalledTimes(4);
  });

  test("nested pools keep their own per-pool generated-roll budgets", () => {
    const result = evaluatePool("1d6!map($$value + 1d6!)", {
      rolls: [6, 2, 6, 3, 4],
      limits: { maxGeneratedRolls: 1 },
    });

    expect(result.rolls).toMatchObject([
      {
        value: 15,
        mapResult: {
          right: {
            type: "pool",
            value: 9,
            rolls: [{ value: 6 }, { value: 3 }],
          },
        },
      },
      {
        value: 6,
        mapResult: { right: { type: "pool", value: 4, rolls: [{ value: 4 }] } },
      },
    ]);
  });
});
