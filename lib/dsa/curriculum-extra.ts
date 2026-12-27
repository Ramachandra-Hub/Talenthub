import type { CodingLanguageId } from '@/lib/coding/languages';
import type { DsaDifficulty, DsaTestCase, StarterCodeMap } from '@/lib/dsa/types';
import { DEFAULT_DSA_CONFIG } from '@/lib/dsa/types';

type SeedProblem = {
  slug: string;
  title: string;
  statement: string;
  constraints: string;
  inputFormat: string;
  outputFormat: string;
  topicSlug: string;
  conceptSlug: string;
  difficulty: DsaDifficulty;
  expectedComplexity: string;
  examples: Array<{ input: string; output: string }>;
  testCases: DsaTestCase[];
  languages: CodingLanguageId[];
  starter: StarterCodeMap;
};

type SeedMcq = {
  slug: string;
  topicSlug: string;
  conceptSlug: string;
  problemSlug?: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  difficulty: DsaDifficulty;
};

const starter: StarterCodeMap = {
  java: `import java.util.*;
public class Main {
  public static void main(String[] args) {
    Scanner sc = new Scanner(System.in);
    // TODO
    sc.close();
  }
}`,
  python: `# Read input from stdin and print the answer
# TODO
`,
};

function p(
  slug: string,
  title: string,
  statement: string,
  topicSlug: string,
  conceptSlug: string,
  difficulty: DsaDifficulty,
  exampleIn: string,
  exampleOut: string,
  hidden: Array<[string, string]>,
): SeedProblem {
  return {
    slug,
    title,
    statement,
    constraints: '1 ≤ N ≤ 10^5 unless noted',
    inputFormat: 'See statement.',
    outputFormat: 'See statement.',
    topicSlug,
    conceptSlug,
    difficulty,
    expectedComplexity: 'O(n)',
    examples: [{ input: exampleIn, output: exampleOut }],
    testCases: [
      { input: exampleIn, expectedOutput: exampleOut },
      ...hidden.map(([input, expectedOutput]) => ({ input, expectedOutput, hidden: true as const })),
    ],
    languages: [...DEFAULT_DSA_CONFIG.supportedLanguages],
    starter,
  };
}

function m(
  slug: string,
  topicSlug: string,
  conceptSlug: string,
  questionText: string,
  optionA: string,
  optionB: string,
  optionC: string,
  optionD: string,
  correctAnswer: 'A' | 'B' | 'C' | 'D',
  difficulty: DsaDifficulty,
): SeedMcq {
  return {
    slug,
    topicSlug,
    conceptSlug,
    questionText,
    optionA,
    optionB,
    optionC,
    optionD,
    correctAnswer,
    explanation: '',
    difficulty,
  };
}

export const extraDsaProblems: SeedProblem[] = [
  p('min-in-array', 'Minimum in an array', 'Given N integers, print the minimum.', 'arrays', 'linear-scan', 'easy', '4\n4 1 9 2', '1', [['1\n7', '7'], ['3\n-2 -8 -1', '-8']]),
  p('sum-array', 'Sum of array', 'Print the sum of N integers.', 'arrays', 'linear-scan', 'easy', '3\n1 2 3', '6', [['1\n0', '0'], ['2\n-1 5', '4']]),
  p('count-even', 'Count evens', 'Count how many of N integers are even.', 'arrays', 'linear-scan', 'easy', '5\n1 2 3 4 6', '3', [['3\n1 3 5', '0'], ['2\n8 8', '2']]),
  p('running-sum', 'Running sum', 'Print prefix sums of the array, space-separated.', 'arrays', 'prefix', 'medium', '4\n1 2 3 4', '1 3 6 10', [['1\n5', '5'], ['3\n-1 1 0', '-1 0 0']]),
  p('move-zeros-count', 'Count zeros', 'Print how many zeros are in the array.', 'arrays', 'linear-scan', 'easy', '6\n0 1 0 2 0 3', '3', [['3\n1 2 3', '0'], ['1\n0', '1']]),
  p('missing-positive', 'Missing 1 to N', 'Array has N-1 numbers from 1..N. Print the missing one. Line 1: N. Line 2: N-1 integers.', 'arrays', 'hashing', 'medium', '5\n1 2 4 5', '3', [['3\n1 3', '2'], ['4\n4 1 2', '3']]),
  p('max-product-pair', 'Max adjacent product', 'Print the maximum product of two adjacent elements.', 'arrays', 'linear-scan', 'medium', '4\n1 3 2 5', '10', [['2\n-3 -4', '12'], ['3\n0 9 1', '9']]),
  p('rotate-left-print', 'Left rotate by 1', 'Print the array rotated left by one, space-separated.', 'arrays', 'rotation', 'medium', '5\n1 2 3 4 5', '2 3 4 5 1', [['1\n9', '9'], ['3\n7 8 9', '8 9 7']]),
  p('freq-of-max', 'Frequency of maximum', 'Print how many times the maximum value appears.', 'arrays', 'linear-scan', 'medium', '6\n2 5 5 1 5 3', '3', [['3\n1 1 1', '3'], ['2\n9 8', '1']]),
  p('alternating-sum', 'Alternating sum', 'Print a1 - a2 + a3 - a4 + ...', 'arrays', 'linear-scan', 'advanced', '4\n10 1 2 3', '8', [['1\n5', '5'], ['3\n1 1 1', '1']]),
  p('count-chars', 'String length', 'Print the length of the given string (no spaces).', 'strings', 'linear-scan', 'easy', 'candy', '5', [['a', '1'], ['zzzz', '4']]),
  p('count-char-a', 'Count letter a', 'Count lowercase a in the string.', 'strings', 'linear-scan', 'easy', 'banana', '3', [['xyz', '0'], ['aa', '2']]),
  p('toggle-case-first', 'First char code', 'Print the ASCII code of the first character.', 'strings', 'indexing', 'easy', 'Hello', '72', [['a', '97'], ['Z', '90']]),
  p('is-all-digits', 'All digits?', 'Print YES if every character is a digit, else NO.', 'strings', 'validation', 'medium', '12345', 'YES', [['12a', 'NO'], ['0', 'YES']]),
  p('remove-vowels-count', 'Count consonants', 'Count letters that are not aeiou (lowercase input).', 'strings', 'vowels', 'medium', 'hello', '3', [['aei', '0'], ['rhythm', '6']]),
  p('double-string-prefix', 'First two chars', 'Print the first two characters. If length 1, print it twice.', 'strings', 'slicing', 'medium', 'crush', 'cr', [['x', 'xx'], ['ab', 'ab']]),
  p('last-char', 'Last character', 'Print the last character of the string.', 'strings', 'indexing', 'easy', 'jelly', 'y', [['q', 'q'], ['ab', 'b']]),
  p('equal-strings', 'Equal strings', 'Two lines of strings. Print YES if equal, else NO.', 'strings', 'compare', 'medium', 'fun\nfun', 'YES', [['a\nb', 'NO'], ['zz\nzz', 'YES']]),
  p('count-spaces-none', 'No spaces length already', 'Print YES if the string contains no space, else NO.', 'strings', 'scan', 'easy', 'lollipop', 'YES', [['a b', 'NO'], ['x', 'YES']]),
  p('longest-run-ones-dummy', 'Count letter s', 'Count s in the lowercase string.', 'strings', 'linear-scan', 'easy', 'success', '3', [['nope', '0'], ['sss', '3']]),
  p('find-max-index', 'Index of maximum (1-based)', 'Print the smallest 1-based index of the maximum value.', 'searching', 'linear-search', 'easy', '5\n1 8 3 8 2', '2', [['1\n4', '1'], ['3\n9 9 1', '1']]),
  p('count-target', 'Count target', 'Line 1: N T. Line 2: N integers. Count occurrences of T.', 'searching', 'linear-search', 'easy', '5 3\n1 3 3 2 3', '3', [['4 9\n1 2 3 4', '0'], ['2 7\n7 7', '2']]),
  p('exists-target', 'Exists in array', 'Line 1: N T. Line 2: N integers. Print YES if T exists else NO.', 'searching', 'linear-search', 'easy', '4 5\n1 5 8 2', 'YES', [['3 9\n1 2 3', 'NO'], ['1 4\n4', 'YES']]),
  p('last-occurrence', 'Last occurrence (1-based)', 'Sorted array. Print last 1-based index of T, or -1.', 'searching', 'binary-search', 'medium', '6 2\n1 2 2 2 4 5', '4', [['3 9\n1 2 3', '-1'], ['4 1\n1 1 1 2', '3']]),
  p('count-less', 'Count strictly less than T', 'Line 1: N T. Line 2: N integers. Count values < T.', 'searching', 'linear-search', 'medium', '5 4\n1 4 2 8 3', '3', [['3 0\n1 2 3', '0'], ['2 10\n10 9', '1']]),
  p('peak-index', 'Peak index 1-based', 'Unimodal-ish array. Print index of the maximum (1-based, first max).', 'searching', 'scan', 'medium', '5\n1 3 7 4 2', '3', [['1\n5', '1'], ['4\n2 2 2 1', '1']]),
  p('search-insert', 'Insert position 1-based', 'Sorted unique array. Print 1-based position where T is or should be inserted.', 'searching', 'binary-search', 'advanced', '4 5\n1 3 6 8', '3', [['3 0\n1 2 3', '1'], ['3 9\n1 2 3', '4']]),
  p('sqrt-floor-tiny', 'Integer square root', 'Print floor(sqrt(N)) for N on one line (0 ≤ N ≤ 10^6).', 'searching', 'binary-search', 'advanced', '10', '3', [['1', '1'], ['0', '0']]),
  p('min-of-two-arrays-dummy', 'Second min in array', 'Print the second smallest distinct value, or -1 if none.', 'searching', 'scan', 'medium', '5\n4 1 3 1 2', '2', [['3\n5 5 5', '-1'], ['4\n9 8 7 8', '8']]),
  p('find-pair-diff', 'Any equal neighbours?', 'Print YES if any two adjacent values are equal, else NO.', 'searching', 'scan', 'easy', '5\n1 2 2 4 5', 'YES', [['3\n1 2 3', 'NO'], ['2\n7 7', 'YES']]),
  p('sort-desc-print', 'Sort descending', 'Print N integers sorted descending, space-separated.', 'sorting', 'sorting', 'easy', '4\n3 1 4 2', '4 3 2 1', [['1\n9', '9'], ['3\n5 5 1', '5 5 1']]),
  p('sort-asc-print', 'Sort ascending extra', 'Print N integers sorted ascending, space-separated.', 'sorting', 'sorting', 'easy', '5\n5 4 3 2 1', '1 2 3 4 5', [['2\n0 0', '0 0'], ['3\n-1 2 -3', '-3 -1 2']]),
  p('kth-smallest', 'Kth smallest', 'Line 1: N K. Line 2: N integers. Print the Kth smallest (1-based).', 'sorting', 'selection', 'medium', '5 2\n5 1 4 2 3', '2', [['3 1\n9 8 7', '7'], ['4 4\n1 1 1 2', '2']]),
  p('median-odd', 'Median of odd N', 'N is odd. Print the median after sorting.', 'sorting', 'median', 'medium', '5\n5 1 4 2 3', '3', [['1\n8', '8'], ['3\n9 0 1', '1']]),
  p('count-inversions-lite', 'Count adjacent inversions', 'Count pairs i,i+1 with a[i] > a[i+1].', 'sorting', 'inversions', 'medium', '5\n1 4 3 2 5', '2', [['3\n3 2 1', '2'], ['2\n1 2', '0']]),
  p('unique-sorted', 'Unique sorted', 'Print unique values sorted, space-separated.', 'sorting', 'unique', 'medium', '6\n3 1 3 2 1 2', '1 2 3', [['1\n4', '4'], ['4\n5 5 5 5', '5']]),
  p('check-strict-inc', 'Strictly increasing?', 'Print YES if strictly increasing, else NO.', 'sorting', 'sorted-check', 'easy', '4\n1 2 4 9', 'YES', [['3\n1 2 2', 'NO'], ['2\n5 4', 'NO']]),
  p('sort-by-abs-dummy', 'Min after sort', 'Print the smallest value (same as min).', 'sorting', 'min', 'easy', '4\n9 2 7 2', '2', [['1\n-3', '-3'], ['3\n0 4 -1', '-1']]),
  p('gap-after-sort', 'Max consecutive gap', 'After sorting, print max difference between adjacent values (N≥2).', 'sorting', 'gap', 'advanced', '4\n1 10 4 2', '6', [['2\n3 8', '5'], ['3\n1 2 3', '1']]),
  p('is-permutation', 'Is 1..N permutation?', 'Print YES if the array is a permutation of 1..N.', 'sorting', 'permutation', 'advanced', '4\n2 1 4 3', 'YES', [['3\n1 2 2', 'NO'], ['1\n1', 'YES']]),
];

export const extraDsaMcqs: SeedMcq[] = [
  m('arr-q1', 'arrays', 'linear-scan', 'An array of n items is stored in:', 'Non-contiguous nodes only', 'Contiguous memory (typically)', 'A hash map always', 'A stack always', 'B', 'easy'),
  m('arr-q2', 'arrays', 'indexing', 'Valid 0-based indices for length n are:', '1 to n', '0 to n-1', '0 to n', '-1 to n', 'B', 'easy'),
  m('arr-q3', 'arrays', 'linear-scan', 'Accessing a[i] in a plain array is typically:', 'O(n)', 'O(1)', 'O(log n)', 'O(n^2)', 'B', 'easy'),
  m('arr-q4', 'arrays', 'two-pointers', 'Two pointers on an array usually move:', 'Randomly', 'From ends or in one pass', 'Only backwards', 'In O(n!) jumps', 'B', 'medium'),
  m('arr-q5', 'arrays', 'prefix', 'A prefix-sum array helps answer range sums in:', 'O(n) after O(n) build', 'O(1) after O(n) build', 'O(n^2) always', 'O(log log n) with no build', 'B', 'medium'),
  m('arr-q6', 'arrays', 'hashing', 'A hash set is useful in arrays when you need:', 'Sorted order always', 'Fast membership tests', 'O(1) worst-case guaranteed always', 'Binary search tree rotations', 'B', 'medium'),
  m('arr-q7', 'arrays', 'kadane', 'Kadane resets the running sum when it becomes:', 'Positive', 'Negative (for the standard variant)', 'Equal to n', 'Zero only on even days', 'B', 'advanced'),
  m('arr-q8', 'arrays', 'rotation', 'Left rotate by 1 sends index 0 to:', 'Stay', 'The end', 'Index 2', 'Delete it', 'B', 'medium'),
  m('arr-q9', 'arrays', 'linear-scan', 'Finding both min and max in one scan is:', 'Impossible', 'O(n)', 'O(n log n) required', 'O(1)', 'B', 'easy'),
  m('arr-q10', 'arrays', 'hashing', 'Missing number in 1..N with n-1 values can use:', 'XOR or sum', 'Only bubble sort', 'DFS', 'Dijkstra', 'A', 'medium'),
  m('arr-q11', 'arrays', 'linear-scan', 'Empty subarray sum is sometimes taken as 0. If all values are negative, Kadane still returns:', 'Always 0 in every textbook', 'The largest element if empty is not allowed', 'n', 'Infinity', 'B', 'advanced'),
  m('arr-q12', 'arrays', 'prefix', 'prefix[i] usually means sum of:', 'a[i] only', 'a[0]..a[i]', 'a[i]..a[n-1]', 'max(a)', 'B', 'medium'),
  m('arr-q13', 'arrays', 'two-pointers', 'In-place reverse extra memory is:', 'O(n)', 'O(1)', 'O(n^2)', 'O(log n) stack required', 'B', 'easy'),
  m('arr-q14', 'arrays', 'linear-scan', 'Counting evens needs you to:', 'Sort first', 'Check a[i] % 2', 'Use binary search', 'Build a heap', 'B', 'easy'),
  m('arr-q15', 'arrays', 'kadane', 'Maximum subarray is a:', 'Not necessarily contiguous set', 'Contiguous segment', 'Permutation', 'Tree path', 'B', 'advanced'),
  m('arr-q16', 'arrays', 'rotation', 'After n left rotations of length n you get:', 'Reversed array', 'Original array', 'Sorted array', 'Empty array', 'B', 'medium'),
  m('arr-q17', 'arrays', 'hashing', 'Pair-sum with hash set extra space is typically:', 'O(1)', 'O(n)', 'O(n^2)', 'O(n!)', 'B', 'medium'),
  m('arr-q18', 'arrays', 'linear-scan', 'Second largest distinct needs:', 'At least two different values', 'Sorted unique only', 'A graph', 'O(1) without reading data', 'A', 'medium'),
  m('arr-q19', 'arrays', 'prefix', 'Range sum [L,R] from prefix is prefix[R]-prefix[L-1] (1-based). This is:', 'Wrong always', 'O(1) after prefixes exist', 'O(n log n)', 'Needs sorting', 'B', 'advanced'),
  m('arr-q20', 'arrays', 'linear-scan', 'Worst-case to confirm a value is absent in unsorted array:', 'O(1)', 'O(n)', 'O(log n)', 'O(n^2) required', 'B', 'easy'),
  m('str-q1', 'strings', 'two-pointers', 'Palindrome check compares:', 'Vowels only', 'Mirrored positions', 'Sorted letters only', 'ASCII sum only', 'B', 'easy'),
  m('str-q2', 'strings', 'linear-scan', 'Length of a string of n chars is:', 'O(n) to compute if stored as raw chars without cached length', 'Always O(n^2)', 'O(1) in most languages if length is stored', 'Impossible', 'C', 'easy'),
  m('str-q3', 'strings', 'vowels', 'English vowels typically counted as:', 'aeiou (sometimes y)', 'bcdfg', '0-9', 'spaces', 'A', 'easy'),
  m('str-q4', 'strings', 'anagram', 'Anagrams have:', 'Same characters with same frequencies', 'Same reverse only', 'Same length only', 'Same vowels only', 'A', 'medium'),
  m('str-q5', 'strings', 'hashing', 'First unique char can use:', 'Frequency map then scan', 'Binary search on unsorted', 'Dijkstra', 'BFS on graph', 'A', 'medium'),
  m('str-q6', 'strings', 'two-pointers', 'Reversing a string in place swaps:', 'Random pairs', 'i with n-1-i', 'Only vowels', 'Adjacent only once', 'B', 'easy'),
  m('str-q7', 'strings', 'indexing', 'Last character index in 0-based string of length n is:', 'n', 'n-1', 'n+1', '0 always', 'B', 'easy'),
  m('str-q8', 'strings', 'compare', 'String equality is:', 'Reference only in every language', 'Content comparison of characters', 'Always O(1)', 'Based on vowels', 'B', 'medium'),
  m('str-q9', 'strings', 'validation', 'A digit character is typically:', '0-9', 'a-z', 'punctuation only', 'space', 'A', 'easy'),
  m('str-q10', 'strings', 'linear-scan', 'Counting a letter needs:', 'One pass usually', 'Sorting required', 'Stack required', 'Tree required', 'A', 'easy'),
  m('str-q11', 'strings', 'slicing', 'First two characters of "ab" are:', 'aa', 'ab', 'ba', 'bb', 'B', 'easy'),
  m('str-q12', 'strings', 'anagram', 'Sort-both-strings anagram check is:', 'O(n log n)', 'O(1)', 'O(n^3)', 'O(n!)', 'A', 'medium'),
  m('str-q13', 'strings', 'two-pointers', 'Odd-length palindrome center is:', 'Two centers required', 'The middle character', 'Always invalid', 'Must be even', 'B', 'medium'),
  m('str-q14', 'strings', 'vowels', 'y is:', 'Always a vowel', 'Sometimes treated as vowel', 'A digit', 'Whitespace', 'B', 'medium'),
  m('str-q15', 'strings', 'hashing', 'Unicode vs ASCII: for these labs we mostly assume:', 'Simple ASCII/lowercase', 'Need GPU', 'Need graphs', 'Need floating FFT', 'A', 'easy'),
  m('str-q16', 'strings', 'linear-scan', 'Empty string length is:', '1', '0', '-1', 'Infinity', 'B', 'easy'),
  m('str-q17', 'strings', 'compare', 'Case-sensitive "A" vs "a" are:', 'Equal', 'Not equal', 'Digits', 'Palindromes always', 'B', 'medium'),
  m('str-q18', 'strings', 'two-pointers', 'Space complexity of two-pointer palindrome check is:', 'O(n)', 'O(1) extra', 'O(n log n)', 'O(n^2)', 'B', 'advanced'),
  m('str-q19', 'strings', 'anagram', 'If lengths differ, strings:', 'Can still be anagrams', 'Cannot be anagrams', 'Are palindromes', 'Are sorted', 'B', 'medium'),
  m('str-q20', 'strings', 'indexing', 'charAt(0) on empty string is:', 'Safe always', 'An error / invalid', 'Always " "', 'Always "0"', 'B', 'advanced'),
  m('srch-q1', 'searching', 'linear-search', 'Linear search worst case is:', 'O(1)', 'O(n)', 'O(log n)', 'O(n log n)', 'B', 'easy'),
  m('srch-q2', 'searching', 'binary-search', 'Binary search requires:', 'A hash map', 'Sorted order (usually)', 'A graph', 'Random order', 'B', 'easy'),
  m('srch-q3', 'searching', 'binary-search', 'Binary search typical complexity:', 'O(n)', 'O(log n)', 'O(n^2)', 'O(1) always', 'B', 'easy'),
  m('srch-q4', 'searching', 'binary-search', 'If the target is absent, binary search:', 'Loops forever', 'Returns not-found', 'Sorts again', 'Uses DFS', 'B', 'medium'),
  m('srch-q5', 'searching', 'boundary', 'First occurrence search must:', 'Stop at any hit', 'Keep going left while equal', 'Only check middle once', 'Use stack', 'B', 'advanced'),
  m('srch-q6', 'searching', 'linear-search', 'Unsorted array + one query: binary search is:', 'Always correct', 'Incorrect unless sorted', 'O(1)', 'Required', 'B', 'medium'),
  m('srch-q7', 'searching', 'binary-search', 'Integer sqrt via binary search searches:', 'The array of factors', 'The numeric range 0..N', 'A linked list', 'A heap', 'B', 'advanced'),
  m('srch-q8', 'searching', 'linear-search', 'Counting a target is:', 'Membership plus a counter', 'Binary search on unsorted', 'O(1) always', 'Graph coloring', 'A', 'easy'),
  m('srch-q9', 'searching', 'sorted-check', 'If array is not sorted, binary search may:', 'Miss a present value', 'Always work', 'Run in O(1)', 'Sort automatically', 'A', 'medium'),
  m('srch-q10', 'searching', 'boundary', 'Insert position is the first index with a[i] >= T in a sorted unique array. This is:', 'Upper bound idea', 'Lower bound idea', 'DFS', 'Kadane', 'B', 'advanced'),
  m('srch-q11', 'searching', 'linear-search', 'Best-case linear search (first element) is:', 'O(n)', 'O(1)', 'O(log n)', 'O(n^2)', 'B', 'easy'),
  m('srch-q12', 'searching', 'binary-search', 'Overflow-safe mid is often:', '(L+R)/2', 'L + (R-L)/2', 'L*R', 'R-L', 'B', 'advanced'),
  m('srch-q13', 'searching', 'linear-search', 'Last occurrence in unsorted array:', 'Must scan all equals', 'Binary search always', 'O(1)', 'Need a tree', 'A', 'medium'),
  m('srch-q14', 'searching', 'peak', 'A peak is a position >= neighbours. Finding a peak can use:', 'Divide and conquer / binary idea', 'Only n^3', 'Only hashing', 'Only DFS on trees', 'A', 'medium'),
  m('srch-q15', 'searching', 'binary-search', 'On a strictly increasing array, target uniqueness is:', 'At most one index', 'Always two indices', 'Never present', 'Always index 0', 'A', 'easy'),
  m('srch-q16', 'searching', 'linear-search', 'YES/NO existence is:', 'Any match', 'Need two matches', 'Need sorted unique', 'Need heap', 'A', 'easy'),
  m('srch-q17', 'searching', 'boundary', 'Predicate binary search (true/false array) finds:', 'A transition index', 'A random index', 'Always n', 'Always 0', 'A', 'advanced'),
  m('srch-q18', 'searching', 'sorted-check', 'isSorted check is:', 'O(n)', 'O(1)', 'O(n log n) required', 'O(n^2) required', 'A', 'easy'),
  m('srch-q19', 'searching', 'binary-search', 'T smaller than all elements: insert pos is:', 'n+1 (1-based) / end', 'Middle', 'Random', 'n/2', 'A', 'medium'),
  m('srch-q20', 'searching', 'linear-search', 'Multiple queries on unsorted data: preprocessing sort then binary search is:', 'Never useful', 'Useful if queries >> n', 'Illegal', 'O(1) build', 'B', 'medium'),
  m('sort-q1', 'sorting', 'sorting', 'Bubble sort worst case is:', 'O(n log n)', 'O(n^2)', 'O(n)', 'O(1)', 'B', 'easy'),
  m('sort-q2', 'sorting', 'sorting', 'Merge sort extra memory is typically:', 'O(1)', 'O(n)', 'O(n^2)', 'O(log log n) only', 'B', 'medium'),
  m('sort-q3', 'sorting', 'stable', 'A stable sort keeps:', 'Relative order of equal keys', 'The array reversed', 'Only max at front', 'Hashes', 'A', 'medium'),
  m('sort-q4', 'sorting', 'sorted-check', 'Adjacent inversions mean:', 'a[i] > a[i+1]', 'a[i] < a[i+1]', 'a[i] == 0', 'a[i] unique', 'A', 'easy'),
  m('sort-q5', 'sorting', 'selection', 'Kth smallest after full sort is at index:', 'k-1 (0-based)', '0 always', 'n-1 always', 'k+1', 'A', 'medium'),
  m('sort-q6', 'sorting', 'median', 'Median of odd n after sort is index:', '(n-1)/2', '0', 'n', 'n/4', 'A', 'medium'),
  m('sort-q7', 'sorting', 'unique', 'Unique after sort is done by:', 'Skipping equal neighbours', 'DFS', 'Kadane', 'Binary exponentiation', 'A', 'easy'),
  m('sort-q8', 'sorting', 'permutation', '1..N permutation contains:', 'Each of 1..N once', 'Duplicates of 1', 'Only evens', 'Negatives required', 'A', 'advanced'),
  m('sort-q9', 'sorting', 'gap', 'Max gap after sort is max of:', 'adjacent differences', 'a[0]*a[n-1]', 'n', 'hash collisions', 'A', 'advanced'),
  m('sort-q10', 'sorting', 'sorting', 'In-place heap sort typical extra space:', 'O(n)', 'O(1)', 'O(n^2)', 'O(n log n) extra array required', 'B', 'advanced'),
  m('sort-q11', 'sorting', 'sorted-check', 'Strict increase forbids:', 'Equals', 'Smaller next', 'Any numbers', 'Sorting', 'A', 'easy'),
  m('sort-q12', 'sorting', 'sorting', 'Comparison sorts cannot beat:', 'O(n log n) worst-case in general', 'O(n^3)', 'O(1)', 'O(n!) lower bound only', 'A', 'advanced'),
  m('sort-q13', 'sorting', 'merge', 'Merging two sorted arrays of n and m is:', 'O(n+m)', 'O(nm)', 'O(n log m) required', 'O(1)', 'A', 'medium'),
  m('sort-q14', 'sorting', 'sorting', 'Already sorted array + insertion sort is:', 'O(n)', 'O(n^2) always', 'O(n log n) always', 'O(1)', 'A', 'medium'),
  m('sort-q15', 'sorting', 'min', 'Min element after sort is at:', 'Index 0 if ascending', 'Always last', 'Middle', 'Random', 'A', 'easy'),
  m('sort-q16', 'sorting', 'stable', 'Counting sort is:', 'Comparison-based always', 'Often stable and O(n+k)', 'O(n log n) only', 'Unstable always', 'B', 'advanced'),
  m('sort-q17', 'sorting', 'selection', 'Quickselect average for kth is:', 'O(n)', 'O(n^2) average', 'O(1)', 'O(n!)', 'A', 'advanced'),
  m('sort-q18', 'sorting', 'inversions', 'A reversed array of n distinct has inversions:', 'n', 'n(n-1)/2', '0', 'n log n', 'B', 'medium'),
  m('sort-q19', 'sorting', 'sorting', 'Java Arrays.sort for objects is:', 'TimSort-like / stable merge hybrid (typically)', 'Bogosort', 'Sleep sort', 'Always bubble', 'A', 'medium'),
  m('sort-q20', 'sorting', 'sorted-check', 'One pass can detect unsorted if:', 'Any adjacent inversion exists', 'You skip all pairs', 'You only check a[0]', 'You hash', 'A', 'easy'),
];
