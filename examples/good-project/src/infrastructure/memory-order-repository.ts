import type { Order } from "../domain/order";
import type { OrderRepository } from "../application/ports/order-repository";
import type { Result } from "../shared/types/result";

export function createMemoryOrderRepository(): OrderRepository {
  const savedOrders = new Map<string, Order>();

  return {
    save(order) {
      if (savedOrders.has(order.id)) {
        return { ok: false, reason: "duplicate order failure" };
      }

      savedOrders.set(order.id, order);
      return { ok: true, value: order };
    }
  };
}
