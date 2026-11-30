import { NotationError } from "../../src/errors/NotationError.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { Parser } from "../../src/parser/Parser.js";
import type { SyntaxError } from "../../src/parser/generated/grammar.js";

const parser = new Parser();

describe("parser regression diagnostics", () => {
  // Preserve the original fallback expectations, locations and formatted carets
  // when refactoring shared grammar rules. Targeted diagnostics are covered
  // exhaustively in diagnostics.test.ts.
  test.each([
    ["unterminated slash description", "d6 /* unfinished"],
    ["unterminated bracket description", "d6 [unfinished"],
    ["unterminated description ending in an asterisk", "d6 /* trailing *"],
    ["empty slash description", "d6 /**/"],
    ["empty inline description before CRLF", "d6 //\r\n"],
    ["incomplete negative power", "-2^"],
    ["missing comparison operand", "2<>"],
    ["overlapping comparison operators", "1>==2"],
    ["reversed comparison operators", "1><2"],
    ["missing reference path segment", "$character."],
    ["missing system reference path segment", "$$character..level"],
    ["incomplete conditional false branch", "(2) ? (3) : ("],
    ["unterminated shorthand conditional", "(2) ?:(d6"],
    ["unterminated full conditional", "(2) ? (3) : (4"],
    ["incomplete computed sides", "d(2+"],
    ["incomplete computed quantity and sides", "(2+3)d("],
    ["missing range step endpoint", "d{1:2:}"],
    ["extra range separator", "d{1:2:3:4}"],
    ["incomplete computed keep quantity", "d6kh("],
    ["incomplete signed maximum", "d6max-"],
    ["incomplete critical success comparison", "d6cs>"],
    ["incomplete critical failure comparison", "d6cf<"],
    ["control character", "2+\x01"],
    ["non-printable control character", "2+\x1f"],
    ["zero-width character", "2+\u200b"],
    ["multiline malformed conditional", "(d6) ? (2) : (\r\n4de)"],
  ])("%s retains its diagnostic", (_label, notation) => {
    expect.assertions(2);

    try {
      parser.parse(notation);
    } catch (error) {
      expect(error).toBeInstanceOf(NotationError);
      const diagnostic = error as NotationError;
      const cause = diagnostic.cause as SyntaxError;

      expect({
        message: diagnostic.message,
        location: diagnostic.location,
        causeLocation: cause.location,
        formatted: diagnostic.format(),
      }).toMatchSnapshot();
    }
  });

  test("preserves non-Peggy validation errors", () => {
    // An overflowing comparison value reaches AST validation rather than
    // producing a Peggy syntax error. The original error must be rethrown.
    expect(() => parser.parse(`d6>=${"9".repeat(309)}`)).toThrow(
      ValidationError,
    );
    expect(() => parser.parse(`d6>=${"9".repeat(309)}`)).toThrow(
      "Invalid modifier node",
    );
  });
});
