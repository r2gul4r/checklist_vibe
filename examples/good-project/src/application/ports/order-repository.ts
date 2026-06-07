import type { Order } from "../../domain/order";
import type { Result } from "../../shared/types/result";

export interface OrderRepository {
  save(order: Order): Result<Order>;
}
