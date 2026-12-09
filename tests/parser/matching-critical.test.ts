import {
  createCriticalFailure,
  createCriticalSuccess,
} from "../../src/ast/factory.js";
import { NotationError } from "../../src/errors/NotationError.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { ast, modifiers } from "../../src/index.js";
import { evaluate, evaluatePool, parser } from "../modifiers/helpers.js";

describe("critical matching notation", () => {
  test.each([
    "6d10cs#2",
    "6d10cf#2",
    "6d10cs=10#2",
    "6d10cf<=2#3",
    "6d10cs#2cf#2",
    "6d10>=6=10:2#2cs=10#2",
    "6d10kh3cs=10#2sd",
    "6d10cf#9007199254740991",
    "6d10cs#2kh3>=6",
    "6d10cs#2!=10",
    "6d10cf#2!m=10",
    "(6d10cs#2)=10",
    "6d10cs=10cf",
  ])("round-trips %s", (notation) => {
    const node = parser.parse(notation);

    expect(ast.nodeToNotation(node)).toBe(notation);
    expect(parser.parse(ast.nodeToNotation(node))).toEqual(node);
  });

  test.each([
    [
      "cs",
      ast.criticalSuccess,
      createCriticalSuccess,
      modifiers.criticalSuccessHandler,
    ],
    [
      "cf",
      ast.criticalFailure,
      createCriticalFailure,
      modifiers.criticalFailureHandler,
    ],
  ] as const)(
    "%s constructs and validates an optional match size",
    (token, build, create, handler) => {
      const comparePoint = ast.compare("=", 7);
      expect(build(comparePoint, 3)).toEqual(create(comparePoint, 3));
      expect(build(comparePoint, 3)).toHaveProperty("matchSize", 3);
      expect(build(comparePoint)).not.toHaveProperty("matchSize");
      expect(create()).not.toHaveProperty("matchSize");
      expect(build(undefined, 2)).not.toHaveProperty("comparePoint");
      const node = ast.pool(6, 10, { modifiers: [build(undefined, 2)] });
      expect(parser.parse(`6d10${token}#02`)).toEqual(node);
      expect(ast.nodeToNotation(node)).toBe(`6d10${token}#2`);

      for (const suffix of [
        "#",
        "#0",
        "#1",
        "#-2",
        "#2.5",
        "#2.0",
        "#NaN",
        "#Infinity",
        "#-Infinity",
        "#9007199254740992",
        "#2#3",
        "#2=10",
        "#2>=8",
        "#2:3",
        "=10:2#2",
      ]) {
        expect(() => parser.parse(`6d10${token}${suffix}`)).toThrow(
          NotationError,
        );
      }

      const registry = new modifiers.ModifierRegistry();
      const apply = jest.fn(() => []);
      registry.register({
        name: handler.name,
        order: handler.order,
        appliesTo: handler.appliesTo,
        apply,
      });
      evaluatePool(node, { modifiers: registry });
      expect(apply).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({
          modifierIndex: 0,
          modifier: build(undefined, 2),
        }),
      );
      apply.mockClear();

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
        null,
        true,
        {},
      ]) {
        const invalid = matchSize as number;
        const modifier = { ...build(), matchSize: invalid };
        const unchecked = ast.pool(2, 10, { modifiers: [modifier] });
        expect(() => build(undefined, invalid)).toThrow(ValidationError);
        expect(() => create(undefined, invalid)).toThrow(ValidationError);
        expect(() => evaluatePool(unchecked)).toThrow(ValidationError);
        expect(() => evaluatePool(unchecked, { modifiers: registry })).toThrow(
          ValidationError,
        );
        // The discriminants are paired by the parameterized cases above.
        const direct: modifiers.ModifierHandler<
          ast.CriticalSuccessNode | ast.CriticalFailureNode
        > = handler;
        expect(() =>
          direct.apply([], { modifier, ctx: createRollContext() }),
        ).toThrow(ValidationError);
      }
      expect(apply).not.toHaveBeenCalled();
      expect(() => evaluate(`{2d10}${token}#2`)).toThrow(
        /can't be used on a group/,
      );
    },
  );
});
