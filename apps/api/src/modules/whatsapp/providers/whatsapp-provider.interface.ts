export interface SendMessageOpts { language?: string; /** NutroPact template name (our DB key) — used by AiSensy to look up the campaign. */ name?: string }

export interface IWhatsAppProvider {
  readonly id: "meta" | "aisensy" | "wati" | "interakt";
  isConfigured(): Promise<boolean>;
  /** Template message. `to` = digits with country code (91XXXXXXXXXX). Resolves with the provider's message id when it returns one. */
  sendMessage(to: string, templateName: string, variables: string[], opts?: SendMessageOpts): Promise<{ messageId?: string }>;
  /** Free text (only deliverable inside the 24h window) — used for CRITICAL admin security alerts. */
  sendText(to: string, text: string): Promise<void>;
}

export class WhatsAppUnsupportedError extends Error {}

/** 10-digit national number from "+91…"/"91…"/"0…" input. */
export const nationalNumber = (digits: string) => digits.replace(/\D/g, "").replace(/^0+/, "").replace(/^91(?=\d{10}$)/, "");
