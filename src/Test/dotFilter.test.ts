import Dot, { DotTypes } from "../API/Dot";
import DotFilter from "../Util/DotFilter";

const dot = (type: number, x = -1, y = -1) =>
  Dot.MakeDot({ section: 3, owner: 27, note: 1, page: 1, Time: 1, TimeDiff: 0 }, x, y, 100, type, 0, 0);

const { PEN_DOWN, PEN_MOVE, PEN_UP } = DotTypes;

// Same order as PenClientParserV2: a down without coordinates, the moves, then an up cloned from the last move.
const stroke = (points: [number, number][]) => {
  const sent: [number, number, number][] = [];
  const filter = new DotFilter((d) => sent.push([d.dotType, d.x, d.y]));
  filter.put(dot(PEN_DOWN));
  points.forEach(([x, y]) => filter.put(dot(PEN_MOVE, x, y)));
  filter.put(dot(PEN_UP, ...points[points.length - 1]));
  return sent;
};

test("a one-dot stroke ends with a pen-up", () => {
  expect(stroke([[30, 30]])).toEqual([
    [PEN_DOWN, -1, -1],
    [PEN_MOVE, 30, 30],
    [PEN_UP, 30, 30],
  ]);
});

test.each([2, 3, 4, 10])("no dot is lost in a clean stroke of %i dots", (n) => {
  const points = Array.from({ length: n }, (_, i): [number, number] => [30 + i, 30]);
  expect(stroke(points)).toEqual([
    [PEN_DOWN, -1, -1],
    ...points.map(([x, y]) => [PEN_MOVE, x, y]),
    [PEN_UP, 30 + n - 1, 30],
  ]);
});

test("isolated noise is dropped at the start and in the middle", () => {
  expect(stroke([[90, 90], [30, 30], [31, 30], [32, 30]]).map((d) => d[1])).toEqual([-1, 30, 31, 32, 32]);
  expect(stroke([[30, 30], [31, 30], [90, 90], [32, 30], [33, 30]]).map((d) => d[1])).toEqual([-1, 30, 31, 32, 33, 33]);
});

test("the dots given to the filter are not modified", () => {
  const filter = new DotFilter(() => {});
  const up = dot(PEN_UP, 30, 30);
  [dot(PEN_DOWN), dot(PEN_MOVE, 30, 30), up].forEach(filter.put);
  expect(up.dotType).toBe(PEN_UP);
});
