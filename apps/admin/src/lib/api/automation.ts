import { apiFetch, qs, type Paginated } from "./client";

export type WorkflowStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
export type TriggerType = "CART_ABANDONED" | "ORDER_PLACED" | "ORDER_DELIVERED" | "CUSTOMER_REGISTERED" | "SEGMENT_ENTRY" | "MANUAL" | "SCHEDULED";
export type StepType = "WAIT" | "SEND_WHATSAPP" | "ADD_TO_SEGMENT" | "REMOVE_FROM_SEGMENT" | "CONDITION" | "END";
export type EnrollmentStatus = "ACTIVE" | "COMPLETED" | "EXITED" | "FAILED";

export const TRIGGERS: { value: TriggerType; label: string; supported: boolean; hint: string }[] = [
  { value: "CART_ABANDONED", label: "Cart abandoned", supported: true, hint: "A logged-in customer leaves items in their cart." },
  { value: "ORDER_PLACED", label: "Order placed", supported: true, hint: "Payment is verified or the order is confirmed." },
  { value: "CUSTOMER_REGISTERED", label: "Customer registered", supported: true, hint: "A new account is created." },
  { value: "MANUAL", label: "Manual", supported: true, hint: "You enroll a segment yourself with “Trigger manually”." },
  { value: "ORDER_DELIVERED", label: "Order delivered (coming in Step 11)", supported: false, hint: "Not wired up yet." },
  { value: "SCHEDULED", label: "Scheduled (cron) — not available yet", supported: false, hint: "Recurring schedules are not implemented yet." },
  { value: "SEGMENT_ENTRY", label: "Segment entry — not available yet", supported: false, hint: "Not implemented yet." },
];
export const STEP_LABELS: Record<StepType, string> = { WAIT: "Wait", SEND_WHATSAPP: "Send WhatsApp", ADD_TO_SEGMENT: "Add to segment", REMOVE_FROM_SEGMENT: "Remove from segment", CONDITION: "Condition", END: "End" };
export const VARIABLES = ["{{customer.firstName}}", "{{customer.phone}}", "{{order.number}}", "{{order.total}}", "{{cart.total}}", "{{cart.url}}", "{{coupon.code}}", "{{shopUrl}}"];
export const CONDITION_FIELDS = [
  { value: "customer.totalOrders", label: "Customer: total orders" }, { value: "customer.lifetimeValue", label: "Customer: lifetime value (₹)" },
  { value: "customer.marketingConsent", label: "Customer: marketing consent" }, { value: "triggerData.cartValue", label: "Cart value (₹)" },
];
export const CONDITION_OPERATORS = [{ value: "gt", label: ">" }, { value: "gte", label: "≥" }, { value: "lt", label: "<" }, { value: "lte", label: "≤" }, { value: "eq", label: "=" }, { value: "includes", label: "includes" }];

export interface StepInput { stepType: StepType; config: Record<string, unknown> }
export interface WorkflowRow {
  id: string; name: string; description: string | null; triggerType: TriggerType; triggerConfig: Record<string, unknown>; status: WorkflowStatus; isBuiltIn: boolean;
  goalEventType: string | null; stepCount: number; enrolledCount: number; conversionRate: number; lastFiredAt: string | null;
}
export interface EnrollmentRow {
  id: string; workflowId: string; workflowName?: string; customerId: string; customerName: string; status: EnrollmentStatus; currentStepOrder: number;
  goalAchievedAt: string | null; startedAt: string; completedAt: string | null; lastStep?: { stepType: StepType; status: string; errorMessage: string | null } | null;
}
export interface WorkflowDetail extends Omit<WorkflowRow, "stepCount" | "enrolledCount" | "conversionRate" | "lastFiredAt"> {
  steps: { id: string; stepType: StepType; stepOrder: number; config: Record<string, unknown> }[];
  stats: { total: number; active: number; completed: number; exited: number; failed: number; goalRate: number };
  recentEnrollments: EnrollmentRow[];
}
export interface AutomationStats { activeWorkflows: number; enrolledToday: number; messagesSentToday: number; goalAchievementsToday: number; avgConversionRate: number }
export interface WorkflowInput { name: string; description?: string; triggerType: TriggerType; triggerConfig?: Record<string, unknown>; goalEventType?: string; steps?: StepInput[] }

export const getAutomationStats = () => apiFetch<AutomationStats>("/admin/automation/stats");
export const listWorkflows = () => apiFetch<WorkflowRow[]>("/admin/automation/workflows");
export const getWorkflow = (id: string) => apiFetch<WorkflowDetail>(`/admin/automation/workflows/${id}`);
export const createWorkflow = (b: WorkflowInput) => apiFetch<WorkflowDetail>("/admin/automation/workflows", { method: "POST", body: b });
export const updateWorkflow = (id: string, b: Partial<WorkflowInput>) => apiFetch<WorkflowDetail>(`/admin/automation/workflows/${id}`, { method: "PATCH", body: b });
export const setWorkflowStatus = (id: string, status: "active" | "paused" | "archived") => apiFetch<WorkflowDetail>(`/admin/automation/workflows/${id}/status`, { method: "PATCH", body: { status } });
export const triggerWorkflow = (id: string, b: { segmentId?: string; customerIds?: string[]; couponCode?: string }) => apiFetch<{ enrolled: number; skipped: number }>(`/admin/automation/workflows/${id}/trigger`, { method: "POST", body: b });
export const listEnrollments = (q: { page?: number; limit?: number; workflowId?: string; status?: string; dateFrom?: string; dateTo?: string } = {}) => apiFetch<Paginated<EnrollmentRow>>(`/admin/automation/enrollments${qs({ ...q })}`);
