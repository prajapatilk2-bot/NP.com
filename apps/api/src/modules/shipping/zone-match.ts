/** The fields zone matching needs (a ShippingZone row satisfies this). */
export interface MatchableZone {
  id: string;
  isActive: boolean;
  priority: number;
  pincodes: string[];
  pincodeFrom: string | null;
  pincodeTo: string | null;
  states: string[];
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Picks the zone for an address. Specificity first (explicit pincode > pincode range > state), then the higher priority,
 * then the narrower range. Inactive zones never match.
 */
export function matchZone<Z extends MatchableZone>(zones: Z[], pincode: string | null | undefined, state?: string | null): Z | null {
  const pin = pincode && /^\d{6}$/.test(pincode) ? pincode : null;
  const st = state ? norm(state) : null;
  let best: { z: Z; rank: number; width: number } | null = null;
  for (const z of zones) {
    if (!z.isActive) continue;
    let rank = 0; let width = Infinity;
    if (pin && z.pincodes.includes(pin)) rank = 3;
    else if (pin && z.pincodeFrom && z.pincodeTo && z.pincodeFrom <= pin && pin <= z.pincodeTo) { rank = 2; width = Number(z.pincodeTo) - Number(z.pincodeFrom); }
    else if (st && z.states.some((s) => norm(s) === st)) rank = 1;
    if (!rank) continue;
    const better = !best || rank > best.rank || (rank === best.rank && (z.priority > best.z.priority || (z.priority === best.z.priority && width < best.width)));
    if (better) best = { z, rank, width };
  }
  return best?.z ?? null;
}
