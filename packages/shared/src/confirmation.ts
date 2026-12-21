import type { PreviewView } from "./schemas";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/**
 * Everything a person needs to know before agreeing to an order, in plain text. It is built from
 * the stored preview, never by a model, so it cannot leave anything out or get a price wrong.
 */
export function confirmationText(p: Omit<PreviewView, "confirmation_text" | "next_step">): string {
  return [
    `Your order from ${p.restaurant.name}:`,
    ...p.items.map((i) => `- ${i.quantity} x ${i.name} at ${rupees(i.unit_price)} each = ${rupees(i.line_total)}`),
    "",
    `Items: ${rupees(p.subtotal)}. Delivery: ${p.delivery_fee ? rupees(p.delivery_fee) : "free"}. Total: ${rupees(p.total)}.`,
    `Deliver to: ${[p.delivery_address.line, p.delivery_address.city].filter(Boolean).join(", ")}. Arrives in about ${p.eta_minutes} minutes.`,
    "",
    p.approved
      ? 'Reply "yes" to place this order, or say what to change.'
      : `This total needs your own approval first, at ${p.approval_url}. After approving it, reply "yes" to place this order, or say what to change.`,
  ].join("\n");
}
