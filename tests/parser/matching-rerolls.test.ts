import { ast } from "../../src/index.js";
import { createReRoll } from "../../src/ast/factory.js";
import { NotationError } from "../../src/errors/NotationError.js";
import { evaluate, parser } from "../modifiers/helpers.js";

test.each([
  "6d6r#2",
  "6d6r#3",
  "6d6r#",
  "6d6r>=1#2",
  "6d6r>=1#",
  "6d6r>=4#3",
  "6d6ro#2",
  "6d6ro>=1#",
  "6d6r2#2",
  "6d6r:2#2",
  "6d6ro:2>=4#",
  "6d6r2:3>=4#",
  "6d6r#2>=4",
  "6d6r#cs=6#2",
  "6d6ro#kh3",
  "6d6r#2+4",
  "6d6r#-2",
  "(6d6r#)>=8",
  '6d6r#2 "Matching re-rolls"',
  "2d10r=1#2",
  "6d10r#",
])("round-trips %s", (notation) => {
  const node = parser.parse(notation);
  expect(ast.nodeToNotation(node)).toBe(notation);
  expect(parser.parse(ast.nodeToNotation(node))).toEqual(node);
});

test("distinguishes subsequent comparisons and canonicalizes sizes", () => {
  const matching = ast.reRoll({ matchSize: 2 });
  const pool = ast.pool(6, 6, { modifiers: [matching] });
  expect(parser.parse("6d6r#02")).toEqual(pool);
  expect(ast.nodeToNotation(pool)).toBe("6d6r#2");
  expect(parser.parse("6d6r#2>=4")).toEqual(
    ast.pool(6, 6, { modifiers: [matching, ast.target(ast.compare(">=", 4))] }),
  );
  expect(parser.parse("(6d6r#2)>=8")).toEqual(
    ast.comparison(">=", ast.paren(pool), 8),
  );
  expect(evaluate("2d6r#-2", { rolls: [1, 1, 3, 4] }).value).toBe(5);
  const comparePoint = ast.compare(">=", 4);
  const modifier = ast.reRoll({
    limit: 2,
    amount: 3,
    comparePoint,
    matchSize: "any",
  });
  expect(modifier).toEqual(createReRoll(false, comparePoint, 2, 3, "any"));
  expect(parser.parse("6d6r2:3>=4#")).toEqual(
    ast.pool(6, 6, { modifiers: [modifier] }),
  );
  expect(ast.reRoll()).not.toHaveProperty("matchSize");
  expect(() => ast.reRoll({ once: true, limit: 2, matchSize: 2 })).toThrow(
    /once/,
  );
});

test.each([
  "#0",
  "#1",
  "#2.0",
  "#2.5",
  "#any",
  "#NaN",
  "#Infinity",
  "#9007199254740992",
  "##",
  "#2#3",
  "#2:2",
  ">=4:2#",
  "o2#",
  "o1#",
  "2o#",
  "0#",
  ":0#",
])("rejects r%s", (suffix) => {
  expect(() => parser.parse("6d6r" + suffix)).toThrow(NotationError);
});
test.each(["#", "#2"])("rejects group re-rolls with %s", (suffix) => {
  expect(() => evaluate("{2d6}r" + suffix)).toThrow(/can't be used on a group/);
});
