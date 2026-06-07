import type { Result } from "../shared/types/result";
import { requireNonEmpty } from "../shared/utils/require-non-empty";

export type Order = {
  id: string;
  quantity: number;
};

export function createOrder(id: string, quantity: number): Result<Order> {
  const idResult = requireNonEmpty(id, "id");
  if (!idResult.ok) {
    return idResult;
  }

  if (quantity < 1 || quantity > 99) {
    return { ok: false, reason: "quantity boundary" };
  }

  return { ok: true, value: { id: idResult.value, quantity } };
}
