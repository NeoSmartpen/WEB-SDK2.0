import { PacketBuilder } from "../PenCotroller/Packet";
import { SettingInfo, VersionInfo } from "../Model/Response";

// VersionInfo payload captured from an NWP-F30 on protocol 2.18 (the bytes in controller.test.ts without the header and ETX).
// It ends right after PressureSensorType, without company/product/color codes.
const legacyPayload = [
  78, 87, 80, 45, 70, 51, 48, 0, 0, 0, 0, 0, 0, 0, 0, 0, // DeviceName
  49, 46, 48, 48, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // FirmwareVersion
  50, 46, 49, 56, 0, 0, 0, 0, // ProtocolVersion
  83, 109, 97, 114, 116, 112, 101, 110, 32, 100, 105, 109, 111, 95, 100, 0, // SubName
  1, 0, // DeviceType
  156, 123, 210, 66, 0, 111, // MacAddress
  1, // PressureSensorType
];

const parse = (payload: number[]) => VersionInfo(new PacketBuilder().data(new Uint8Array(payload)).Build());

test("VersionInfo parses a payload without company/product/color codes", () => {
  expect(parse(legacyPayload)).toEqual({
    DeviceName: "NWP-F30",
    FirmwareVersion: "1.00",
    ProtocolVersion: "2.18",
    SubName: "Smartpen dimo_d",
    DeviceType: 1,
    MacAddress: "9c7bd242006f",
    PressureSensorType: 1,
    CompanyCode: 0,
    ProductCode: 0,
    ColorCode: 0,
    IsSupportCompress: false,
  });
});

test("VersionInfo reads company/product/color codes when the pen sends them", () => {
  expect(parse([...legacyPayload, 0x01, 0x00, 0x02, 0x03])).toMatchObject({
    CompanyCode: 1,
    ProductCode: 2,
    ColorCode: 3,
  });
});

test.each([
  [77, false],
  [0x80 | 77, true],
  [0x80, true],
])("SettingInfo reports charging from battery byte %i", (battery, charging) => {
  const payload = [0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 0, 84, 3, 1, 1, 1, 1, 0, battery, 1, 0];
  const info = SettingInfo(new PacketBuilder().data(new Uint8Array(payload)).Build());
  expect(info.Battery).toBe(battery);
  expect(info.IsCharging).toBe(charging);
});
