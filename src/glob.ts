// Return the next pattern position after matching one character, or -1.
function matchOne(pattern: string[], start: number, char: string): number {
  const token = pattern[start];
  if (token === '?') return start + 1;
  if (token === '\\' && start + 1 < pattern.length) {
    return pattern[start + 1] === char ? start + 2 : -1;
  }
  if (token === '[') {
    let i = start + 1;
    const negate = pattern[i] === '!' || pattern[i] === '^';
    if (negate) i++;
    const first = i;
    const read = () => {
      if (pattern[i] === '\\' && i + 1 < pattern.length) i++;
      return pattern[i++].codePointAt(0)!;
    };
    const value = char.codePointAt(0)!;
    let hit = false;
    while (i < pattern.length) {
      // A closing bracket is literal in the first position, as in []a].
      if (i > first && pattern[i] === ']') return hit !== negate ? i + 1 : -1;
      const low = read();
      let high = low;
      if (pattern[i] === '-' && i + 1 < pattern.length && pattern[i + 1] !== ']') {
        i++;
        high = read();
      }
      if (low <= value && value <= high) hit = true;
    }
    // An unclosed bracket matches a literal '['.
  }
  return token === char ? start + 1 : -1;
}

export function matchesGlob(name: string, pattern: string): boolean {
  if (name.includes('/')) return false;
  if (name.startsWith('.') && !pattern.startsWith('.') && !pattern.startsWith('\\.')) return false;

  return matchPattern(name, Array.from(pattern));
}

function matchPattern(name: string, glob: string[]): boolean {
  const chars = Array.from(name);
  let i = 0, j = 0, star = -1, retry = 0;
  while (i < chars.length) {
    if (glob[j] === '*') {
      star = j++;
      retry = i;
      continue;
    }
    const next = matchOne(glob, j, chars[i]);
    if (next >= 0) {
      j = next;
      i++;
    } else if (star >= 0) {
      // Only the latest star needs to expand. Never enumerate combinations.
      j = star + 1;
      i = ++retry;
    } else {
      return false;
    }
  }
  while (glob[j] === '*') j++;
  return j === glob.length;
}

export type MatchMode = 'text' | 'glob' | 'regex';

// Search and views use the browser's hidden-file filter and fold case. Copy
// and Move keep matchesGlob's stricter case and explicit-dot rules.
export function nameMatcher(mode: MatchMode, pattern: string): (name: string) => boolean {
  if (!pattern) return () => true;
  if (mode === 'regex') {
    try {
      const expression = new RegExp(pattern, 'iu');
      return name => expression.test(name);
    } catch {
      throw new Error('Invalid regular expression. Check the brackets, parentheses and backslashes.');
    }
  }
  const folded = pattern.toLowerCase();
  if (mode === 'text') return name => name.toLowerCase().includes(folded);
  // Recursive searches already visit each subfolder, including the starting folder.
  const glob = Array.from(folded.replace(/^\*\*\//, ''));
  return name => matchPattern(name.toLowerCase(), glob);
}

export function searchMatcher(query: string, regex = false): (name: string) => boolean {
  const pattern = query.trim();
  if (!pattern) return () => false;
  return nameMatcher(regex ? 'regex' : /[*?\[\\]/.test(pattern) ? 'glob' : 'text', pattern);
}
