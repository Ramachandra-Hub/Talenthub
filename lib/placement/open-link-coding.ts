import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

function problem(
  id: string,
  title: string,
  difficulty: ProgrammingProblem['difficulty'],
  marks: number,
  statement: string,
  inputFormat: string,
  outputFormat: string,
  sampleInput: string,
  sampleOutput: string,
  hidden: { input: string; expectedOutput: string }[],
): ProgrammingProblem {
  return {
    id,
    title,
    difficulty,
    marks,
    statement,
    inputFormat,
    outputFormat,
    sampleInput,
    sampleOutput,
    testCases: [{ input: sampleInput, expectedOutput: sampleOutput, explanation: 'Sample case' }, ...hidden],
  };
}

const LANGUAGE_NOTE =
  'Write a complete program that reads the input and prints the output exactly as specified. You may use C, Java, or Python.';

/**
 * Eight Technical Bits programs for the open-link paper.
 * C++ and DBMS questions are excluded.
 * Easy 5 × 3, Moderate 15 × 3, Difficult 20 × 2 = 100.
 * Full marks only when every test case passes.
 */
export const OPEN_LINK_CODING_PROBLEMS: ProgrammingProblem[] = [
  problem(
    'tb-easy-reverse-array',
    'Easy · Reverse an Array',
    'Easy',
    5,
    `Write a program to reverse an array in place, without using a second array.\n\n${LANGUAGE_NOTE}`,
    'First line: n. Second line: n integers.',
    'Print the reversed array on one line, values separated by spaces.',
    '5\n1 2 3 4 5',
    '5 4 3 2 1',
    [
      { input: '1\n9', expectedOutput: '9' },
      { input: '4\n-1 0 8 3', expectedOutput: '3 8 0 -1' },
      { input: '6\n2 2 2 2 2 2', expectedOutput: '2 2 2 2 2 2' },
    ],
  ),
  problem(
    'tb-easy-fibonacci',
    'Easy · Fibonacci Series',
    'Easy',
    5,
    `Write a program to print the first n terms of the Fibonacci series, starting from 0.\n\n${LANGUAGE_NOTE}`,
    'One integer n (n ≥ 1).',
    'Print the first n Fibonacci numbers, separated by spaces.',
    '8',
    '0 1 1 2 3 5 8 13',
    [
      { input: '1', expectedOutput: '0' },
      { input: '2', expectedOutput: '0 1' },
      { input: '5', expectedOutput: '0 1 1 2 3' },
    ],
  ),
  problem(
    'tb-easy-odd-even',
    'Easy · Odd or Even without the Modulus Operator',
    'Easy',
    5,
    `Write a program to check whether an integer is odd or even using a bitwise operator.\n\n${LANGUAGE_NOTE}`,
    'One integer.',
    'Print Odd or Even.',
    '27',
    'Odd',
    [
      { input: '0', expectedOutput: 'Even' },
      { input: '14', expectedOutput: 'Even' },
      { input: '-3', expectedOutput: 'Odd' },
    ],
  ),
  problem(
    'tb-medium-second-largest',
    'Moderate · Second Largest Element',
    'Medium',
    15,
    `Write a program to find the second largest distinct element of an array in a single pass without sorting. Print "Not available" if it does not exist.\n\n${LANGUAGE_NOTE}`,
    'First line: n. Second line: n integers.',
    'Print the second largest distinct integer, or Not available.',
    '7\n12 35 1 10 34 1 35',
    '34',
    [
      { input: '3\n5 5 5', expectedOutput: 'Not available' },
      { input: '2\n-1 -3', expectedOutput: '-3' },
      { input: '5\n8 1 8 3 6', expectedOutput: '6' },
    ],
  ),
  problem(
    'tb-medium-next-greater',
    'Moderate · Next Greater Element',
    'Medium',
    15,
    `For each element of an array, print the first greater element to its right, or -1 if there is none. The solution must run in O(n) time using a stack.\n\n${LANGUAGE_NOTE}`,
    'One line of integers.',
    'Print the next greater element for each value, separated by spaces.',
    '4 5 2 25 7 8',
    '5 25 25 -1 8 -1',
    [
      { input: '1 2 3 4', expectedOutput: '2 3 4 -1' },
      { input: '4 3 2 1', expectedOutput: '-1 -1 -1 -1' },
      { input: '2 1 2 4 3', expectedOutput: '4 2 4 -1 -1' },
    ],
  ),
  problem(
    'tb-medium-spiral',
    'Moderate · Spiral Traversal',
    'Medium',
    15,
    `Write a program to read an m × n matrix and print its elements in clockwise spiral order, starting from the top-left element.\n\n${LANGUAGE_NOTE}`,
    'First line: m n. Next m lines: n integers each.',
    'Print the spiral order on one line, values separated by spaces.',
    '4 5\n1 2 3 4 5\n6 7 8 9 10\n11 12 13 14 15\n16 17 18 19 20',
    '1 2 3 4 5 10 15 20 19 18 17 16 11 6 7 8 9 14 13 12',
    [
      { input: '1 1\n7', expectedOutput: '7' },
      { input: '2 3\n1 2 3\n4 5 6', expectedOutput: '1 2 3 6 5 4' },
      { input: '3 3\n1 2 3\n4 5 6\n7 8 9', expectedOutput: '1 2 3 6 9 8 7 4 5' },
    ],
  ),
  problem(
    'tb-hard-edit-distance',
    'Difficult · Edit Distance',
    'Hard',
    20,
    `Write a program to find the minimum number of insertions, deletions and replacements needed to convert one string into another, using dynamic programming.\n\n${LANGUAGE_NOTE}`,
    'First line: the source string. Second line: the target string.',
    'Print one integer: the edit distance.',
    'kitten\nsitting',
    '3',
    [
      { input: 'a\na', expectedOutput: '0' },
      { input: 'horse\nros', expectedOutput: '3' },
      { input: 'flaw\nlawn', expectedOutput: '2' },
    ],
  ),
  problem(
    'tb-hard-next-permutation',
    'Difficult · Next Greater Number with the Same Digits',
    'Hard',
    20,
    `Write a program that reads a positive integer and prints the smallest integer greater than it that uses exactly the same digits. Print "Not possible" if no such number exists (for example, 4321).\n\n${LANGUAGE_NOTE}`,
    'One positive integer.',
    'Print the next greater number with the same digits, or Not possible.',
    '534976',
    '536479',
    [
      { input: '4321', expectedOutput: 'Not possible' },
      { input: '218765', expectedOutput: '251678' },
      { input: '12', expectedOutput: '21' },
    ],
  ),
];
