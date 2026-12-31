import { PenHelper, PenMessageType } from "../index";

// Minimal Web Bluetooth device: EventTarget plus a connection flag.
const fakeDevice = () => {
  const device: any = new EventTarget();
  device.id = "pen";
  device.gatt = { connected: true };
  return device;
};
const fakeRead = () => Object.assign(new EventTarget(), { startNotifications: async () => {} }) as any;
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

const disconnect = (device: any) => {
  device.gatt.connected = false;
  device.dispatchEvent(new Event("gattserverdisconnected"));
};

beforeEach(() => PenHelper.debugMode(false));
afterEach(() => {
  PenHelper.messageCallback = null;
  PenHelper.pens = [];
});

test("requests are written one at a time, in order, and retried once", async () => {
  const device = fakeDevice();
  const sent: number[] = [];
  let writing = 0;
  let overlapped = false;
  let failOnce = true;
  const write: any = {
    writeValue: async (data: Uint8Array) => {
      overlapped = overlapped || writing > 0;
      writing++;
      await settle(5);
      writing--;
      if (failOnce) {
        failOnce = false;
        throw new Error("GATT operation failed");
      }
      sent.push(data[1]);
    },
  };
  await PenHelper.characteristicBinding(fakeRead(), write, device);
  const [pen] = PenHelper.pens;
  pen.RequestAvailableNotes(null, null, null);
  pen.SetRtcTime();
  pen.RequestPenStatus();
  await settle(600);

  expect(overlapped).toBe(false);
  expect(sent.slice(0, 3)).toEqual([0x11, 0x05, 0x04]);
  disconnect(device);
});

test("a reconnected device reports each disconnection once", async () => {
  const device = fakeDevice();
  const write: any = { writeValue: async () => {} };
  const types: number[] = [];
  PenHelper.messageCallback = (_mac, type) => types.push(type);

  await PenHelper.characteristicBinding(fakeRead(), write, device);
  disconnect(device);
  device.gatt.connected = true;
  await PenHelper.characteristicBinding(fakeRead(), write, device);
  disconnect(device);

  expect(types).toEqual([PenMessageType.PEN_DISCONNECTED, PenMessageType.PEN_DISCONNECTED]);
  expect(PenHelper.pens).toEqual([]);
});
