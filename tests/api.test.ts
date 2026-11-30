import { fn, group as astGroup, negate, paren } from "../src/ast/builders.js";
import { createDie, createNumber, createPool } from "../src/ast/factory.js";
import { NotationError } from "../src/errors/NotationError.js";
import { ImportError } from "../src/errors/ImportError.js";
import { ValidationError } from "../src/errors/ValidationError.js";
import type { RollMode } from "../src/evaluator/RollContext.js";
import {
  Roll,
  RollHistory,
  RollSettings,
  Roller,
  dice,
  errors,
  modifiers,
  presenters,
  roll,
} from "../src/index.js";
import * as index from "../src/index.js";
import type { ExpressionResult, NumberResult } from "../src/results/types.js";
import * as decodeModule from "../src/serialization/decode.js";
import * as serialization from "../src/serialization/index.js";
import type { RollData } from "../src/serialization/formats.js";

const d6 = createDie("standard", [createNumber(6)]);

const number = (value: number): NumberResult => ({
  type: "number",
  node: createNumber(value),
  value,
});

/** Settings whose (stub) evaluator is replaced: 4 in `min` mode, 24 in `max`, 14 otherwise. */
function fakeSettings() {
  const settings = new RollSettings();
  const evaluate = jest
    .spyOn(settings, "evaluate")
    .mockImplementation((_, mode: RollMode = "random"): ExpressionResult =>
      number({ random: 14, min: 4, max: 24 }[mode]),
    );

  return { settings, evaluate };
}

describe("Roller", () => {
  test("exposes values through the root and serialization entry points", () => {
    const namespaces = [
      index,
      index.ast,
      index.dice,
      index.engines,
      index.errors,
      index.modifiers,
      index.presenters,
      index.results,
      serialization,
    ];

    for (const namespace of namespaces) {
      expect(
        Object.values(namespace).every((value) => value !== undefined),
      ).toBe(true);
    }
  });

  test("parses notation with its limits", () => {
    const roller = new Roller({ limits: { maxQty: 10 } });

    expect(roller.parse("4d6")).toEqual(createPool(createNumber(4), d6));
    expect(roller.parse("10d6")).toEqual(createPool(createNumber(10), d6));
    expect(() => roller.parse("11d6")).toThrow(NotationError);
    expect(roller.limits).toEqual({
      maxQty: 10,
      maxIterations: 1000,
      maxGeneratedRolls: 1_000_000,
    });
  });

  test.each(["maxQty", "maxIterations"] as const)(
    "rejects an invalid %s before rolling",
    (limit) => {
      const next = jest.fn(() => 0);
      const options = { engine: { next }, limits: { [limit]: 0 } };

      expect(() => new Roll("1d6", options)).toThrow(ValidationError);
      expect(() => new Roller(options)).toThrow(ValidationError);
      expect(next).not.toHaveBeenCalled();
    },
  );

  test("has its own generator, using the engine", () => {
    const engine = { next: () => 0 };
    const roller = new Roller({ engine });

    expect(roller.generator.engine).toBe(engine);
    expect(new Roller().generator).not.toBe(roller.generator);
  });

  test("uses the default registries and presenter", () => {
    const roller = new Roller();

    expect(roller.dice).toBeInstanceOf(dice.DieRegistry);
    expect(roller.modifiers.handlers).toHaveLength(12);
    expect(roller.presenter).toBe(presenters.defaultTextPresenter);
  });

  test("presents with its presenter", () => {
    const roller = new Roller({ presenter: { present: () => 42 } });

    expect(roller.present()).toBe(42);
  });

  test("rolling is wired to the evaluator", () => {
    const roller = new Roller({ engine: { name: "mersenne", seed: 3 } });
    const result = roller.roll("4d6+2");

    expect(result.result.type).toBe("binary");
    expect(result.total).toBeGreaterThanOrEqual(6);
    expect(result.total).toBeLessThanOrEqual(26);
    expect(result.minTotal).toBe(6);
    expect(result.maxTotal).toBe(26);
    expect(result.averageTotal).toBe(16);
    expect(roller.history.rolls).toEqual([result]);
    expect(roll("2d6").total).toBeGreaterThanOrEqual(2);
    expect(new Roll("d%").maxTotal).toBe(100);
  });

  test("seeded rollers roll the same totals", () => {
    const totals = () => {
      const roller = new Roller({
        engine: { name: "mersenne", seed: 42 },
      });

      return Array.from({ length: 5 }, () => roller.roll("3d20+dF").total);
    };

    expect(totals()).toEqual(totals());
  });

  test("invalid rolls throw and aren't added to the history", () => {
    const roller = new Roller();

    expect(() => roller.roll("sqrt(-4)")).toThrow(errors.EvaluationError);
    expect(roller.history).toHaveLength(0);
  });

  test("roll() rolls with its settings and adds to the history", () => {
    const roller = new Roller();
    const evaluate = jest
      .spyOn(roller.settings, "evaluate")
      .mockReturnValue(number(14));

    const result = roller.roll("4d6");

    expect(result.total).toBe(14);
    expect(roller.history.rolls).toEqual([result]);
    expect(evaluate).toHaveBeenCalledWith(roller.parse("4d6"), "random", {});
  });

  test("options are passed on to the settings, including the presenter", () => {
    const engine = { next: () => 0 };
    const presenter = { present: () => 42 };
    const roller = new Roller({ engine, limits: { maxQty: 5 }, presenter });

    expect(roller.settings.generator.engine).toBe(engine);
    expect(roller.settings.limits.maxQty).toBe(5);
    expect(roller.settings.presenter).toBe(presenter);
    expect(roller.presenter).toBe(presenter);
  });
});

describe("RollSettings", () => {
  test("from() keeps settings, resolves options, and creates fresh defaults", () => {
    const settings = new RollSettings();

    expect(RollSettings.from(settings)).toBe(settings);
    expect(RollSettings.from({ limits: { maxQty: 3 } }).limits.maxQty).toBe(3);
    expect(RollSettings.from()).not.toBe(RollSettings.from());
    expect(RollSettings.from(undefined)).not.toBe(RollSettings.from());
    expect(RollSettings.from({})).not.toBe(RollSettings.from());
    expect(RollSettings.from({})).not.toBe(RollSettings.from({}));
    expect(() => RollSettings.from({ limits: { maxQty: 0 } })).toThrow(
      ValidationError,
    );
  });

  test("fresh default settings have isolated registries", () => {
    const first = RollSettings.from();
    const second = RollSettings.from();

    expect(first.dice).not.toBe(second.dice);
    expect(first.modifiers).not.toBe(second.modifiers);

    first.dice.remove("standard");
    first.modifiers.remove("keep");

    const later = RollSettings.from();

    expect(later.dice.has("standard")).toBe(true);
    expect(later.modifiers.has("keep")).toBe(true);
  });

  test("the presenter defaults to the default TextPresenter", () => {
    const presenter = { present: () => 1 };

    expect(new RollSettings().presenter).toBe(presenters.defaultTextPresenter);
    expect(RollSettings.from().presenter).toBe(presenters.defaultTextPresenter);
    expect(new RollSettings({ presenter }).presenter).toBe(presenter);
  });

  test("the default presenter cannot be mutated", () => {
    const presenter = presenters.defaultTextPresenter;

    expect(Object.isFrozen(presenter)).toBe(true);
    expect(Reflect.set(presenter, "separator", "| ")).toBe(false);
    expect(presenter.separator).toBe("; ");
  });
});

describe("Roll", () => {
  test("the constructor parses and rolls straight away", () => {
    const { settings, evaluate } = fakeSettings();
    const result = new Roll("4d6", settings);

    expect(result.notation).toBe("4d6");
    expect(result.total).toBe(14);
    expect(evaluate).toHaveBeenCalledWith(settings.parse("4d6"), "random", {});
  });

  test("an AST input gets its notation from the AST", () => {
    const node = createPool(createNumber(4), createDie("percentile"));

    expect(new Roll(node, fakeSettings().settings).notation).toBe("4d%");
  });

  test("options are validated by the parser", () => {
    expect(() => new Roll("11d6", { limits: { maxQty: 10 } })).toThrow(
      NotationError,
    );
  });

  test("reroll() returns a new roll with the same input and settings", () => {
    const { settings, evaluate } = fakeSettings();
    const first = new Roll("4d6", settings);
    const second = first.reroll();

    expect(second).toBeInstanceOf(Roll);
    expect(second).not.toBe(first);
    expect(second.notation).toBe("4d6");
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  test("roll() is a shorthand for new Roll()", () => {
    const { settings, evaluate } = fakeSettings();

    expect(roll("2d6", settings)).toBeInstanceOf(Roll);
    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  test("fromJSON() does not roll", () => {
    const { settings, evaluate } = fakeSettings();
    const result = Roll.fromJSON(rollData(5), settings);

    expect(evaluate).not.toHaveBeenCalled();

    expect(result.notation).toBe("1d6");
    expect(result.total).toBe(5);
    expect(result.minTotal).toBe(1);
  });

  test("import() rejects a history", () => {
    const decode = jest
      .spyOn(decodeModule, "decode")
      .mockReturnValue({ type: "history", version: 1, rolls: [], total: 0 });

    expect(() => Roll.import("{}")).toThrow(ImportError);
    decode.mockRestore();
  });

  test("totals are rounded, and taken from stored data", () => {
    const result = roll1(10 / 3);

    expect(result.total).toBe(3.33);
    expect(result.minTotal).toBe(1);
    expect(result.maxTotal).toBe(6);
    expect(result.averageTotal).toBe(3.5);
    expect(result.expression).toBe(result.result.node);
  });

  test("statistics use the existing result without re-evaluating the expression", () => {
    const { settings, evaluate } = fakeSettings();
    const result = new Roll("4d6", settings);

    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(result.averageTotal).toBe(14);
    expect(result.minTotal).toBe(14);
    expect(result.maxTotal).toBe(14);
    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  test("the first description is found", () => {
    const description = { text: "fire", style: "block" } as const;
    const result = Roll.import(new Roll("2+4d6 [fire]").export());

    expect(result.description).toEqual(description);
    expect(new Roll("4d6").description).toBeUndefined();
  });

  test("finds descriptions in conditional source order, including skipped branches", () => {
    expect(new Roll("(1) ? (2) : (d6 [fallback])").description).toEqual({
      text: "fallback",
      style: "block",
    });
    expect(new Roll("(d6 [check]) ? (d6 [branch]) : (1)").description).toEqual({
      text: "check",
      style: "block",
    });
  });

  test("finds the first description under groups, unary, parentheses, and functions", () => {
    const describedPool = new Roll("d6 [ember]").expression;
    const expressions = [
      ["group", astGroup([describedPool])],
      ["unary", negate(describedPool)],
      ["parentheses", paren(describedPool)],
      ["function", fn("abs", describedPool)],
    ] as const;

    for (const [, expression] of expressions) {
      expect(new Roll(expression).description).toEqual({
        text: "ember",
        style: "block",
      });
    }
  });

  test("a group description takes precedence over a nested description", () => {
    const describedPool = new Roll("d6 [inner]").expression;
    const expression = astGroup([describedPool], { description: "outer" });

    expect(new Roll(expression).description).toEqual({
      text: "outer",
      style: "inline",
    });
  });

  test("an imported roll re-rolls its expression, with the settings given", () => {
    const settings = new RollSettings({
      engine: { name: "mersenne", seed: 5 },
    });
    const imported = Roll.import(new Roll("4d6kh3").export(), settings);
    const rerolled = imported.reroll();

    expect(rerolled.expression).toEqual(imported.expression);
    expect(rerolled.notation).toBe("4d6kh3");
    expect(rerolled.result).not.toBe(imported.result);
  });
});

describe("RollHistory", () => {
  test("collects rolls", () => {
    const history = new RollHistory();

    history.add(roll1(2), roll1(3.5));

    expect(history).toHaveLength(2);
    expect(history.total).toBe(5.5);
    expect([...history].map(({ total }) => total)).toEqual([2, 3.5]);

    history.clear();

    expect(history.rolls).toEqual([]);
  });
});

test("namespaces are exported", () => {
  expect(modifiers.ModifierRegistry).toBeDefined();
  expect(errors.NotationError).toBe(NotationError);
  expect(dice.percentileDie.notation).toBe("%");
});

test.each([
  "math",
  "serialization",
  "createRollContext",
  "DEFAULT_ROLL_LIMITS",
  "NumberGenerator",
])("the internal %s is not exported", (name) => {
  expect(index).not.toHaveProperty(name);
});

test.each([
  "resolveDie",
  "rollDie",
  "dieMin",
  "dieMax",
  "dieAverage",
  "faceCount",
  "dieNotation",
])("the internal die helper %s is not exported", (name) => {
  expect(dice).not.toHaveProperty(name);
});

test("NotImplementedError is not exported", () => {
  expect(errors).not.toHaveProperty("NotImplementedError");
});

function rollData(value: number): RollData {
  return {
    type: "roll",
    version: 1,
    notation: "1d6",
    result: number(value),
    total: Math.round(value * 100) / 100,
    minTotal: 1,
    maxTotal: 6,
    averageTotal: 3.5,
  };
}

function roll1(value: number): Roll {
  return Roll.fromJSON(rollData(value));
}
