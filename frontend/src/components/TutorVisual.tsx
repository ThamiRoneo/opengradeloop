import { useId, type ReactNode } from "react";
import TutorMessage from "@/components/TutorMessage";

export type VisualStep = {
  label?: string | null;
  expression: string;
  note?: string | null;
};

export type StepsVisual = {
  type: "steps";
  title?: string | null;
  steps: VisualStep[];
};

export type FractionVisual = {
  type: "fraction";
  numerator: number;
  denominator: number;
  wholes?: number | null;
  label?: string | null;
};

export type NumberLineVisual = {
  type: "number_line";
  min: number;
  max: number;
  step?: number | null;
  points?: { value: number; label?: string | null }[] | null;
  label?: string | null;
};

export type GraphVisual = {
  type: "graph";
  kind: "linear" | "quadratic";
  m?: number | null;
  a?: number | null;
  b?: number | null;
  c?: number | null;
  x_min: number;
  x_max: number;
  y_min?: number | null;
  y_max?: number | null;
  points?: { x: number; y: number; label?: string | null }[] | null;
  inequality?: string | null;
};

export type PercentVisual = {
  type: "percent";
  percent: number;
  label?: string | null;
};

export type RatioVisual = {
  type: "ratio";
  left: number;
  right: number;
  left_label?: string | null;
  right_label?: string | null;
  left_segments?: number | null;
  right_segments?: number | null;
};

export type ShapeVisual = {
  type: "shape";
  shape: "rectangle" | "circle" | "triangle";
  width?: number | null;
  height?: number | null;
  radius?: number | null;
  width_label?: string | null;
  height_label?: string | null;
  radius_label?: string | null;
  right_triangle?: boolean | null;
};

export type VisualSpec =
  | StepsVisual
  | FractionVisual
  | NumberLineVisual
  | GraphVisual
  | PercentVisual
  | RatioVisual
  | ShapeVisual;

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "";
  return String(Math.round(n * 100) / 100);
}

/** SVG <text> cannot host KaTeX, so stack simple fraction labels manually. */
function fractionLabel(label: string): { numerator: string; denominator: string } | null {
  const match = /^(\d{1,3})\s*\/\s*(\d{1,3})$/.exec(label.trim());
  if (!match) return null;
  return { numerator: match[1], denominator: match[2] };
}

function parseCoordinatePair(label: string): { x: number; y: number } | null {
  const t = label.trim();
  const m =
    t.match(/^[({[]\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*[)}\]]?$/) ||
    t.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*[)}\]]$/);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function formatCoordinate(x: number, y: number): string {
  return `(${fmt(x)}, ${fmt(y)})`;
}

function formatGraphPointLabel(point: { x: number; y: number; label?: string | null }): string {
  const coord = formatCoordinate(point.x, point.y);
  const raw = point.label?.trim();
  if (!raw) return coord;
  const pair = parseCoordinatePair(raw);
  if (pair) return formatCoordinate(pair.x, pair.y);
  if (raw.includes(coord)) return raw;
  return `${raw} ${coord}`;
}

function SvgLabel({
  label,
  x,
  y,
  anchor = "middle",
  className,
}: {
  label: string;
  x: number;
  y: number;
  anchor?: "middle" | "start";
  className?: string;
}) {
  const fraction = fractionLabel(label);
  if (!fraction) {
    return (
      <text x={x} y={y} textAnchor={anchor} fontSize={11} className={className}>
        {label}
      </text>
    );
  }
  const width = 8;
  const left = anchor === "middle" ? x - width : x;
  return (
    <g>
      <text x={x} y={y - 4} textAnchor={anchor} fontSize={10} className={className}>
        {fraction.numerator}
      </text>
      <line x1={left} y1={y - 1} x2={left + width * 2} y2={y - 1} stroke="currentColor" strokeWidth={1} />
      <text x={x} y={y + 11} textAnchor={anchor} fontSize={10} className={className}>
        {fraction.denominator}
      </text>
    </g>
  );
}

function isNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  for (const multiplier of [1, 2, 5, 10]) {
    if (multiplier * power >= raw) return multiplier * power;
  }
  return 10 * power;
}

function tickValues(min: number, max: number, step: number): number[] {
  const values: number[] = [];
  const start = Math.ceil(min / step) * step;
  for (let value = start; value <= max + step * 1e-9 && values.length < 200; value += step) {
    values.push(Math.round(value * 1e10) / 1e10);
  }
  return values;
}

function VisualCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-3 rounded-md border border-line bg-surface p-3">
      <div className="mb-2 text-[11px] font-medium tracking-wide text-faint uppercase">
        {title}
      </div>
      {children}
    </div>
  );
}

function StepsView({ spec }: { spec: StepsVisual }) {
  if (!Array.isArray(spec.steps) || spec.steps.length === 0) return null;
  return (
    <VisualCard title="Visual working">
      <ol className="space-y-2.5">
        {spec.steps.map((step, index) => (
          <li key={index} className="flex gap-2.5">
            <span className="num mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink text-[11px] text-surface">
              {index + 1}
            </span>
            <div className="min-w-0">
              {step.label ? (
                <div className="text-[13px] font-medium text-ink">{step.label}</div>
              ) : null}
              <div className="text-sm text-ink">
                <TutorMessage content={step.expression} />
              </div>
              {step.note ? (
                <div className="text-[13px] leading-5 text-muted">{step.note}</div>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {spec.title ? <div className="mt-2 text-[13px] text-faint">{spec.title}</div> : null}
    </VisualCard>
  );
}

function FractionView({ spec }: { spec: FractionVisual }) {
  const { numerator, denominator } = spec;
  const wholes = spec.wholes ?? 1;
  if (
    !Number.isInteger(numerator) ||
    !Number.isInteger(denominator) ||
    !Number.isInteger(wholes) ||
    denominator < 1 ||
    denominator > 24 ||
    wholes < 1 ||
    wholes > 4 ||
    numerator < 0 ||
    numerator > denominator * wholes
  ) {
    return null;
  }
  return (
    <VisualCard title="Visual working">
      <div role="img" aria-label={spec.label ?? `Fraction ${numerator}/${denominator}`}>
        <div className="flex flex-wrap gap-3">
          {Array.from({ length: wholes }, (_, whole) => {
            const filled = Math.max(0, Math.min(denominator, numerator - whole * denominator));
            return (
              <div
                key={whole}
                className="flex h-8 min-w-[130px] flex-1 overflow-hidden rounded-sm border border-line"
              >
                {Array.from({ length: denominator }, (_, cell) => (
                  <span
                    key={cell}
                    className={`h-full flex-1 border-r border-line last:border-r-0 ${
                      cell < filled ? "bg-accent" : "bg-active"
                    }`}
                  />
                ))}
              </div>
            );
          })}
        </div>
        <div className="num mt-2 text-sm text-ink">
          <TutorMessage
            content={
              spec.label ??
              (wholes === 1
                ? `$\\frac{${numerator}}{${denominator}}$`
                : `$${numerator}/${denominator}$`)
            }
          />
        </div>
      </div>
    </VisualCard>
  );
}

function PercentView({ spec }: { spec: PercentVisual }) {
  if (!isNum(spec.percent) || spec.percent < 0 || spec.percent > 100) return null;
  const filled = Math.round(spec.percent);
  return (
    <VisualCard title="Visual working">
      <div role="img" aria-label={spec.label ?? `${fmt(spec.percent)} percent`}>
        <div className="grid max-w-[260px] grid-cols-10 gap-1">
          {Array.from({ length: 100 }, (_, i) => (
            <span
              key={i}
              className={`h-3.5 rounded-[2px] ${i < filled ? "bg-accent" : "bg-active"}`}
            />
          ))}
        </div>
        <div className="num mt-2 text-sm text-ink">
          <TutorMessage
            content={spec.label ?? `$${fmt(spec.percent)}${String.fromCharCode(92)}%$`}
          />
        </div>
      </div>
    </VisualCard>
  );
}

function RatioView({ spec }: { spec: RatioVisual }) {
  const { left, right } = spec;
  if (!isNum(left) || !isNum(right) || left <= 0 || right <= 0) return null;
  const max = Math.max(left, right);
  const rows = [
    { value: left, label: spec.left_label ?? fmt(left), segments: spec.left_segments },
    { value: right, label: spec.right_label ?? fmt(right), segments: spec.right_segments },
  ];
  return (
    <VisualCard title="Visual working">
      <div
        role="img"
        aria-label={`Ratio ${fmt(left)} to ${fmt(right)}`}
        className="space-y-2"
      >
        {rows.map((row, rowIndex) => {
          const segments =
            row.segments && Number.isInteger(row.segments) && row.segments >= 1 && row.segments <= 24
              ? row.segments
              : Number.isInteger(row.value) && row.value >= 1 && row.value <= 12
                ? row.value
                : 1;
          return (
            <div key={rowIndex} className="flex items-center gap-2">
              <div
                className="flex h-7 overflow-hidden rounded-sm border border-line"
                style={{ width: `${(row.value / max) * 100}%` }}
              >
                {Array.from({ length: segments }, (_, cell) => (
                  <span
                    key={cell}
                    className={`h-full flex-1 border-r border-line last:border-r-0 ${
                      rowIndex === 0 ? "bg-accent" : "bg-ink/70"
                    }`}
                  />
                ))}
              </div>
              <span className="num shrink-0 text-[13px] text-ink">
                <TutorMessage content={row.label} />
              </span>
            </div>
          );
        })}
      </div>
    </VisualCard>
  );
}

function NumberLineView({ spec }: { spec: NumberLineVisual }) {
  const { min, max } = spec;
  if (!isNum(min) || !isNum(max) || !(min < max)) return null;
  const points = Array.isArray(spec.points) ? spec.points : [];
  if (points.some((p) => !isNum(p.value) || p.value < min || p.value > max)) return null;

  const W = 560;
  const H = 96;
  const padX = 34;
  const axisY = 52;
  const x = (value: number) => padX + ((value - min) / (max - min)) * (W - padX * 2);
  const step = isNum(spec.step) && spec.step > 0 ? spec.step : niceStep((max - min) / 10);
  const ticks = tickValues(min, max, step);
  const aria =
    spec.label ??
    `Number line from ${fmt(min)} to ${fmt(max)}` +
      (points.length > 0
        ? `, marked: ${points.map((p) => p.label ?? fmt(p.value)).join(", ")}`
        : "");

  return (
    <VisualCard title="Visual working">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-ink" role="img" aria-label={aria}>
        <line x1={padX} y1={axisY} x2={W - padX} y2={axisY} stroke="currentColor" strokeWidth={1.5} />
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={x(tick)}
              y1={axisY - 5}
              x2={x(tick)}
              y2={axisY + 5}
              stroke="currentColor"
              strokeOpacity={0.6}
            />
            <text
              x={x(tick)}
              y={axisY + 22}
              textAnchor="middle"
              fontSize={11}
              className="fill-faint"
            >
              {fmt(tick)}
            </text>
          </g>
        ))}
        {points.map((point, i) => (
          <g key={i}>
            <circle cx={x(point.value)} cy={axisY} r={5} className="fill-accent" />
            {point.label ? (
              <SvgLabel
                label={point.label}
                x={x(point.value)}
                y={axisY - 16}
                className="fill-faint"
              />
            ) : null}
          </g>
        ))}
      </svg>
      {spec.label ? <div className="text-[13px] text-faint">{spec.label}</div> : null}
    </VisualCard>
  );
}

function clipHalfPlane(
  polygon: [number, number][],
  m: number,
  c: number,
  sign: 1 | -1,
): [number, number][] {
  const g = (p: [number, number]) => sign * (p[1] - m * p[0] - c);
  const inside = (p: [number, number]) => g(p) <= 1e-9;
  const result: [number, number][] = [];
  for (let i = 0; i < polygon.length; i++) {
    const current = polygon[i];
    const previous = polygon[(i + polygon.length - 1) % polygon.length];
    const currentInside = inside(current);
    const previousInside = inside(previous);
    if (currentInside !== previousInside) {
      const gc = g(current);
      const gp = g(previous);
      const t = gp / (gp - gc);
      result.push([
        previous[0] + (current[0] - previous[0]) * t,
        previous[1] + (current[1] - previous[1]) * t,
      ]);
    }
    if (currentInside) result.push(current);
  }
  return result;
}

function GraphView({ spec }: { spec: GraphVisual }) {
  const clipId = useId().replace(/:/g, "");
  const { kind, x_min: xMin, x_max: xMax } = spec;
  if (!isNum(xMin) || !isNum(xMax) || !(xMin < xMax)) return null;

  const f = (x: number): number | null => {
    if (kind === "linear") {
      return isNum(spec.m) && isNum(spec.c) ? spec.m * x + spec.c : null;
    }
    return isNum(spec.a) && isNum(spec.b) && isNum(spec.c) && spec.a !== 0
      ? spec.a * x * x + spec.b * x + spec.c
      : null;
  };
  if (f(xMin) === null || f(xMax) === null) return null;

  const points = Array.isArray(spec.points) ? spec.points : [];
  if (points.some((p) => !isNum(p.x) || !isNum(p.y))) return null;

  const samples: { x: number; y: number }[] = [];
  for (let i = 0; i <= 80; i++) {
    const x = xMin + ((xMax - xMin) * i) / 80;
    const y = f(x);
    if (y !== null && Number.isFinite(y)) samples.push({ x, y });
  }
  if (samples.length < 2) return null;

  let yMin = isNum(spec.y_min) ? spec.y_min : Math.min(...samples.map((s) => s.y), ...points.map((p) => p.y), 0);
  let yMax = isNum(spec.y_max) ? spec.y_max : Math.max(...samples.map((s) => s.y), ...points.map((p) => p.y), 0);
  if (!isNum(spec.y_min) || !isNum(spec.y_max)) {
    const pad = (yMax - yMin) * 0.12 || 1;
    yMin -= pad;
    yMax += pad;
  }
  if (!(yMin < yMax)) {
    yMin -= 1;
    yMax += 1;
  }

  const W = 600;
  const H = 360;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const px = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const py = (y: number) => padT + ((yMax - y) / (yMax - yMin)) * plotH;

  const xTicks = tickValues(xMin, xMax, niceStep((xMax - xMin) / 6));
  const yTicks = tickValues(yMin, yMax, niceStep((yMax - yMin) / 6));
  const path = samples.map((s) => `${px(s.x).toFixed(1)},${py(s.y).toFixed(1)}`).join(" ");

  let shadePolygon: [number, number][] | null = null;
  if (spec.inequality && kind === "linear" && isNum(spec.m) && isNum(spec.c)) {
    const sign: 1 | -1 = spec.inequality.startsWith(">") ? 1 : -1;
    shadePolygon = clipHalfPlane(
      [
        [xMin, yMin],
        [xMax, yMin],
        [xMax, yMax],
        [xMin, yMax],
      ],
      spec.m,
      spec.c,
      sign,
    );
  }

  const aria =
    kind === "linear"
      ? `Graph of y = ${fmt(spec.m ?? 0)}x + ${fmt(spec.c ?? 0)}`
      : `Graph of a quadratic function`;

  return (
    <VisualCard title="Visual working">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-ink" role="img" aria-label={aria}>
        <defs>
          <clipPath id={clipId}>
            <rect x={padL} y={padT} width={plotW} height={plotH} />
          </clipPath>
        </defs>
        {xTicks.map((tick) => (
          <line
            key={`x${tick}`}
            x1={px(tick)}
            y1={padT}
            x2={px(tick)}
            y2={padT + plotH}
            stroke="currentColor"
            strokeOpacity={0.1}
          />
        ))}
        {yTicks.map((tick) => (
          <line
            key={`y${tick}`}
            x1={padL}
            y1={py(tick)}
            x2={padL + plotW}
            y2={py(tick)}
            stroke="currentColor"
            strokeOpacity={0.1}
          />
        ))}
        {shadePolygon && shadePolygon.length > 2 ? (
          <polygon
            points={shadePolygon.map((p) => `${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(" ")}
            className="fill-accent"
            fillOpacity={0.16}
          />
        ) : null}
        <g clipPath={`url(#${clipId})`}>
          <polyline points={path} fill="none" className="stroke-accent" strokeWidth={2} />
        </g>
        {xMin < 0 && xMax > 0 ? (
          <line x1={px(0)} y1={padT} x2={px(0)} y2={padT + plotH} stroke="currentColor" strokeOpacity={0.55} />
        ) : null}
        {yMin < 0 && yMax > 0 ? (
          <line x1={padL} y1={py(0)} x2={padL + plotW} y2={py(0)} stroke="currentColor" strokeOpacity={0.55} />
        ) : null}
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.25}
        />
        {xTicks.map((tick) => (
          <text
            key={`xl${tick}`}
            x={px(tick)}
            y={padT + plotH + 20}
            textAnchor="middle"
            fontSize={11}
            className="fill-faint"
          >
            {fmt(tick)}
          </text>
        ))}
        {yTicks.map((tick) => (
          <text
            key={`yl${tick}`}
            x={padL - 8}
            y={py(tick) + 4}
            textAnchor="end"
            fontSize={11}
            className="fill-faint"
          >
            {fmt(tick)}
          </text>
        ))}
        {points.map((point, i) => (
          <g key={i}>
            <circle cx={px(point.x)} cy={py(point.y)} r={4} className="fill-accent" />
            <SvgLabel
              label={formatGraphPointLabel(point)}
              x={px(point.x) + 7}
              y={py(point.y) - 7}
              anchor="start"
              className="fill-faint"
            />
          </g>
        ))}
      </svg>
    </VisualCard>
  );
}

function ShapeView({ spec }: { spec: ShapeVisual }) {
  const W = 560;
  const H = 220;
  const labelClass = "fill-faint";
  let body: ReactNode = null;
  let aria = "";

  if (spec.shape === "rectangle" && isNum(spec.width) && isNum(spec.height)) {
    const scale = Math.min(300 / spec.width, 170 / spec.height);
    const pw = spec.width * scale;
    const ph = spec.height * scale;
    const x = (W - pw) / 2 - 20;
    const y = (H - ph) / 2 - 6;
    aria = `Rectangle ${fmt(spec.width)} by ${fmt(spec.height)}`;
    body = (
      <>
        <rect
          x={x}
          y={y}
          width={pw}
          height={ph}
          className="fill-accent stroke-accent"
          fillOpacity={0.12}
          strokeWidth={2}
        />
        <line x1={x} y1={y + ph + 18} x2={x + pw} y2={y + ph + 18} stroke="currentColor" strokeOpacity={0.6} />
        <text x={x + pw / 2} y={y + ph + 34} textAnchor="middle" fontSize={12} className={labelClass}>
          {spec.width_label ?? fmt(spec.width)}
        </text>
        <line x1={x + pw + 18} y1={y} x2={x + pw + 18} y2={y + ph} stroke="currentColor" strokeOpacity={0.6} />
        <text x={x + pw + 26} y={y + ph / 2 + 4} fontSize={12} className={labelClass}>
          {spec.height_label ?? fmt(spec.height)}
        </text>
      </>
    );
  } else if (spec.shape === "circle" && isNum(spec.radius)) {
    const R = Math.min(105, spec.radius * (105 / spec.radius));
    const cx = W / 2;
    const cy = H / 2;
    aria = `Circle with radius ${fmt(spec.radius)}`;
    body = (
      <>
        <circle
          cx={cx}
          cy={cy}
          r={R}
          className="fill-accent stroke-accent"
          fillOpacity={0.12}
          strokeWidth={2}
        />
        <line x1={cx} y1={cy} x2={cx + R} y2={cy} stroke="currentColor" strokeOpacity={0.7} />
        <circle cx={cx} cy={cy} r={3} className="fill-ink" />
        <text x={cx + R / 2} y={cy - 8} textAnchor="middle" fontSize={12} className={labelClass}>
          {spec.radius_label ?? fmt(spec.radius)}
        </text>
      </>
    );
  } else if (spec.shape === "triangle" && isNum(spec.width) && isNum(spec.height)) {
    const scale = Math.min(320 / spec.width, 165 / spec.height);
    const bw = spec.width * scale;
    const bh = spec.height * scale;
    const x = 130;
    const y = 185;
    aria = `Triangle with base ${fmt(spec.width)} and height ${fmt(spec.height)}`;
    body = (
      <>
        <polygon
          points={`${x},${y} ${x + bw},${y} ${x},${y - bh}`}
          className="fill-accent stroke-accent"
          fillOpacity={0.12}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {spec.right_triangle ? (
          <polyline
            points={`${x + 14},${y} ${x + 14},${y - 14} ${x},${y - 14}`}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.7}
          />
        ) : null}
        <text x={x + bw / 2} y={y + 22} textAnchor="middle" fontSize={12} className={labelClass}>
          {spec.width_label ?? fmt(spec.width)}
        </text>
        <text x={x - 10} y={y - bh / 2 + 4} textAnchor="end" fontSize={12} className={labelClass}>
          {spec.height_label ?? fmt(spec.height)}
        </text>
      </>
    );
  }

  if (!body) return null;
  return (
    <VisualCard title="Visual working">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-ink" role="img" aria-label={aria}>
        {body}
      </svg>
    </VisualCard>
  );
}

export default function TutorVisual({ spec }: { spec: VisualSpec }) {
  if (!spec || typeof spec !== "object") return null;
  switch (spec.type) {
    case "steps":
      return <StepsView spec={spec} />;
    case "fraction":
      return <FractionView spec={spec} />;
    case "number_line":
      return <NumberLineView spec={spec} />;
    case "graph":
      return <GraphView spec={spec} />;
    case "percent":
      return <PercentView spec={spec} />;
    case "ratio":
      return <RatioView spec={spec} />;
    case "shape":
      return <ShapeView spec={spec} />;
    default:
      return null;
  }
}
