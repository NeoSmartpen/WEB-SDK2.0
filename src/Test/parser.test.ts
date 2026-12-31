import { deflateSync } from "zlib";
import { PenController, PenMessageType } from "../index";

// Builds a pen -> app packet. Pass a result only for responses.
const frame = (cmd: number, data: number[], result?: number) => {
  const body = [cmd, ...(result === undefined ? [] : [result]), data.length & 0xff, data.length >> 8, ...data];
  const escaped = body.flatMap((b) => ([0xc0, 0xc1, 0x7d].includes(b) ? [0x7d, b ^ 0x20] : [b]));
  return new Uint8Array([0xc0, ...escaped, 0xc1]);
};

const connect = () => {
  const pen = new PenController();
  const onMessage = jest.fn();
  const handleWrite = jest.fn();
  pen.addCallback(jest.fn(), onMessage);
  pen.addWrite(handleWrite);
  const messages = () => onMessage.mock.calls.map(([, type, args]) => [type, args]);
  return { pen, messages, handleWrite };
};

const LOW_BATTERY = frame(0x61, [9]);

test("bytes outside of a packet are ignored", () => {
  const { pen, messages } = connect();
  pen.putData(new Uint8Array([1, 0x7d, 0xc1, 2, ...LOW_BATTERY, 0xc1, 3, ...LOW_BATTERY]));
  expect(messages()).toEqual([
    [PenMessageType.EVENT_LOW_BATTERY, { Battery: 9 }],
    [PenMessageType.EVENT_LOW_BATTERY, { Battery: 9 }],
  ]);
});

const u16 = (n: number) => [n & 0xff, n >> 8];
const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
const NOTE = [27, 0, 0, 3, ...u32(1)];

// One stroke with a single dot at (x, 20).
const offlineStroke = (x: number) => [
  ...u32(1), ...u32(1000), ...u32(0), ...u32(1010), ...u32(0), 0, ...u32(0), ...u16(1),
  0, ...u16(100), ...u16(x), ...u16(20), 0, 0, 90, 90, 0, 0, 0, 0, 0,
];

const offlinePacket = (id: number, position: number, x: number, broken = false) => {
  const raw = offlineStroke(x);
  const zipped = broken ? [1, 2, 3, 4] : [...deflateSync(Buffer.from(raw))];
  return frame(0x24, [...u16(id), 1, ...u16(raw.length), ...u16(zipped.length), position, ...NOTE, ...u16(1), ...zipped]);
};

const { OFFLINE_DATA_SEND_START, OFFLINE_DATA_SEND_STATUS, OFFLINE_DATA_SEND_SUCCESS, OFFLINE_DATA_SEND_FAILURE } = PenMessageType;
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const receive = async (broken: boolean) => {
  const { pen, messages } = connect();
  pen.putData(frame(0xa3, [...u32(3), ...u32(300), 1], 0));
  pen.putData(offlinePacket(0, 0, 10));
  pen.putData(offlinePacket(1, 1, 11, broken));
  pen.putData(offlinePacket(2, 2, 12));
  await settle();
  return messages().map(([type, args]) => (type === OFFLINE_DATA_SEND_SUCCESS ? [type, args[0].Dots[0].x] : [type, args && Math.round(args)]));
};

test("offline strokes arrive in order, and 100% comes after the last one", async () => {
  expect(await receive(false)).toEqual([
    [OFFLINE_DATA_SEND_START, null],
    [OFFLINE_DATA_SEND_SUCCESS, 10],
    [OFFLINE_DATA_SEND_STATUS, 33],
    [OFFLINE_DATA_SEND_SUCCESS, 11],
    [OFFLINE_DATA_SEND_STATUS, 67],
    [OFFLINE_DATA_SEND_SUCCESS, 12],
    [OFFLINE_DATA_SEND_STATUS, 100],
  ]);
});

test("an offline packet that cannot be unzipped ends in a failure", async () => {
  const got = await receive(true);
  expect(got[got.length - 1]).toEqual([OFFLINE_DATA_SEND_FAILURE, null]);
  expect(got).not.toContainEqual([OFFLINE_DATA_SEND_STATUS, 100]);
});

test("requests refused by the pen are reported", () => {
  const { pen, messages } = connect();
  pen.putData(frame(0xa3, [], 1));
  pen.putData(frame(0xa5, [], 1));
  pen.putData(frame(0x91, [], 1));
  expect(messages()).toEqual([
    [OFFLINE_DATA_SEND_FAILURE, null],
    [PenMessageType.OFFLINE_DATA_DELETE_RESPONSE, { Result: false }],
    [PenMessageType.PEN_USING_NOTE_SET_RESULT, { Result: false }],
  ]);
});
