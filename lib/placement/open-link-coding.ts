import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

function problem(
  id: string,
  title: string,
  difficulty: ProgrammingProblem['difficulty'],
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
    statement,
    inputFormat,
    outputFormat,
    sampleInput,
    sampleOutput,
    testCases: [
      { input: sampleInput, expectedOutput: sampleOutput, explanation: 'Sample case' },
      ...hidden,
    ],
  };
}

/** Five stdin/stdout problems, easy to hard. The same cases grade C, Python, Java, and JavaScript. */
export const OPEN_LINK_CODING_PROBLEMS: ProgrammingProblem[] = [
  problem(
    'open-sum-two',
    'Sum of two numbers',
    'Easy',
    'Read two integers and print their sum.',
    'One line with two integers A and B.',
    'Print A + B.',
    '2 3',
    '5',
    [
      { input: '10 25', expectedOutput: '35' },
      { input: '-4 9', expectedOutput: '5' },
      { input: '0 0', expectedOutput: '0' },
    ],
  ),
  problem(
    'open-max-list',
    'Largest value',
    'Easy',
    'Read n integers and print the largest value.',
    'First line: n. Second line: n integers.',
    'Print the maximum integer.',
    '5\n4 9 1 7 3',
    '9',
    [
      { input: '1\n-8', expectedOutput: '-8' },
      { input: '4\n2 2 2 2', expectedOutput: '2' },
      { input: '6\n-3 -1 -9 -2 -7 -4', expectedOutput: '-1' },
    ],
  ),
  problem(
    'open-reverse-text',
    'Reverse the text',
    'Medium',
    'Read one line of text and print it reversed. Keep spaces.',
    'One line of text.',
    'The same characters in reverse order.',
    'exam',
    'maxe',
    [
      { input: 'a b', expectedOutput: 'b a' },
      { input: 'Level', expectedOutput: 'leveL' },
      { input: 'RCE 2026', expectedOutput: '6202 ECR' },
    ],
  ),
  problem(
    'open-second-largest',
    'Second largest distinct value',
    'Medium',
    'Read n integers and print the second largest distinct value. If it does not exist, print NONE.',
    'First line: n. Second line: n integers.',
    'Print the second largest distinct integer, or NONE.',
    '5\n4 9 1 9 7',
    '7',
    [
      { input: '3\n5 5 5', expectedOutput: 'NONE' },
      { input: '2\n-1 -3', expectedOutput: '-3' },
      { input: '6\n8 1 8 3 6 2', expectedOutput: '6' },
    ],
  ),
  problem(
    'open-lis-length',
    'Longest increasing run',
    'Hard',
    'Read n integers and print the length of the longest strictly increasing subsequence.',
    'First line: n. Second line: n integers.',
    'Print one integer: the subsequence length.',
    '6\n3 1 2 1 8 5',
    '3',
    [
      { input: '1\n7', expectedOutput: '1' },
      { input: '5\n5 4 3 2 1', expectedOutput: '1' },
      { input: '8\n10 9 2 5 3 7 101 18', expectedOutput: '4' },
    ],
  ),
];
