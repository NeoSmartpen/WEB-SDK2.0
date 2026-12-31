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
