// Fixed class names (Tailwind needs them literal). Authors pick the desktop column count; phones never get more than 2 and
// tablets more than 3/4 so cells stay tappable and readable.
const COLS_BASE = ["", "grid-cols-1", "grid-cols-2", "grid-cols-2", "grid-cols-2", "grid-cols-2", "grid-cols-2", "grid-cols-2", "grid-cols-2"];
const COLS_SM = ["", "sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3", "sm:grid-cols-3", "sm:grid-cols-3", "sm:grid-cols-3", "sm:grid-cols-3", "sm:grid-cols-3"];
const COLS_LG = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4", "lg:grid-cols-5", "lg:grid-cols-6", "lg:grid-cols-7", "lg:grid-cols-8"];
export const responsiveCols = (n: number) => { const c = Math.min(Math.max(Math.round(n) || 1, 1), 8); return `${COLS_BASE[c]} ${COLS_SM[c]} ${COLS_LG[c]}`; };
