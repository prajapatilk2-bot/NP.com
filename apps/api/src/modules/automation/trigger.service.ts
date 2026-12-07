import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient, WorkflowStatus, WorkflowTriggerType } from "@nutropact/database";
import { CART_CHECK_DEFAULT_DELAY_MIN, type CartCheckJob } from "./automation.constants";
import { EnrollmentService } from "./enrollment.service";
import { OrderSmsService } from "../sms/order-sms.service";

/**
 * Entry points called from the existing services (cart, orders/payments, auth). Every method is fire-and-forget safe: it never throws
 * and never does workflow work inline — it only queues. A failure here must never affect the storefront request that triggered it.
 */
@Injectable()
export class TriggerService {
  private readonly logger = new Logger(TriggerService.name);
  constructor(private readonly prisma: PrismaClient, private readonly enrollment: EnrollmentService, private readonly orderSms: OrderSmsService) {}

  private async activeWorkflows(triggerType: WorkflowTriggerType) {
    return this.prisma.workflowDefinition.findMany({ where: { status: WorkflowStatus.ACTIVE, triggerType }, select: { id: true, triggerConfig: true } });
  }

  private safe(label: string, fn: () => Promise<void>): void {
    void fn().catch((e: Error) => this.logger.warn(`${label} trigger failed: ${e.message}`));
  }

  /** Customer added something to their cart → schedule an abandonment check per active CART_ABANDONED workflow. */
  onCartItemAdded(customerId: string | undefined): void {
    if (!customerId) return; // anonymous carts can't be messaged: no phone, no consent
    this.safe("cart", async () => {
      for (const w of await this.activeWorkflows(WorkflowTriggerType.CART_ABANDONED)) {
        const mins = Number((w.triggerConfig as { delayMinutes?: unknown } | null)?.delayMinutes);
        const delayMin = Number.isFinite(mins) && mins > 0 ? mins : CART_CHECK_DEFAULT_DELAY_MIN;
        const job: CartCheckJob = { workflowId: w.id, customerId, scheduledAt: Date.now() };
        // Same jobId while one is pending → the first schedule wins (the timer isn't pushed back on every add).
        await this.enrollment.enrollQueue.add("check-cart", job, { delay: delayMin * 60_000, jobId: `cart:${w.id}:${customerId}`, removeOnComplete: true, removeOnFail: 100 });
      }
    });
  }

  /** Worker for "check-cart": enroll only if the cart still has items and the customer hasn't ordered since. */
  async checkCart(job: CartCheckJob): Promise<void> {
    const wf = await this.prisma.workflowDefinition.findFirst({ where: { id: job.workflowId, status: WorkflowStatus.ACTIVE }, select: { id: true } });
    if (!wf) return;
    const items = await this.prisma.cartItem.findMany({ where: { cart: { customerId: job.customerId } }, select: { quantity: true, priceAtAdd: true } });
    if (!items.length) return;
    if (await this.prisma.order.findFirst({ where: { customerId: job.customerId, createdAt: { gte: new Date(job.scheduledAt) } }, select: { id: true } })) return;
    const cartValue = items.reduce((n, i) => n + Number(i.priceAtAdd) * i.quantity, 0);
    await this.enrollment.enqueue({ workflowId: wf.id, customerId: job.customerId, triggerData: { cartValue, cartItemCount: items.reduce((n, i) => n + i.quantity, 0) } });
  }

  /** Payment verified / order confirmed. Safe to call more than once for the same order. */
  fireOrderPlaced(orderId: string): void {
    this.orderSms.notify(orderId, "order_confirmed"); // SMS (deduplicated per order; no-op when SMS is off)
    this.safe("order-placed", async () => {
      const o = await this.prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true, orderNumber: true, totalAmount: true } });
      if (!o?.customerId) return; // guest order: no account, no consent record
      for (const w of await this.activeWorkflows(WorkflowTriggerType.ORDER_PLACED)) {
        await this.enrollment.enqueue({ workflowId: w.id, customerId: o.customerId, triggerData: { orderId, orderNumber: o.orderNumber, orderTotal: Number(o.totalAmount) } }, `order:${orderId}`);
      }
    });
  }

  /** TODO(Step 11): wire up when order fulfilment/delivery tracking exists. Intentionally does nothing yet. */
  fireOrderDelivered(_orderId: string): void { /* stub */ }

  fireCustomerRegistered(customerId: string): void {
    this.safe("registered", async () => {
      for (const w of await this.activeWorkflows(WorkflowTriggerType.CUSTOMER_REGISTERED)) {
        await this.enrollment.enqueue({ workflowId: w.id, customerId, triggerData: { registeredAt: new Date().toISOString() } }, "registered");
      }
    });
  }
}
