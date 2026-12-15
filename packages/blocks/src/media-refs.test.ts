import { describe, expect, it } from "vitest";
import { collectMediaRefs, externalUrlKeyFor, isMediaIdKey, mapMediaRefs } from "./media-refs";

const blocks = [
  { id: "a", type: "image", props: { mediaId: "m1", externalUrl: "https://x/1.jpg" } },
  { id: "b", type: "bannerStrip", props: { mediaId: "m2", mobileMediaId: "m3", mobileExternalUrl: "https://x/3.jpg" } },
  { id: "c", type: "iconFeatures", props: { items: [{ iconMediaId: "m4", iconExternalUrl: "https://x/4.png" }, { icon: "🔥" }] } },
  { id: "d", type: "video", props: { posterMediaId: "m5", url: "https://v/1.mp4" } },
];

describe("media-refs", () => {
  it("recognises media id keys and maps them to their url sibling", () => {
    expect(isMediaIdKey("mediaId")).toBe(true);
    expect(isMediaIdKey("mobileMediaId")).toBe(true);
    expect(isMediaIdKey("externalUrl")).toBe(false);
    expect(externalUrlKeyFor("mediaId")).toBe("externalUrl");
    expect(externalUrlKeyFor("iconMediaId")).toBe("iconExternalUrl");
    expect(externalUrlKeyFor("posterMediaId")).toBe("posterExternalUrl");
  });

  it("collects every reference, including nested items", () => {
    expect([...collectMediaRefs(blocks)].sort()).toEqual(["m1", "m2", "m3", "m4", "m5"]);
  });

  it("rewrites ids, passes the sibling url to the callback, and does not mutate the input", () => {
    const seen: Array<[string, string | undefined]> = [];
    const out = mapMediaRefs(blocks, (id, url) => { seen.push([id, url]); return `new_${id}`; });
    expect(out[0]!.props).toEqual({ mediaId: "new_m1", externalUrl: "https://x/1.jpg" });
    expect((out[2]!.props as { items: unknown[] }).items[0]).toEqual({ iconMediaId: "new_m4", iconExternalUrl: "https://x/4.png" });
    expect(seen).toContainEqual(["m3", "https://x/3.jpg"]);
    expect(seen).toContainEqual(["m2", undefined]);
    expect((blocks[0]!.props as { mediaId: string }).mediaId).toBe("m1");
  });

  it("drops a reference when the callback returns undefined but keeps the url", () => {
    const out = mapMediaRefs(blocks, () => undefined);
    expect(out[0]!.props).toEqual({ externalUrl: "https://x/1.jpg" });
    expect(collectMediaRefs(out).size).toBe(0);
  });
});
