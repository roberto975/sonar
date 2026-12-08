/**
 * Sonar — comment quality filter (board request 07/12/2026, item 5). PURE.
 *
 * The SAME function runs in the evaluation form (live, under each field,
 * and gating the submit button) and in the server's submit
 * (src/lib/evaluations/submit.ts): a comment that passes on screen passes
 * on the server. Restrictive by decision: a filled comment that fails any
 * check blocks the submit until it is fixed. Empty comments are not checked
 * here (whether a comment is required is a separate rule).
 *
 * PRIVACY: rejected text is never recorded — not in logs, not in the audit
 * trail, not in the database. The server answers "invalid" with a generic
 * message and writes nothing; nothing here logs.
 *
 * Checks, in order (the first failing one is reported):
 *   - too_short: fewer than MIN_LENGTH characters;
 *   - repeated_character: the same character 5+ times in a row ("kkkkk");
 *   - repeated_pattern: the text is a short unit repeated ("abcabcabc"), or
 *     one word is most of the words ("bom bom bom bom");
 *   - keyboard_mash: a run of keyboard-adjacent keys ("asdf", "qwer"), or a
 *     4+ letter word without vowels — unless written in capitals, so
 *     acronyms like "CRM" or "KPI" pass;
 *   - low_diversity: too few distinct letters and digits;
 *   - low_complexity: Lempel-Ziv (LZ76) complexity too low for its length,
 *     i.e. the text compresses like a repetition;
 *   - duplicate (checkComments only): the same text as another comment of
 *     the same evaluation, after normalization.
 * Thresholds were calibrated against real Portuguese feedback and the
 * patterns above (src/lib/evaluations/comment-quality.test.ts).
 */

export const MIN_COMMENT_LENGTH = 20;

const MAX_SAME_CHAR_RUN = 4;
const MIN_DISTINCT_CHARS = 7;
// Calibrated (comment-quality.test.ts): real Portuguese feedback scores
// 2.9–3.5 at any length from 20 to 600 characters; a phrase repeated three
// times scores 1.3–1.6, a short unit repeated well below 1.
const MIN_NORMALIZED_COMPLEXITY = 2.2;
const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const KEYBOARD_RUN = 4;
const VOWELS = /[aeiouy]/;

export type CommentIssue =
  | "too_short"
  | "repeated_character"
  | "repeated_pattern"
  | "keyboard_mash"
  | "low_diversity"
  | "low_complexity"
  | "duplicate";

export const COMMENT_ISSUE_MESSAGES: Record<CommentIssue, string> = {
  too_short: `Escreva pelo menos ${MIN_COMMENT_LENGTH} caracteres: um comportamento que você observou e o efeito dele.`,
  repeated_character:
    "Há uma letra ou símbolo repetido em sequência. Escreva o comentário com palavras.",
  repeated_pattern:
    "O texto repete o mesmo trecho. Descreva um comportamento que você observou.",
  keyboard_mash:
    "Há uma sequência de letras que não forma palavra. Revise o texto (siglas em maiúsculas são aceitas).",
  low_diversity:
    "O texto parece não ter palavras de verdade. Descreva um comportamento que você observou.",
  low_complexity:
    "O texto é repetitivo demais. Descreva um comportamento que você observou.",
  duplicate:
    "Este comentário é igual ao de outra pergunta. Escreva algo específico para esta pergunta.",
};

/** Lowercase, no accents, single spaces: the form every check reads. */
export function normalizeComment(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** The first issue of one comment, or null when it passes. */
export function checkComment(text: string): CommentIssue | null {
  const normalized = normalizeComment(text);
  if (normalized.length < MIN_COMMENT_LENGTH) return "too_short";
  if (hasLongSameCharRun(normalized)) return "repeated_character";
  if (isRepeatedPattern(normalized)) return "repeated_pattern";
  if (hasKeyboardMash(text, normalized)) return "keyboard_mash";
  if (distinctChars(normalized) < MIN_DISTINCT_CHARS) return "low_diversity";
  if (normalizedComplexity(normalized) < MIN_NORMALIZED_COMPLEXITY) {
    return "low_complexity";
  }
  return null;
}

/**
 * Every filled comment of one evaluation, by key (the question id): its own
 * issue, or "duplicate" when another comment has the same normalized text
 * (the first one keeps its own verdict, the repeats are flagged).
 */
export function checkComments(
  comments: { key: string; text: string }[],
): Map<string, CommentIssue> {
  const issues = new Map<string, CommentIssue>();
  const seen = new Set<string>();
  for (const { key, text } of comments) {
    if (text.trim() === "") continue;
    const own = checkComment(text);
    if (own) {
      issues.set(key, own);
      continue;
    }
    const fingerprint = normalizeComment(text).replace(/[^a-z0-9 ]/g, "");
    if (seen.has(fingerprint)) issues.set(key, "duplicate");
    seen.add(fingerprint);
  }
  return issues;
}

function hasLongSameCharRun(text: string): boolean {
  let run = 1;
  for (let i = 1; i < text.length; i++) {
    run = text[i] === text[i - 1] && text[i] !== " " ? run + 1 : 1;
    if (run > MAX_SAME_CHAR_RUN) return true;
  }
  return false;
}

function isRepeatedPattern(text: string): boolean {
  const compact = text.replace(/[^a-z0-9]/g, "");
  if (/^(.{1,12}?)\1{2,}.{0,12}$/.test(compact)) return true;
  const words = text.split(" ").filter((w) => w.length >= 2);
  if (words.length < 3) return false;
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  return Math.max(...counts.values()) / words.length > 0.5;
}

function hasKeyboardMash(original: string, normalized: string): boolean {
  const letters = normalized.replace(/[^a-z]/g, " ");
  for (const row of KEYBOARD_ROWS) {
    const reversed = [...row].reverse().join("");
    for (let i = 0; i + KEYBOARD_RUN <= row.length; i++) {
      if (
        letters.includes(row.slice(i, i + KEYBOARD_RUN)) ||
        letters.includes(reversed.slice(i, i + KEYBOARD_RUN))
      ) {
        return true;
      }
    }
  }
  // A 4+ letter word with no vowel is not Portuguese — unless it is written
  // in capitals (an acronym: CRM, KPI, SLA).
  const words = original.normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^A-Za-z]+/);
  return words.some(
    (w) => w.length >= 4 && w !== w.toUpperCase() && !VOWELS.test(w.toLowerCase()),
  );
}

function distinctChars(text: string): number {
  return new Set(text.replace(/[^a-z0-9]/g, "")).size;
}

/**
 * LZ76 complexity (Kaspar & Schuster 1987): the number of new phrases met
 * scanning left to right, normalized by n / log2(n), the order expected for
 * a random sequence. Natural text scores well above repetitions of a short
 * unit, which reuse the same phrases.
 */
export function normalizedComplexity(text: string): number {
  const n = text.length;
  if (n < 2) return 1;
  return lz76(text) / (n / Math.log2(n));
}

function lz76(s: string): number {
  const n = s.length;
  let complexity = 1;
  let prefixEnd = 1; // the next phrase starts here
  let match = 0; // candidate start inside the seen prefix
  let length = 1; // current match length
  let longest = 1;
  while (prefixEnd + length <= n) {
    if (s[match + length - 1] === s[prefixEnd + length - 1]) {
      length += 1;
      continue;
    }
    longest = Math.max(longest, length);
    match += 1;
    if (match === prefixEnd) {
      complexity += 1;
      prefixEnd += longest;
      match = 0;
      length = 1;
      longest = 1;
    } else {
      length = 1;
    }
  }
  return prefixEnd < n ? complexity + 1 : complexity;
}
