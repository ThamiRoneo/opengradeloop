import type { ReactNode } from "react";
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

function hasMarkdownMarker(token: string): boolean {
  return /^\*{1,2}|_{1,2}/.test(token) || /\*{1,2}$|_{1,2}$/.test(token);
}

function stripMarkdownEmphasis(token: string): string {
  let out = token;
  if (out.startsWith("**") || out.startsWith("__")) out = out.slice(2);
  else if (out.startsWith("*") || out.startsWith("_")) out = out.slice(1);
  if (out.endsWith("**") || out.endsWith("__")) out = out.slice(0, -2);
  else if (out.endsWith("*") || out.endsWith("_")) out = out.slice(0, -1);
  return out;
}

function hasUndelimitedTrigger(token: string): boolean {
  if (hasMarkdownMarker(token)) return false;
  const core = token.replace(/[,.;:]+$/, "");
  return (
    LATEX_COMMAND_RE.test(token) ||
    token.includes("\\%") ||
    /[\w}\)]\^(\{[^}]*\}|\w)/.test(token) ||
    /[\w}\)]_(\{[^}]*\}|\w)/.test(token) ||
    // Plain fractions such as "3/4" or "3/4x" (anchored so dates stay literal).
    /^\(?\d{1,3}\/\d{1,3}\)?[A-Za-z]?$/.test(core) ||
    // Equations: a standalone "=" or an attached one like "2x=7".
    core === "=" ||
    (core.includes("=") && /[\dA-Za-z]/.test(core.replace(/=/g, "")))
  );
}

function isMathToken(token: string): boolean {
  if (hasMarkdownMarker(token)) return false;
  const core = token.replace(/[,.;:]+$/, "");
  if (!core) return false;
  if (hasUndelimitedTrigger(token)) return true;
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
function normalizeMathForCompare(tex: string): string {
  return tex
    .replace(/\s+/g, "")
    .replace(/\\left|\\right/g, "")
    .replace(/[()]/g, "")
    .toLowerCase();
}

function isEquivalentMath(a: string, b: string): boolean {
  return normalizeMathForCompare(a) === normalizeMathForCompare(b);
}

function dedupeSegments(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const segment of segments) {
    const prev = out[out.length - 1];
    if (segment.type === "math" && prev?.type === "math" && isEquivalentMath(prev.content, segment.content)) {
      continue;
    }
    // Drop whitespace-only text between two identical math segments.
    if (
      segment.type === "math" &&
      prev?.type === "text" &&
      !prev.content.trim() &&
      out.length >= 2
    ) {
      const before = out[out.length - 2];
      if (before.type === "math" && isEquivalentMath(before.content, segment.content)) {
        out.pop();
        continue;
      }
    }
    out.push(segment);
  }
  return out;
}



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

    const prevToken = startIdx > 0 ? tokens[startIdx - 1].token : "";
    const nextToken = endIdx + 1 < tokens.length ? tokens[endIdx + 1].token : "";
    const wouldSplitEmphasis =
      (hasMarkdownMarker(prevToken) && prevToken.match(/\*{1,2}$|_{1,2}$/)) ||
      (hasMarkdownMarker(nextToken) && nextToken.match(/^\*{1,2}|^_{1,2}/));
    if (wouldSplitEmphasis) {
      i++;
      continue;
    }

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

  return dedupeSegments(segments);
}

/** KaTeX leaves `3/4` as a slash; students expect a stacked fraction. */
function normalizeFractions(tex: string): string {
  if (tex.includes("\\frac") || tex.includes("\\dfrac") || tex.includes("\\tfrac")) {
    return tex;
  }
  return tex.replace(
    /(^|[^\d/])(\d{1,3})\s*\/\s*(\d{1,3})(?!\d)/g,
    (_, prefix: string, numerator: string, denominator: string) =>
      `${prefix}\\frac{${numerator}}{${denominator}}`,
  );
}

function renderMath(tex: string, display: boolean): string | null {
  try {
    return katex.renderToString(normalizeFractions(tex), {
      displayMode: display,
      throwOnError: true,
      strict: false,
      trust: false,
    });
  } catch {
    return null;
  }
}

type EmphasisMatch = {
  start: number;
  end: number;
  inner: string;
  kind: "bold" | "italic";
};

function findEmphasis(text: string, from: number): EmphasisMatch | null {
  for (let i = from; i < text.length; i++) {
    const marker = text.startsWith("**", i)
      ? "**"
      : text.startsWith("__", i)
        ? "__"
        : text[i] === "*" || text[i] === "_"
          ? text[i]
          : "";
    if (!marker) continue;

    const isBold = marker.length === 2;
    const prev = i > 0 ? text[i - 1] : "";
    const next = text[i + marker.length] ?? "";
    if (!next) continue;
    let spaceSeparated = false;
    if (!isBold) {
      // Single markers only open at a word boundary, so multiplication
      // such as "2 * 3" and snake_case words stay literal.
      if (/\s/.test(next)) {
        // Allow model-style `* (1, 0) *` coordinate emphasis, but not list markers.
        const nextNonSpace = text.slice(i + marker.length).trimStart()[0] ?? "";
        const looksLikeMathEmphasis = /[($0-9\-−]/.test(nextNonSpace);
        const atLineStart = i === 0 || text[i - 1] === "\n";
        if (!looksLikeMathEmphasis || atLineStart) continue;
        spaceSeparated = true;
      }
      if (prev && !/[\s(\[{"']/.test(prev)) continue;
      if (marker === "_" && prev && /[\w]/.test(prev)) continue;
    } else {
      // Bold markers sometimes arrive as "** text **" from models.
      if (!next.trim() && !text.slice(i + marker.length).trim()) continue;
    }

    const close = text.indexOf(marker, i + marker.length);
    if (close < 0) continue;
    const rawInner = text.slice(i + marker.length, close);
    const inner = rawInner.trim();
    if (!inner) continue;
    if (!isBold) {
      if (inner.includes("\n")) continue;
      // Normal italic needs letters; allow math/coordinate emphasis like (1, 0).
      if (!/[A-Za-z]/.test(inner) && !/[\d()=+\-−×÷]/.test(inner)) continue;
      if (spaceSeparated && !/[\d()=+\-−×÷]/.test(inner)) continue;
    }
    // Avoid spanning giant accidental bold blocks.
    if (isBold && inner.length > 500) continue;
    // Avoid accidental bold spans that swallow steps/list items.
    if (isBold && /(?:\n\s*\d+\.|(?:^|\s)\d+\.\s)/.test(inner) && inner.length > 80) continue;

    return {
      start: i,
      end: close + marker.length,
      inner,
      kind: isBold || spaceSeparated ? "bold" : "italic",
    };
  }
  return null;
}

function normalizeTextSpacing(text: string): string {
  return text
    .replace(/\)(?=(and|or|to|then|but|so)\b)/g, ") ")
    .replace(/\)(?=\()/g, ") ");
}

function stripTutorMetaLines(content: string): string {
  return content
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      const lower = trimmed.toLowerCase();
      if (lower.includes("text-based assistant") && lower.includes("can't draw")) return false;
      if (lower.includes("ascii sketch")) return false;
      if (lower.includes("can't draw an image directly")) return false;
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Render **bold** / *italic* in plain-text segments as real emphasis. */
function formatTextSegment(text: string): ReactNode[] {
  text = normalizeTextSpacing(text);
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  let found = false;
  while (cursor < text.length) {
    const match = findEmphasis(text, cursor);
    if (!match) break;
    found = true;
    if (match.start > cursor) {
      nodes.push(<span key={key++}>{text.slice(cursor, match.start)}</span>);
    }
    const inner = formatTextSegment(match.inner);
    nodes.push(
      match.kind === "bold" ? (
        <strong key={key++} className="font-semibold text-ink">
          {inner}
        </strong>
      ) : (
        <em key={key++}>{inner}</em>
      ),
    );
    cursor = match.end;
  }
  if (cursor < text.length) {
    nodes.push(<span key={key++}>{text.slice(cursor)}</span>);
  }

  // Fallback for model-formatted bold that the structured parser misses.
  if (!found && /\*\*[\s\S]+?\*\*/.test(text)) {
    const parts = text.split(/(\*\*[\s\S]+?\*\*)/g);
    return parts.map((part, i) => {
      const m = part.match(/^\*\*([\s\S]+?)\*\*$/);
      if (m) {
        const inner = m[1].trim();
        const suspicious =
          inner.length > 500 ||
          (/(?:\n\s*\d+\.|(?:^|\s)\d+\.\s)/.test(inner) && inner.length > 80);
        if (!suspicious) {
          return (
            <strong key={i} className="font-semibold text-ink">
              {inner}
            </strong>
          );
        }
      }
      return <span key={i}>{part}</span>;
    });
  }

  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]*$/.test(line.trim());
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes("|") && !/^\s*$/.test(trimmed);
}

function parseTable(lines: string[]): { headers: string[]; rows: string[][] } | null {
  if (lines.length < 2) return null;
  const headerLine = lines[0];
  const sepLine = lines[1];
  if (!isTableRow(headerLine) || !isTableSeparator(sepLine)) return null;
  const splitRow = (line: string) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
  const headers = splitRow(headerLine);
  const rows = lines.slice(2).filter(isTableRow).map(splitRow);
  if (headers.length === 0) return null;
  return { headers, rows };
}


function renderMathNode(segment: { content: string; display: boolean }, key: string | number): ReactNode {
  const html = renderMath(segment.content, segment.display);
  if (!html) {
    return <span key={key}>{formatTextSegment(deLatex(segment.content))}</span>;
  }
  return (
    <span
      key={key}
      className={segment.display ? "my-1 block overflow-x-auto" : undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function hasUnmatchedMarker(text: string, marker: "**" | "__"): boolean {
  const count = text.split(marker).length - 1;
  return count % 2 === 1;
}

function renderInlineContent(content: string, keyPrefix: string): ReactNode[] {
  const segments = parseSegments(content);
  const nodes: ReactNode[] = [];

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (segment.type === "math") {
      nodes.push(renderMathNode(segment, `${keyPrefix}-m-${i}`));
      continue;
    }

    const marker = hasUnmatchedMarker(segment.content, "**")
      ? "**"
      : hasUnmatchedMarker(segment.content, "__")
        ? "__"
        : null;

    // Handle **text $math$ text** split across segments.
    if (marker) {
      const openIdx = segment.content.lastIndexOf(marker);
      const before = segment.content.slice(0, openIdx);
      const afterOpen = segment.content.slice(openIdx + marker.length);
      let closeIdx = -1;
      let closePos = -1;
      for (let j = i + 1; j < segments.length; j++) {
        const next = segments[j];
        if (next.type === "text") {
          const pos = next.content.indexOf(marker);
          if (pos >= 0) {
            closeIdx = j;
            closePos = pos;
            break;
          }
        }
      }

      if (closeIdx >= 0) {
        const closeSeg = segments[closeIdx] as { type: "text"; content: string };
        const innerTextParts = [afterOpen];
        for (let j = i + 1; j < closeIdx; j++) {
          const mid = segments[j];
          innerTextParts.push(mid.type === "text" ? mid.content : mid.content);
        }
        innerTextParts.push(closeSeg.content.slice(0, closePos));
        const innerText = innerTextParts.join("");
        const suspiciousBold =
          marker.length === 2 &&
          (innerText.length > 500 ||
            (/(?:\n\s*\d+\.|(?:^|\s)\d+\.\s)/.test(innerText) && innerText.length > 80));

        if (!suspiciousBold) {
          const innerNodes: ReactNode[] = [];
          if (afterOpen) innerNodes.push(...formatTextSegment(afterOpen));
          for (let j = i + 1; j < closeIdx; j++) {
            const mid = segments[j];
            if (mid.type === "text") innerNodes.push(...formatTextSegment(mid.content));
            else innerNodes.push(renderMathNode(mid, `${keyPrefix}-mm-${j}`));
          }
          const beforeClose = closeSeg.content.slice(0, closePos);
          const afterClose = closeSeg.content.slice(closePos + marker.length);
          if (beforeClose) innerNodes.push(...formatTextSegment(beforeClose));

          if (before) nodes.push(<span key={`${keyPrefix}-b-${i}`}>{formatTextSegment(before)}</span>);
          nodes.push(
            <strong key={`${keyPrefix}-em-${i}`} className="font-semibold text-ink">
              {innerNodes}
            </strong>,
          );
          if (afterClose) {
            nodes.push(<span key={`${keyPrefix}-a-${i}`}>{formatTextSegment(afterClose)}</span>);
          }
          i = closeIdx;
          continue;
        }
      }
    }

    nodes.push(<span key={`${keyPrefix}-t-${i}`}>{formatTextSegment(segment.content)}</span>);
  }

  return nodes;
}

function isBulletLine(line: string): boolean {
  return /^\s*[*-]\s+/.test(line);
}

function isNumberedLine(line: string): boolean {
  return /^\s*\d+\.\s+/.test(line);
}

function cleanBulletText(line: string): string {
  return line.replace(/^\s*[*-]\s+/, "");
}

function cleanNumberedText(line: string): string {
  return line.replace(/^\s*\d+\.\s+/, "");
}

export default function TutorMessage({ content }: { content: string }) {
  const cleaned = stripTutorMetaLines(content);
  const lines = cleaned.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  let textBuffer: string[] = [];

  const flushText = () => {
    if (textBuffer.length === 0) return;
    const chunk = textBuffer.join("\n").trimEnd();
    if (!chunk.trim()) {
      textBuffer = [];
      return;
    }
    blocks.push(
      <div key={`txt-${key++}`} className="whitespace-pre-wrap">
        {renderInlineContent(chunk, `p-${key}`)}
      </div>,
    );
    textBuffer = [];
  };

  while (i < lines.length) {
    const line = lines[i];

    if (isTableRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const tableLines = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && isTableRow(lines[i]) && !isTableSeparator(lines[i])) {
        tableLines.push(lines[i]);
        i++;
      }
      const table = parseTable(tableLines);
      if (table) {
        flushText();
        blocks.push(
          <div key={`tbl-${key++}`} className="my-2 overflow-x-auto">
            <table className="min-w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  {table.headers.map((h, idx) => (
                    <th key={idx} className="border border-line bg-raised px-2 py-1 text-left font-medium text-ink">
                      {renderInlineContent(h, `th-${key}-${idx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {table.headers.map((_, cIdx) => (
                      <td key={cIdx} className="border border-line px-2 py-1 align-top text-muted">
                        {renderInlineContent(row[cIdx] ?? "", `td-${key}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }
    }

    if (isBulletLine(line)) {
      flushText();
      const items: string[] = [];
      while (i < lines.length && isBulletLine(lines[i])) {
        items.push(cleanBulletText(lines[i]));
        i++;
      }
      blocks.push(
        <ul key={`ul-${key++}`} className="my-1 list-disc space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineContent(item, `uli-${key}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (isNumberedLine(line)) {
      flushText();
      const items: string[] = [];
      while (i < lines.length && isNumberedLine(lines[i])) {
        items.push(cleanNumberedText(lines[i]));
        i++;
      }
      blocks.push(
        <ol key={`ol-${key++}`} className="my-1 list-decimal space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineContent(item, `oli-${key}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    textBuffer.push(line);
    i++;
  }

  flushText();
  return <div className="space-y-2">{blocks}</div>;
}
