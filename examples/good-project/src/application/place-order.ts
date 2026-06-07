import { createOrder } from "../domain/order";
import type { OrderRepository } from "./ports/order-repository";
import type { Result } from "../shared/types/result";

export function placeOrder(id: string | null, quantity: number, repository: OrderRepository): Result<string> {
  if (id === null) {
    return { ok: false, reason: "id is null" };
  }

  const order = createOrder(id, quantity);
  if (!order.ok) {
    return order;
  }

  const saved = repository.save(order.value);
  if (!saved.ok) {
    return saved;
  }

  return { ok: true, value: saved.value.id };
}
