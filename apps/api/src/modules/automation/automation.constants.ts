export const ENROLLMENT_QUEUE = "workflow-enrollment";
export const STEP_QUEUE = "workflow-step";
/** Hard stop against CONDITION loops: an enrollment may execute at most this many steps. */
export const MAX_STEPS_PER_ENROLLMENT = 50;
export const CART_CHECK_DEFAULT_DELAY_MIN = 60;
/** Minimum gap between two abandoned-cart enrollments for the same customer. */
export const CART_COOLDOWN_MS = 24 * 3600_000;

export interface EnrollJob { workflowId: string; customerId: string; triggerData?: Record<string, unknown>; /** manual test runs may enroll into a DRAFT workflow */ force?: boolean }
export interface CartCheckJob { workflowId: string; customerId: string; scheduledAt: number }
export interface StepJob { enrollmentId: string; stepOrder: number }

export const UNIT_MS = { minutes: 60_000, hours: 3600_000, days: 86_400_000 } as const;
export type WaitUnit = keyof typeof UNIT_MS;
export const CONDITION_FIELDS = ["customer.totalOrders", "customer.lifetimeValue", "customer.marketingConsent", "triggerData.cartValue"] as const;
export const CONDITION_OPERATORS = ["gt", "lt", "eq", "gte", "lte", "includes"] as const;
