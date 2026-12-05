"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { createWorkflow, getWorkflow, setWorkflowStatus, STEP_LABELS, triggerWorkflow, TRIGGERS, updateWorkflow, type EnrollmentRow, type StepType, type TriggerType, type WorkflowDetail } from "@/lib/api/automation";
import { unwrap } from "@/lib/api/client";
import { listSegments } from "@/lib/api/segments";
import { listWhatsAppTemplates } from "@/lib/api/whatsapp";
import { formatDateTime, statusLabel } from "@/lib/format";
import { StepCard, type UiStep } from "./StepCard";

const ADDABLE: StepType[] = ["WAIT", "SEND_WHATSAPP", "ADD_TO_SEGMENT", "REMOVE_FROM_SEGMENT", "CONDITION"];
let seq = 0;
const newKey = () => `s${Date.now().toString(36)}${seq++}`;
const defaults = (t: StepType): Record<string, unknown> => (t === "WAIT" ? { amount: 1, unit: "hours" } : t === "CONDITION" ? { operator: "gt", value: 0 } : t === "SEND_WHATSAPP" ? { templateId: "", params: {} } : {});

const enrollmentCols: ColumnDef<EnrollmentRow>[] = [
  { header: "Customer", accessorKey: "customerName" },
  { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} label={statusLabel(row.original.status)} /> },
  { header: "Step", accessorKey: "currentStepOrder", cell: ({ row }) => row.original.currentStepOrder + 1 },
  { header: "Goal", accessorKey: "goalAchievedAt", cell: ({ row }) => (row.original.goalAchievedAt ? "Achieved" : "—") },
  { header: "Started", accessorKey: "startedAt", cell: ({ row }) => formatDateTime(row.original.startedAt) },
  { header: "Completed", accessorKey: "completedAt", cell: ({ row }) => (row.original.completedAt ? formatDateTime(row.original.completedAt) : "—") },
];

function toUi(w: WorkflowDetail): UiStep[] {
  const keys = w.steps.map(() => newKey());
  return w.steps.map((s, i) => {
    const cfg = { ...s.config };
    if (s.stepType === "CONDITION") {
      cfg.trueKey = keys[Number(cfg.trueNextStepOrder)] ?? ""; cfg.falseKey = keys[Number(cfg.falseNextStepOrder)] ?? "";
      delete cfg.trueNextStepOrder; delete cfg.falseNextStepOrder;
    }
    return { key: keys[i]!, stepType: s.stepType, config: cfg };
  });
}
function toApi(steps: UiStep[]) {
  return steps.map((s, i) => {
    if (s.stepType !== "CONDITION") return { stepType: s.stepType, config: s.config };
    const { trueKey, falseKey, ...rest } = s.config;
    const idx = (k: unknown, fallback: number) => { const n = steps.findIndex((x) => x.key === k); return n >= 0 ? n : fallback; };
    const next = Math.min(i + 1, steps.length - 1);
    return { stepType: s.stepType, config: { ...rest, trueNextStepOrder: idx(trueKey, next), falseNextStepOrder: idx(falseKey, next) } };
  });
}

export function WorkflowEditor({ id }: { id?: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const wf = useSWR(id ? ["workflow", id] : null, () => unwrap(getWorkflow(id!)), { revalidateOnFocus: false });
  const templates = useSWR("wa-templates", () => unwrap(listWhatsAppTemplates()), { revalidateOnFocus: false });
  const segments = useSWR("segments-all", () => unwrap(listSegments()), { revalidateOnFocus: false });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [triggerType, setTriggerType] = useState<TriggerType>("CART_ABANDONED");
  const [delayMinutes, setDelayMinutes] = useState("60");
  const [cron, setCron] = useState("");
  const [goal, setGoal] = useState("");
  const [steps, setSteps] = useState<UiStep[]>([]);
  const [addType, setAddType] = useState<StepType>("SEND_WHATSAPP");
  const [saving, setSaving] = useState(false);
  const [statusAction, setStatusAction] = useState<"active" | "paused" | null>(null);
  const [trigOpen, setTrigOpen] = useState(false);
  const [trigSegment, setTrigSegment] = useState("");
  const [trigCoupon, setTrigCoupon] = useState("");
  const [trigBusy, setTrigBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const loaded = useRef<string | null>(null);

  useEffect(() => {
    const w = wf.data;
    if (!w || loaded.current === w.id + w.status + w.steps.length + w.name) return;
    loaded.current = w.id + w.status + w.steps.length + w.name;
    setName(w.name); setDescription(w.description ?? ""); setTriggerType(w.triggerType); setGoal(w.goalEventType ?? "");
    setDelayMinutes(String((w.triggerConfig as { delayMinutes?: number }).delayMinutes ?? 60)); setCron(String((w.triggerConfig as { cron?: string }).cron ?? ""));
    setSteps(toUi(w)); setDirty(false);
  }, [wf.data]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const touch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setDirty(true); };
  const move = (i: number, dir: -1 | 1) => { setSteps((s) => { const j = i + dir; if (j < 0 || j >= s.length) return s; const n = [...s]; [n[i], n[j]] = [n[j]!, n[i]!]; return n; }); setDirty(true); };
  const addStep = (t: StepType) => { setSteps((s) => [...s, { key: newKey(), stepType: t, config: defaults(t) }]); setDirty(true); };

  const triggerConfig = () => (triggerType === "CART_ABANDONED" ? { delayMinutes: Math.max(1, Number(delayMinutes) || 60) } : triggerType === "SCHEDULED" ? { cron } : {});
  const save = async () => {
    if (name.trim().length < 2) { addToast("Give the workflow a name", "error"); return; }
    setSaving(true);
    const body = { name: name.trim(), description: description.trim() || undefined, triggerType, triggerConfig: triggerConfig(), goalEventType: goal || undefined, steps: toApi(steps) };
    const r = id ? await updateWorkflow(id, body) : await createWorkflow(body);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    setDirty(false);
    addToast(id ? "Workflow saved" : "Workflow saved as draft", "success");
    if (id) { loaded.current = null; await wf.mutate(); } else router.replace(`/automation/workflows/${r.data.id}`);
  };

  const w = wf.data;
  if (id && wf.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64" /></div>;
  if (id && (wf.error || !w)) return <p role="alert" className="text-error">{(wf.error as Error | undefined)?.message ?? "Workflow not found"}</p>;

  const hasEnd = steps.some((s) => s.stepType === "END");
  const trig = TRIGGERS.find((t) => t.value === triggerType);
  return (
    <>
      <PageHeader title={id ? name || "Workflow" : "New workflow"} subtitle={id ? `${statusLabel(w!.status)}${w!.isBuiltIn ? " · built-in" : ""}` : "Saved as a draft first; activate when you're ready."}
        actions={<>
          <Button asChild variant="outline"><Link href="/automation">Back</Link></Button>
          {id && w && w.status !== "ARCHIVED" && <RequireRole role={["ADMIN"]}><Button variant="outline" disabled={dirty} title={dirty ? "Save your changes first" : undefined} onClick={() => setStatusAction(w.status === "ACTIVE" ? "paused" : "active")}>{w.status === "ACTIVE" ? "Pause" : "Activate"}</Button></RequireRole>}
          <RequireRole role={["ADMIN", "MANAGER"]}><Button loading={saving} disabled={saving} onClick={save}>{id ? "Save changes" : "Save as draft"}</Button></RequireRole>
        </>} />

      {w && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {([["Enrolled", w.stats.total], ["Active", w.stats.active], ["Completed", w.stats.completed], ["Exited", w.stats.exited], ["Failed", w.stats.failed], ["Goal rate", `${w.stats.goalRate}%`]] as const).map(([l, v]) => <div key={l} className="card p-3"><p className="text-xs text-zinc-500">{l}</p><p className="font-display text-xl font-extrabold text-secondary">{v}</p></div>)}
        </div>
      )}

      <section className="card mb-5 space-y-4 p-5">
        <h2 className="font-display text-lg font-bold">1. Trigger</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Input label="Name" value={name} onChange={(e) => touch(setName)(e.target.value)} maxLength={120} />
          <Select label="Trigger" value={triggerType} onChange={(e) => touch(setTriggerType)(e.target.value as TriggerType)}>
            {TRIGGERS.map((t) => <option key={t.value} value={t.value} disabled={!t.supported && t.value !== w?.triggerType}>{t.label}</option>)}
          </Select>
        </div>
        <Textarea label="Description" rows={2} value={description} onChange={(e) => touch(setDescription)(e.target.value)} maxLength={500} />
        {trig && <p className="text-sm text-zinc-500">{trig.hint}</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {triggerType === "CART_ABANDONED" && <Input label="Check the cart after (minutes)" type="number" min={1} value={delayMinutes} onChange={(e) => touch(setDelayMinutes)(e.target.value)} hint="If the cart still has items after this long, the customer is enrolled. Any Wait step then adds to this." />}
          {triggerType === "SCHEDULED" && <Input label="Cron expression" value={cron} onChange={(e) => touch(setCron)(e.target.value)} hint="Scheduled triggers are not executed yet." />}
          <Select label="Goal (conversion)" value={goal} onChange={(e) => touch(setGoal)(e.target.value)} hint="Customers who reach the goal after enrolling are counted as converted, and aren't messaged again by this run."><option value="">None</option><option value="PURCHASE">Purchase</option></Select>
        </div>
      </section>

      <section className="card mb-5 space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold">2. Steps</h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-48"><Select aria-label="Step type" value={addType} onChange={(e) => setAddType(e.target.value as StepType)}>{ADDABLE.map((t) => <option key={t} value={t}>{STEP_LABELS[t]}</option>)}</Select></div>
            <Button variant="outline" onClick={() => addStep(addType)}>Add Step</Button>
            <Button variant={hasEnd ? "outline" : "primary"} onClick={() => addStep("END")}>Add END step</Button>
          </div>
        </div>
        {steps.length === 0 ? <p className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500">No steps yet. Add a step, and finish with an END step.</p> : (
          <ol className="space-y-3">{steps.map((s, i) => (
            <StepCard key={s.key} step={s} index={i} total={steps.length} all={steps} templates={templates.data ?? []} segments={segments.data ?? []}
              onChange={(cfg) => { setSteps((all) => all.map((x) => (x.key === s.key ? { ...x, config: cfg } : x))); setDirty(true); }}
              onMove={(d) => move(i, d)} onRemove={() => { setSteps((all) => all.filter((x) => x.key !== s.key)); setDirty(true); }} />
          ))}</ol>
        )}
        {!hasEnd && steps.length > 0 && <p className="text-sm text-amber-700">Add an END step before activating.</p>}
      </section>

      {w && (
        <section className="mb-5">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-display text-lg font-bold">Recent enrollments</h2>
            <RequireRole role={["ADMIN"]}><Button variant="outline" onClick={() => setTrigOpen(true)}>Trigger manually</Button></RequireRole></div>
          <DataTable columns={enrollmentCols} data={w.recentEnrollments} getRowId={(e) => e.id} emptyTitle="No enrollments yet" emptyText="Customers appear here once the trigger fires or you enroll a segment." />
        </section>
      )}

      <ConfirmDialog open={!!statusAction} onOpenChange={(o) => !o && setStatusAction(null)} title={statusAction === "active" ? "Activate this workflow?" : "Pause this workflow?"} confirmLabel={statusAction === "active" ? "Activate" : "Pause"}
        description={statusAction === "active" ? "It will start enrolling customers and sending WhatsApp messages to those who opted in." : "In-flight enrollments exit at their next step; nobody new is enrolled."}
        onConfirm={async () => { if (!id || !statusAction) return; const r = await setWorkflowStatus(id, statusAction); if (r.error) { addToast(r.error.message, "error"); return; } addToast(statusAction === "active" ? "Workflow activated" : "Workflow paused", "success"); loaded.current = null; await wf.mutate(); }} />

      <Modal open={trigOpen} onOpenChange={setTrigOpen} title="Trigger manually" description="Enroll every active member of a segment now. Customers already in this workflow are skipped. Messages still only go to opted-in customers.">
        <div className="space-y-3">
          <Select label="Segment" value={trigSegment} onChange={(e) => setTrigSegment(e.target.value)}><option value="">Select a segment…</option>{(segments.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.memberCount}){s.isAutoManaged ? " · Auto-managed" : ""}</option>)}</Select>
          <Input label="Coupon code (optional)" value={trigCoupon} onChange={(e) => setTrigCoupon(e.target.value)} hint="Available to steps as {{coupon.code}}." />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTrigOpen(false)}>Cancel</Button>
            <Button loading={trigBusy} disabled={!trigSegment || trigBusy} onClick={async () => {
              if (!id) return;
              setTrigBusy(true);
              const r = await triggerWorkflow(id, { segmentId: trigSegment, ...(trigCoupon.trim() ? { couponCode: trigCoupon.trim() } : {}) });
              setTrigBusy(false);
              if (r.error) { addToast(r.error.message, "error"); return; }
              addToast(`Enrolled ${r.data.enrolled}, skipped ${r.data.skipped}`, "success");
              setTrigOpen(false); loaded.current = null; await wf.mutate();
            }}>Enroll segment</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
