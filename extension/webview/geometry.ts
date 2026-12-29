// Where things are on the canvas: what a rectangle holds, what is next in a
// direction, and how a drawing fits its window. No rule of the design lives
// here; which part takes which line is the server's.

import type { Part } from "./model.js";

/** Half the width and height of a part's box, as the Topology draws one. */
export const halfWidth = 56;
export const halfHeight = 30;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Direction = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

const ways: Readonly<Record<Direction, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

export function isDirection(key: string): key is Direction {
  return Object.hasOwn(ways, key);
}

/** One step of `length` in a direction. */
export function step(key: Direction, length: number): Point {
  return { x: ways[key].x * length, y: ways[key].y * length };
}

/** The nearest of `parts` in a direction from `from`: straight ahead before aside. */
export function next(parts: readonly Part[], from: Point, key: Direction): Part | undefined {
  const way = ways[key];
  let best: Part | undefined;
  let least = Infinity;
  for (const part of parts) {
    const [x, y] = [part.x - from.x, part.y - from.y];
    const ahead = x * way.x + y * way.y;
    const aside = Math.abs(x * way.y) + Math.abs(y * way.x);
    if (ahead <= 0 || aside > 3 * ahead) continue;
    const far = ahead + 2 * aside;
    if (far < least) [best, least] = [part, far];
  }
  return best;
}

/** The parts whose boxes the rectangle between two points touches. */
export function within(parts: readonly Part[], one: Point, other: Point): readonly Part[] {
  const [left, right] = [Math.min(one.x, other.x), Math.max(one.x, other.x)];
  const [top, bottom] = [Math.min(one.y, other.y), Math.max(one.y, other.y)];
  return parts.filter((part) =>
    part.x + halfWidth >= left && part.x - halfWidth <= right
    && part.y + halfHeight >= top && part.y - halfHeight <= bottom
  );
}

/** The topmost part whose box holds `at`. */
export function under(parts: readonly Part[], at: Point): Part | undefined {
  return parts.findLast((part) =>
    Math.abs(part.x - at.x) <= halfWidth && Math.abs(part.y - at.y) <= halfHeight
  );
}

/**
 * The whole pixels a drawing may take of a window `side` long beside a scroll
 * bar `bar` wide, 0 for none. The page's own whole numbers round up, and a
 * drawing half a pixel too large brings the bars it was sized without: they
 * come and go for ever.
 */
export function seenIn(side: number, bar: number): number {
  return Math.max(0, Math.floor(side) - (bar > 0 ? bar + 1 : 0));
}

/** The scale the whole of `width` by `height` is seen at in a window, never enlarged. */
export function fitted(width: number, height: number, window: Point): number {
  const scale = Math.min(window.x / width, window.y / height, 1);
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/** `name` in one line where that `fits`, else in two between its words, the rest an ellipsis. */
export function lettered(name: string, fits: (said: string) => boolean): readonly string[] {
  if (fits(name)) return [name];
  let most = 1;
  while (most < name.length && fits(name.slice(0, most + 1))) most += 1;
  const between = Math.max(name.lastIndexOf(" ", most), name.lastIndexOf("-", most - 1) + 1);
  const cut = between > 0 ? between : most;
  const rest = name.slice(cut).trim();
  if (fits(rest)) return [name.slice(0, cut), rest];
  let kept = 1;
  while (fits(`${rest.slice(0, kept + 1)}…`)) kept += 1;
  return [name.slice(0, cut), `${rest.slice(0, kept)}…`];
}
