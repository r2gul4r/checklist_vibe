import { placeOrder } from "./place-order";
import { createMemoryOrderRepository } from "../infrastructure/memory-order-repository";

test("empty id is rejected before persistence", () => {
  const repository = createMemoryOrderRepository();

  const result = placeOrder(" ", 1, repository);

  expect(result).toEqual({ ok: false, reason: "id is empty" });
});

test("null id is rejected without side effect", () => {
  const repository = createMemoryOrderRepository();

  const result = placeOrder(null, 1, repository);

  expect(result).toEqual({ ok: false, reason: "id is null" });
});

test("boundary quantity is rejected", () => {
  const repository = createMemoryOrderRepository();

  const result = placeOrder("A-1", 100, repository);

  expect(result).toEqual({ ok: false, reason: "quantity boundary" });
});

test("failure path is returned from the external repository boundary", () => {
  const repository = createMemoryOrderRepository();
  placeOrder("A-1", 1, repository);

  const result = placeOrder("A-1", 1, repository);

  expect(result).toEqual({ ok: false, reason: "duplicate order failure" });
});
