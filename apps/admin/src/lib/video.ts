/** Client-side mirror of the API's video URL parsing (used only for the live preview in the form). */
export type VideoInfo = { provider: "youtube" | "vimeo" | "direct"; id: string | null };
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;
export function parseVideoUrl(raw: string): VideoInfo {
  let u: URL;
  try { u = new URL(raw); } catch { return { provider: "direct", id: null }; }
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const p0 = parts[0] ?? "", p1 = parts[1] ?? "";
  if (host === "youtu.be" && YT_ID.test(p0)) return { provider: "youtube", id: p0 };
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = u.searchParams.get("v");
    if (v && YT_ID.test(v)) return { provider: "youtube", id: v };
    if (["embed", "shorts", "live", "v"].includes(p0) && YT_ID.test(p1)) return { provider: "youtube", id: p1 };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = [...parts].reverse().find((p) => VIMEO_ID.test(p));
    if (id) return { provider: "vimeo", id };
  }
  return { provider: "direct", id: null };
}
export const youtubeThumb = (id: string) => `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
