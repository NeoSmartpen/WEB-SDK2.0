import { PenController } from "../index";

test("RequestInitPenDisk sends the Disk format command (0x4F1C0B00)", () => {
  const penController = new PenController();
  const handleWrite = jest.fn();
  penController.addWrite(handleWrite);

  penController.RequestInitPenDisk();

  expect(handleWrite).toHaveBeenCalledTimes(1);
  expect(Array.from(handleWrite.mock.calls[0][0] as Uint8Array)).toEqual([
    0xc0, // STX
    0x05, // setting change request
    0x05, 0x00, // length
    0x11, // setting type: InitDisk
    0x00, 0x0b, 0x1c, 0x4f, // 0x4F1C0B00, little-endian
    0xc1, // ETX
  ]);
});
