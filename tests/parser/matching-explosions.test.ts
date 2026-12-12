import { ast } from "../../src/index.js";
import { NotationError } from "../../src/errors/NotationError.js";
import { evaluate, parser } from "../modifiers/helpers.js";

test.each([
  "6d6!#2",
  "6d6!#3",
  "6d6!#",
  "6d6!>=1#2",
  "6d6!>=4#",
  "6d6!2#2",
  "6d6!:2=6#2",
  "6d6!!#2",
  "6d6!p#",
  "6d6!!p2:3>=4#",
  "6d6!>=4#>=4",
  "6d6!#>=4",
  "6d6!#2>=4",
  "6d6!#-2",
  "6d6!#2+3",
  "(6d6!#)>=8",
  "6d6!#cs#2dh1sa",
  '6d6!# "Exploding multiples"',
  "6d6!<>4#",
  "6d6!!!=4#2",
  "6d6!2!=4#2",
  "6d6!p!=4#2",
  "6d6!#2!m=6",
])("round-trips %s", (notation) => {
  const node = parser.parse(notation);
  expect(ast.nodeToNotation(node)).toBe(notation);
  expect(parser.parse(ast.nodeToNotation(node))).toEqual(node);
});

test("builds the matching modifier and subsequent grammar structures", () => {
  const matching = ast.explode({ matchSize: "any" });
  const pool = ast.pool(6, 6, { modifiers: [matching] });
  expect(parser.parse("6d6!#>=4")).toEqual(
    ast.pool(6, 6, {
      modifiers: [matching, ast.target(ast.compare(">=", 4))],
    }),
  );
  expect(parser.parse("(6d6!#)>=8")).toEqual(
    ast.comparison(">=", ast.paren(pool), 8),
  );
  expect(parser.parse("6d6!#-2")).toEqual(ast.binary("-", pool, 2));
  expect(evaluate("6d6!#-2", { rolls: [6, 6, 1, 2, 3, 4, 3, 4] }).value).toBe(
    27,
  );
  expect(parser.parse("6d6!!p2:3>=4#")).toEqual(
    ast.pool(6, 6, {
      modifiers: [
        {
          type: "modifier",
          name: "explode",
          compound: true,
          penetrate: true,
          limit: 2,
          amount: 3,
          comparePoint: { operator: ">=", value: 4 },
          matchSize: "any",
        },
      ],
    }),
  );
  const canonical = parser.parse("6d6!#02");
  expect(canonical).toEqual(
    ast.pool(6, 6, { modifiers: [ast.explode({ matchSize: 2 })] }),
  );
  expect(ast.nodeToNotation(canonical)).toBe("6d6!#2");
  const notEqual = ast.pool(6, 6, {
    modifiers: [
      ast.explode({ comparePoint: ast.compare("!=", 4), matchSize: 2 }),
    ],
  });
  expect(ast.nodeToNotation(notEqual)).toBe("6d6!<>4#2");
  expect(parser.parse(ast.nodeToNotation(notEqual))).toEqual(
    ast.pool(6, 6, {
      modifiers: [
        ast.explode({ comparePoint: ast.compare("<>", 4), matchSize: 2 }),
      ],
    }),
  );
});

test.each([
  "!#0",
  "!#1",
  "!#2.5",
  "!#2.0",
  "!#any",
  "!#Infinity",
  "!#NaN",
  "!#9007199254740992",
  "!#2#3",
  "!#2:3",
  "!0#2",
  "!:0#2",
  "!1.5#2",
  "!01#2",
  "!:2.0#",
  "!m#2",
  "r#2#2",
  "u#",
  "kh2#",
  "dl1#2",
  "sd#",
  "min2#2",
])("rejects 6d6%s", (suffix) => {
  expect(() => parser.parse(`6d6${suffix}`)).toThrow(NotationError);
});

test.each(["#", "#2"])("rejects group matching explosions (%s)", (size) => {
  expect(() => evaluate(`{2d6}!${size}`)).toThrow(/can't be used on a group/);
});
