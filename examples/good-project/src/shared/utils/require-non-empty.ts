import type { Result } from "../types/result";

export function requireNonEmpty(value: string, field: string): Result<string> {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: `${field} is empty` };
  }

  return { ok: true, value: trimmed };
}
