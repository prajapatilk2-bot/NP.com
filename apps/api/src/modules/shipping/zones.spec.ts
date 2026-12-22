import { describe, expect, it } from "vitest";
import { parseCsv, parseZoneCsv } from "./zone-csv";
import { matchZone, type MatchableZone } from "./zone-match";

const z = (id: string, o: Partial<MatchableZone> = {}): MatchableZone => ({ id, isActive: true, priority: 0, pincodes: [], pincodeFrom: null, pincodeTo: null, states: [], ...o });

describe("matchZone", () => {
  const zones = [
    z("state-ka", { states: ["Karnataka"] }),
    z("range-blr", { pincodeFrom: "560001", pincodeTo: "560999" }),
    z("range-wide", { pincodeFrom: "500000", pincodeTo: "599999" }),
    z("pin-560034", { pincodes: ["560034"] }),
    z("off", { isActive: false, pincodes: ["560001"] }),
  ];
  it("explicit pincode beats range beats state", () => {
    expect(matchZone(zones, "560034", "Karnataka")?.id).toBe("pin-560034");
    expect(matchZone(zones, "560100", "Karnataka")?.id).toBe("range-blr");
    expect(matchZone(zones, "562101", "karnataka")?.id).toBe("range-wide");
    expect(matchZone(zones, "999999", "Karnataka")?.id).toBe("state-ka");
  });
  it("narrower range wins at equal priority; higher priority wins over width", () => {
    expect(matchZone(zones, "560500", null)?.id).toBe("range-blr");
    expect(matchZone([...zones, z("prio", { pincodeFrom: "500000", pincodeTo: "599999", priority: 5 })], "560500", null)?.id).toBe("prio");
  });
  it("inactive zones and bad pincodes never match", () => {
    expect(matchZone(zones, "560001", null)?.id).toBe("range-blr");
    expect(matchZone(zones, "abc", null)).toBeNull();
  });
});

describe("zone CSV", () => {
  it("parses quoted fields, escaped quotes and CRLF", () => {
    expect(parseCsv('a,"b, c","d ""q"""\r\n1,2,3\n')).toEqual([["a", "b, c", 'd "q"'], ["1", "2", "3"]]);
  });

  it("imports valid rows with ranges expanded and rupees converted to paise", () => {
    const csv = "name,zone_type,pincodes,states,standard_charge,express_charge,free_above,eta,express_eta,cod,max_delivery_days,priority\n"
      + 'North East,REST,"781001-781003;795001",Assam;Manipur,99,199.50,1499,6-8 days,3 days,no,8,2\n'
      + "Metro,METRO,110001 400001,,0,,,1-2 days,,yes,,\n";
    const { rows, errors } = parseZoneCsv(csv);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ name: "North East", zoneType: "REST", pincodes: ["781001", "781002", "781003", "795001"], states: ["Assam", "Manipur"], standardChargePaise: 9900, expressChargePaise: 19950, freeAbovePaise: 149900, codAvailable: false, maxDeliveryDays: 8, priority: 2 });
    expect(rows[1]).toMatchObject({ name: "Metro", pincodes: ["110001", "400001"], standardChargePaise: 0, expressChargePaise: null, codAvailable: true, maxDeliveryDays: 7 });
  });

  it("reports every bad row with its line number and keeps the good ones", () => {
    const csv = "name,pincodes,states,standard_charge,cod,zone_type\n"
      + "Good,110001,,49,yes,METRO\n"
      + ",110002,,49,yes,METRO\n"
      + "BadPin,11000,,49,yes,METRO\n"
      + "BadMoney,110003,,4x9,yes,METRO\n"
      + "BadCod,110004,,49,maybe,METRO\n"
      + "BadType,110005,,49,yes,PLANET\n"
      + "Empty,,,49,yes,METRO\n"
      + "Good,110006,,49,yes,METRO\n";
    const { rows, errors } = parseZoneCsv(csv);
    expect(rows.map((r) => r.name)).toEqual(["Good"]);
    expect(errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(errors.find((e) => e.line === 9)?.message).toMatch(/more than once/);
  });

  it("rejects a file without a name column", () => {
    expect(parseZoneCsv("zone,pincodes\nx,110001\n").errors[0]?.message).toMatch(/name/);
  });
});
