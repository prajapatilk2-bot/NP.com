import { registerAs } from "@nestjs/config";

export default registerAs("razorpay", () => ({
  keyId: process.env.RAZORPAY_KEY_ID || undefined,
  keySecret: process.env.RAZORPAY_KEY_SECRET || undefined,
  webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || undefined,
}));
