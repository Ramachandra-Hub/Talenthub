/** Reference Python answers for the eight built-in open-link programs. */
export const OPEN_LINK_SOLUTIONS: Record<string, string> = {
  'tb-easy-reverse-array': `n = int(input())
a = input().split()
i, j = 0, n - 1
while i < j:
    a[i], a[j] = a[j], a[i]
    i += 1
    j -= 1
print(' '.join(a))`,
  'tb-easy-fibonacci': `n = int(input())
a, b = 0, 1
out = []
for _ in range(n):
    out.append(str(a))
    a, b = b, a + b
print(' '.join(out))`,
  'tb-easy-odd-even': `n = int(input())
print('Odd' if n & 1 else 'Even')`,
  'tb-medium-second-largest': `input()
first = second = None
for x in map(int, input().split()):
    if first is None or x > first:
        second, first = first, x
    elif x != first and (second is None or x > second):
        second = x
print('Not available' if second is None else second)`,
  'tb-medium-next-greater': `a = list(map(int, input().split()))
out = [-1] * len(a)
stack = []
for i, x in enumerate(a):
    while stack and a[stack[-1]] < x:
        out[stack.pop()] = x
    stack.append(i)
print(' '.join(map(str, out)))`,
  'tb-medium-spiral': `m, n = map(int, input().split())
g = [input().split() for _ in range(m)]
out = []
while g:
    out += g.pop(0)
    g = [list(r) for r in zip(*g)][::-1]
print(' '.join(out))`,
  'tb-hard-edit-distance': `a = input().strip()
b = input().strip()
d = list(range(len(b) + 1))
for i, x in enumerate(a, 1):
    prev, d[0] = d[0], i
    for j, y in enumerate(b, 1):
        prev, d[j] = d[j], prev if x == y else 1 + min(prev, d[j], d[j - 1])
print(d[-1])`,
  'tb-hard-next-permutation': `d = list(input().strip())
i = len(d) - 2
while i >= 0 and d[i] >= d[i + 1]:
    i -= 1
if i < 0:
    print('Not possible')
else:
    j = len(d) - 1
    while d[j] <= d[i]:
        j -= 1
    d[i], d[j] = d[j], d[i]
    print(''.join(d[:i + 1] + d[i + 1:][::-1]))`,
};
