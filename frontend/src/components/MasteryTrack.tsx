interface Prereq {
  topic_id: string;
  name: string;
  score?: number;
  mastered?: boolean;
}

export interface TrackTopic {
  id: string;
  name: string;
  score: number; // 0..1
  attempts?: number;
  gap?: boolean;
  mastered?: boolean;
  prerequisites?: Prereq[];
  missing_prerequisites?: Prereq[];
  ready?: boolean;
}

interface MasteryTrackProps {
  topics: TrackTopic[];
  /** Show the prerequisite line under each bar (mastery screen). */
  showPrerequisites?: boolean;
}

/**
 * One row per topic: name, score, a true-ratio bar in the brand hue, and a
 * single 75% tick to show where mastery begins. No legend, no second hue.
 */
export default function MasteryTrack({
  topics,
  showPrerequisites = false,
}: MasteryTrackProps) {
  if (topics.length === 0) {
    return (
      <div className="px-5 py-8">
        <p className="text-sm text-muted">
          No topics tracked yet. A graded submission starts the record.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-rule">
      {topics.map((topic) => (
        <li key={topic.id} className="px-5 py-3.5">
          <div className="flex items-baseline justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium text-ink">
                {titleCase(topic.name)}
              </span>
              {topic.mastered ? (
                <span className="text-[13px] text-positive">Mastered</span>
              ) : null}
            </div>
            <span className="num shrink-0 text-sm text-ink">
              {Math.round(topic.score * 100)}
              <span className="text-faint">%</span>
            </span>
          </div>

          <div className="relative mt-2 h-1.5 rounded-full bg-track">
            <div
              className="h-full rounded-full bg-accent"
              style={{ width: `${Math.max(topic.score * 100, topic.score > 0 ? 1 : 0)}%` }}
            />
            <span
              className="absolute -top-1 h-3.5 w-px bg-ink/35"
              style={{ left: "75%" }}
              aria-hidden="true"
            />
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] text-faint">
            <span>
              {typeof topic.attempts === "number"
                ? `${fmtAttempts(topic.attempts)} · `
                : ""}
              {topic.mastered
                ? "at or above the mastery line"
                : topic.gap
                  ? "below the mastery line"
                  : "approaching the mastery line"}
            </span>
            {showPrerequisites ? <PrereqNote topic={topic} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function PrereqNote({ topic }: { topic: TrackTopic }) {
  const missing = topic.missing_prerequisites ?? [];
  if (missing.length > 0) {
    return (
      <span className="text-warning">
        Needs {missing.map((p) => titleCase(p.name)).join(", ")}
      </span>
    );
  }
  const prerequisites = topic.prerequisites ?? [];
  if (prerequisites.length > 0) {
    return <span>Ready · after {prerequisites.map((p) => titleCase(p.name)).join(", ")}</span>;
  }
  return <span>No prerequisite</span>;
}

function fmtAttempts(n: number): string {
  const count = Math.round(n);
  return `${count} ${count === 1 ? "attempt" : "attempts"}`;
}

function titleCase(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}
