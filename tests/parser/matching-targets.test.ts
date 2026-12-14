import { ast, modifiers } from "../../src/index.js";
import type { results } from "../../src/index.js";
import type { TargetRule } from "../../src/ast/nodes.js";
import { createTarget } from "../../src/ast/factory.js";
import { NotationError } from "../../src/errors/NotationError.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { evaluate, evaluatePool, parser } from "../modifiers/helpers.js";

describe("matching target notation and validation", () => {
  test.each([
    "4d10>=6=10:2#2",
    "6d10=10#2",
    "6d10=10:2#2",
    "2d10=10:11#2",
    "2d10=10:9007199254740991#2",
    "2d10>=6f=1:9007199254740991#",
    "6d10>=6:2#3",
    "6d10>=6f=1:2#2",
    "6d10>=6f=1#2",
    "6d10>=6=10:2#2=10:3#3",
    "{-2.5, -2.5}>=-2.5:2#2",
    "2d10=10#9007199254740991",
    '2d10=10#2 "pair"',
    "6d10>=6#",
    "6d10>=6=10:2#",
    "6d10>=6f=1#",
    "6d10>=6f=1:2#",
    "6d10>=6=10:2#cs#",
    "2d10!#2=10#2",
    "6d10!#>=6#",
  ])("round-trips %s", (notation) => {
    const node = parser.parse(notation);

    expect(ast.nodeToNotation(node)).toBe(notation);
    expect(parser.parse(ast.nodeToNotation(node))).toEqual(node);
  });

  test("builds success and failure rules with optional weights and canonical notation", () => {
    const target = ast.target([
      { kind: "success", comparePoint: ast.compare(">=", 6) },
      {
        kind: "success",
        comparePoint: ast.compare("=", 10),
        amount: 2,
        matchSize: "any",
      },
      { kind: "failure", comparePoint: ast.compare("=", 1), matchSize: 3 },
    ]);
    const node = ast.pool(6, 10, { modifiers: [target] });

    expect(
      target.rules.map(({ amount, matchSize }) => [amount, matchSize]),
    ).toEqual([
      [undefined, undefined],
      [2, "any"],
      [undefined, 3],
    ]);
    expect(target.rules[0]).not.toHaveProperty("matchSize");
    expect(ast.nodeToNotation(node)).toBe("6d10>=6=10:2#f=1#3");
    expect(parser.parse("6d10>=6=10:02#f=1#03")).toEqual(node);
    expect(evaluatePool(node, { rolls: [1, 10, 1, 10, 1, 7] }).value).toBe(2);
  });

  test.each([
    "2d10=10#0",
    "2d10=10#1",
    "2d10=10#2.5",
    "2d10=10#2.0",
    "2d10=10#Infinity",
    "2d10=10#NaN",
    "2d10=10#any",
    "2d10=10##",
    "2d10=10#9007199254740992",
    "2d10=10#2:3",
    "2d10=10#2#3",
    "2d10=10:2:3#2",
    "2d10=10:9007199254740992#2",
    "2d10>=6f=1:9007199254740992#2",
    "2d10#2",
    "2d10!m=10#2",
    "2d10r=1#2:2",
    "2d10u#2",
    "2d10kh1#2",
    "6d10#",
    "6d10!m#",
    "6d10r##",
    "6d10u#",
    "6d10kh1#",
    "6d10dl1#",
  ])("rejects invalid notation %s", (notation) => {
    expect(() => parser.parse(notation)).toThrow(NotationError);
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
  ])(
    "rejects an invalid size %p in builders, direct ASTs, and handler calls",
    (matchSize) => {
      const rule: TargetRule = {
        kind: "success",
        comparePoint: ast.compare("=", 10),
        matchSize: matchSize as number,
      };
      const modifier = {
        type: "modifier",
        name: "target",
        rules: [rule],
      } as const;
      const registry = new modifiers.ModifierRegistry();
      const custom = jest.fn(() => []);
      registry.register({ ...modifiers.targetHandler, apply: custom });

      expect(() => ast.target([rule])).toThrow(ValidationError);
      expect(() => createTarget([rule])).toThrow(ValidationError);
      const node = ast.pool(2, 10, { modifiers: [modifier] });
      expect(() => evaluatePool(node, { rolls: [10, 10] })).toThrow(
        ValidationError,
      );
      expect(() => evaluatePool(node, { modifiers: registry })).toThrow(
        ValidationError,
      );
      expect(custom).not.toHaveBeenCalled();
      expect(() =>
        modifiers.targetHandler.apply([], {
          modifier,
          ctx: createRollContext(),
        }),
      ).toThrow(ValidationError);
    },
  );

  test.each<[string, ast.MatchSize]>([
    ["#2", 2],
    ["#", "any"],
  ])(
    "passes %s and the source index to a custom handler",
    (suffix, matchSize) => {
      const registry = new modifiers.ModifierRegistry();
      const apply = jest.fn(
        (
          _items: readonly results.ScoredItem[],
          _input: modifiers.ModifierInput<ast.TargetNode>,
        ) => [],
      );
      registry.register({ ...modifiers.targetHandler, apply });

      evaluatePool(`2d10min5=10${suffix}`, {
        rolls: [10, 10],
        modifiers: registry,
      });

      expect(apply.mock.calls[0][1]).toMatchObject({
        modifierIndex: 1,
        modifier: {
          rules: [
            {
              kind: "success",
              comparePoint: { operator: "=", value: 10 },
              matchSize,
            },
          ],
        },
      });
    },
  );

  test.each([
    "#0",
    "#1",
    "#2.5",
    "#2.0",
    "#9007199254740992",
    "#any",
    "#Infinity",
    "#NaN",
    "##",
    "#2#3",
    "#2:3",
  ])("rejects malformed failure target suffix %s", (suffix) =>
    expect(() => parser.parse(`6d10>=6f=1${suffix}`)).toThrow(NotationError),
  );

  test.each<[string, ast.BinaryOperator, string, number]>([
    ["6d10>=6#-2", "-", "6d10>=6#", 1],
    ["6d10>=6#+2", "+", "6d10>=6#", 5],
    ["6d10>=6f=1#-2", "-", "6d10>=6f=1#", -1],
  ])(
    "parses and evaluates %s as arithmetic",
    (notation, operator, prefix, total) => {
      const node = parser.parse(notation);
      expect(node).toEqual(ast.binary(operator, parser.parse(prefix), 2));
      expect(parser.parse(ast.nodeToNotation(node))).toEqual(node);
      expect(evaluate(node, { rolls: [10, 10, 10, 3, 1, 1] }).value).toBe(
        total,
      );
    },
  );
});
