import katex from "katex";
import "katex/dist/katex.min.css";

type Segment =
  | { type: "text"; content: string }
  | { type: "math"; content: string; display: boolean };

const OPENERS = [
  { open: "$$", close: "$$", display: true },
  { open: "\\[", close: "\\]", display: true },
  { open: "\\(", close: "\\)", display: false },
  { open: "$", close: "$", display: false },
] as const;

const LATEX_COMMAND_RE =
  /\\(?:d?frac|tfrac|sqrt|times|cdot|div|pm|mp|leq|le|geq|ge|neq|ne|approx|pi|theta|alpha|beta|gamma|delta|lambda|mu|sigma|phi|omega|triangle|angle|circ|infty|rightarrow|leftarrow|Rightarrow|Leftarrow)\b/;

const SYMBOL_COMMANDS: Record<string, string> = {
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  pi: "π",
  theta: "θ",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "Δ",
  lambda: "λ",
  mu: "μ",
  sigma: "σ",
  phi: "φ",
  omega: "ω",
  triangle: "△",
  angle: "∠",
  circ: "°",
  infty: "∞",
  rightarrow: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
};

const SUPERSCRIPTS: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  n: "ⁿ",
  i: "ⁱ",
};

const SUBSCRIPTS: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  a: "ₐ",
  e: "ₑ",
  h: "ₕ",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  l: "ₗ",
  m: "ₘ",
  n: "ₙ",
  o: "ₒ",
  p: "ₚ",
  r: "ᵣ",
  s: "ₛ",
  t: "ₜ",
  u: "ᵤ",
  v: "ᵥ",
  x: "ₓ",
};

function superscript(text: string): string {
  return [...text].map((ch) => SUPERSCRIPTS[ch] ?? `^${ch}`).join("");
}

function subscript(text: string): string {
  return [...text].map((ch) => SUBSCRIPTS[ch] ?? `_${ch}`).join("");
}

function readBalanced(text: string, openIndex: number): [string, number] | null {
  if (text[openIndex] !== "{") return null;
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return [text.slice(openIndex + 1, i), i + 1];
    }
  }
  return null;
}

function skipSpaces(text: string, index: number): number {
  let i = index;
  while (text[i] === " ") i++;
  return i;
}

/** Convert LaTeX fragments KaTeX rejected into readable plain text. */
function deLatex(tex: string): string {
  let result = tex;

  for (let guard = 0; guard < 25; guard++) {
    const match = /\\(?:d|t)?frac/.exec(result);
    if (!match) break;
    const start = match.index;
    const afterCommand = skipSpaces(result, start + match[0].length);
    const numerator = readBalanced(result, afterCommand);
    if (!numerator) {
      result = result.slice(0, start) + result.slice(afterCommand);
      continue;
    }
    const afterNumerator = skipSpaces(result, numerator[1]);
    const denominator = readBalanced(result, afterNumerator);
    const replacement = denominator
      ? `(${deLatex(numerator[0])})/(${deLatex(denominator[0])})`
      : `(${deLatex(numerator[0])})/…`;
    result =
      result.slice(0, start) +
      replacement +
      result.slice(denominator ? denominator[1] : numerator[1]);
  }

  for (let guard = 0; guard < 25; guard++) {
    const match = /\\sqrt/.exec(result);
    if (!match) break;
    let index = skipSpaces(result, match.index + match[0].length);
    let root = "";
    if (result[index] === "[") {
      const close = result.indexOf("]", index);
      if (close < 0) {
        result = result.slice(0, match.index) + result.slice(index);
        continue;
      }
      root = result.slice(index + 1, close);
      index = skipSpaces(result, close + 1);
    }
    const argument = readBalanced(result, index);
    if (!argument) {
      result = result.slice(0, match.index) + result.slice(index);
      continue;
    }
    const replacement = root
      ? `${superscript(root)}√(${deLatex(argument[0])})`
      : `√(${deLatex(argument[0])})`;
    result = result.slice(0, match.index) + replacement + result.slice(argument[1]);
  }

  result = result.replace(
    /\\(times|cdot|div|pm|mp|leq|le|geq|ge|neq|ne|approx|pi|theta|alpha|beta|gamma|delta|lambda|mu|sigma|phi|omega|triangle|angle|circ|infty|rightarrow|leftarrow|Rightarrow|Leftarrow)\b/g,
    (_, cmd: string) => SYMBOL_COMMANDS[cmd] ?? `\\${cmd}`,
  );
  result = result
    .replace(/\\%/g, "%")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\ /g, " ");
  result = result
    .replace(/\^\{([^}]*)\}/g, (_, inner: string) => superscript(inner))
    .replace(/\^(\w)/g, (_, ch: string) => superscript(ch))
    .replace(/_\{([^}]*)\}/g, (_, inner: string) => subscript(inner))
    .replace(/_(\w)/g, (_, ch: string) => subscript(ch));
  result = result.replace(
    /\\(?:d?frac|tfrac|sqrt|times|cdot|div|pm|mp|leq|le|geq|ge|neq|ne|approx|pi|theta|alpha|beta|gamma|delta|lambda|mu|sigma|phi|omega|triangle|angle|circ|infty|rightarrow|leftarrow|Rightarrow|Leftarrow)\b/g,
    "",
  );
  const opens = result.match(/\{/g)?.length ?? 0;
  const closes = result.match(/\}/g)?.length ?? 0;
  if (opens !== closes) result = result.replace(/[{}]/g, "");
  return result;
}

function hasUndelimitedTrigger(token: string): boolean {
  return (
    LATEX_COMMAND_RE.test(token) ||
    token.includes("\\%") ||
    /[\w}\)]\^(\{[^}]*\}|\w)/.test(token) ||
    /[\w}\)]_(\{[^}]*\}|\w)/.test(token)
  );
}

function isMathToken(token: string): boolean {
  const core = token.replace(/[,.;:]+$/, "");
  if (!core) return false;
  if (hasUndelimitedTrigger(core)) return true;
  if (/^[A-Za-z]$/.test(core)) return true;
  if (/\d/.test(core)) return true;
  if (/^[+\-*/=<>()[\]{},%._^|]+$/.test(core)) return true;
  if (/^(sin|cos|tan|log|ln)$/i.test(core)) return true;
  if (/^[A-Za-z]\([^)]*\)$/.test(core)) return true;
  return false;
}

/**
 * The model sometimes emits bare LaTeX without $...$ delimiters
 * (for example `\frac{3}{4}x + 2`). Expand around such triggers to the
 * surrounding math run so it can be typeset instead of shown raw.
 */
function expandUndelimited(text: string): Segment[] {
  const tokens = [...text.matchAll(/\S+/g)].map((match) => ({
    token: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));

  const segments: Segment[] = [];
  let cursor = 0;
  let i = 0;
  while (i < tokens.length) {
    if (!hasUndelimitedTrigger(tokens[i].token)) {
      i++;
      continue;
    }
    let startIdx = i;
    while (startIdx > 0 && isMathToken(tokens[startIdx - 1].token)) startIdx--;
    let endIdx = i;
    while (endIdx + 1 < tokens.length && isMathToken(tokens[endIdx + 1].token)) endIdx++;

    const runStart = tokens[startIdx].start;
    const runEnd = tokens[endIdx].end;
    if (runStart > cursor) {
      segments.push({ type: "text", content: text.slice(cursor, runStart) });
    }
    segments.push({ type: "math", content: text.slice(runStart, runEnd), display: false });
    cursor = runEnd;
    i = endIdx + 1;
  }

  if (cursor < text.length) {
    segments.push({ type: "text", content: text.slice(cursor) });
  }
  return segments.length > 0 ? segments : [{ type: "text", content: text }];
}

function findNextOpener(text: string, start: number) {
  let best: { index: number; opener: (typeof OPENERS)[number] } | null = null;

  for (const opener of OPENERS) {
    const index = text.indexOf(opener.open, start);
    if (index >= 0 && (!best || index < best.index)) {
      best = { index, opener };
    }
  }

  return best;
}

function parseSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let index = 0;

  while (index < text.length) {
    const next = findNextOpener(text, index);
    if (!next) {
      segments.push(...expandUndelimited(text.slice(index)));
      break;
    }

    if (next.index > index) {
      segments.push(...expandUndelimited(text.slice(index, next.index)));
    }

    const contentStart = next.index + next.opener.open.length;
    const closeIndex = text.indexOf(next.opener.close, contentStart);
    if (closeIndex < 0) {
      // A streamed reply can contain an opening delimiter before its closing
      // delimiter arrives. Show the inner text now without the delimiter.
      if (contentStart < text.length) {
        segments.push(...expandUndelimited(text.slice(contentStart)));
      }
      break;
    }

    segments.push({
      type: "math",
      content: text.slice(contentStart, closeIndex),
      display: next.opener.display,
    });
    index = closeIndex + next.opener.close.length;
  }

  return segments;
}

function renderMath(tex: string, display: boolean): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      strict: false,
      trust: false,
    });
  } catch {
    return null;
  }
}

export default function TutorMessage({ content }: { content: string }) {
  const segments = parseSegments(content);

  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === "text") {
          return <span key={index}>{segment.content}</span>;
        }

        const html = renderMath(segment.content, segment.display);
        if (!html) {
          return <span key={index}>{deLatex(segment.content)}</span>;
        }

        return (
          <span
            key={index}
            className={segment.display ? "my-1 block overflow-x-auto" : undefined}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </>
  );
}
