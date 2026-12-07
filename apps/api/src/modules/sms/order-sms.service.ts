import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { SmsService } from "./sms.service";

const frontend = () => (process.env.FRONTEND_URL ?? "http://localhost:3000").split(",")[0]!.trim().replace(/\/+$/, "");

/** Builds the SMS for an order lifecycle event and sends it once. Fire-and-forget: NEVER throws, never delays the caller. */
@Injectable()
export class OrderSmsService {
  private readonly logger = new Logger(OrderSmsService.name);
  constructor(private readonly prisma: PrismaClient, private readonly sms: SmsService) {}

  notify(orderId: string, event: "order_confirmed" | "order_shipped" | "order_ofd" | "order_delivered"): void {
    void this.run(orderId, event).catch((e: Error) => this.logger.warn(`order SMS failed (${event}): ${e.message}`));
  }

  private async run(orderId: string, event: "order_confirmed" | "order_shipped" | "order_ofd" | "order_delivered") {
    if (!(await this.sms.active())) return; // cheap exit when SMS is off
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, include: { customer: { select: { phone: true } }, shipment: true } });
    if (!o) return;
    const addr = (o.shippingAddress ?? {}) as { phone?: string };
    const phone = addr.phone || o.customer?.phone || o.guestPhone;
    if (!phone) return;
    const vars = {
      orderId: o.orderNumber, amount: Number(o.totalAmount).toFixed(2), courier: o.shipment?.courierName ?? "our courier partner", awb: o.shipment?.awb ?? "",
      trackingUrl: o.shipment?.trackingUrl || `${frontend()}/track-order`, reviewUrl: `${frontend()}/account/orders/${o.orderNumber}`,
    };
    await this.sms.sendEvent(event, phone, vars, o.id);
    // COD: the courier collects cash on delivery day → reminder alongside "out for delivery".
    if (event === "order_ofd" && o.paymentMethod !== "PREPAID") await this.sms.sendEvent("cod_reminder", phone, vars, o.id);
  }
}
