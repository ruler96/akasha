const LATIN_1_FIRST_CODE = 0xc0;
const LATIN_1_LAST_CODE = 0xff;
const MULTIPLICATION_SIGN_CODE = 0xd7;
const DIVISION_SIGN_CODE = 0xf7;
const ASCII_LETTER_PATTERN = /^[A-Za-z]$/;
const DECOMPOSED_LETTER_LENGTH = 2;
const DOUBLE_SPACE = '  ';
const SINGLE_SPACE = ' ';
const SPACE_COLLAPSE_PASSES = 4;

const ACCENTED_LETTER_PAIRS: [string, string][] = Array.from({ length: LATIN_1_LAST_CODE - LATIN_1_FIRST_CODE + 1 }, (_, offset) =>
  String.fromCharCode(LATIN_1_FIRST_CODE + offset),
)
  .filter((letter) => ![MULTIPLICATION_SIGN_CODE, DIVISION_SIGN_CODE].includes(letter.charCodeAt(0)))
  .map((letter): [string, string] => [letter, letter.normalize('NFD')])
  .filter(([, decomposed]) => decomposed.length === DECOMPOSED_LETTER_LENGTH && ASCII_LETTER_PATTERN.test(decomposed.charAt(0)))
  .map(([letter, decomposed]): [string, string] => [letter, decomposed.charAt(0).toLowerCase()]);

export function foldedNameSql({ column }: { column: string }): string {
  const accentsRemoved = ACCENTED_LETTER_PAIRS.reduce(
    (expression, [letter, plain]) => `replace(${expression}, '${letter}', '${plain}')`,
    column,
  );
  const spacesCollapsed = Array.from({ length: SPACE_COLLAPSE_PASSES }).reduce<string>(
    (expression) => `replace(${expression}, '${DOUBLE_SPACE}', '${SINGLE_SPACE}')`,
    accentsRemoved,
  );
  return `trim(lower(${spacesCollapsed}))`;
}
