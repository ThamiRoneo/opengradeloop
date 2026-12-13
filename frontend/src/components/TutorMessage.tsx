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
      segments.push({ type: "text", content: text.slice(index) });
      break;
    }

    if (next.index > index) {
      segments.push({ type: "text", content: text.slice(index, next.index) });
    }

    const contentStart = next.index + next.opener.open.length;
    const closeIndex = text.indexOf(next.opener.close, contentStart);
    if (closeIndex < 0) {
      // A streamed reply can contain an opening delimiter before its closing
      // delimiter arrives. Show the inner text now without the delimiter.
      if (contentStart < text.length) {
        segments.push({ type: "text", content: text.slice(contentStart) });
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
          return <span key={index}>{segment.content}</span>;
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
