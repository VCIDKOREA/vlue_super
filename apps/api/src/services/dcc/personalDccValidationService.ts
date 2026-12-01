/**
 * 개인 DCC 스냅샷 검증 — VLUÉ 고정 순서·목록 틀만 허용.
 * 공식계정 DCC 카탈로그와 분리.
 */
import { sanitizePersonalDccSnapshot } from "@vlue/shared";

export function validateAndSanitizePersonalDccSnapshot(
  input: Record<string, unknown> | null | undefined
) {
  return sanitizePersonalDccSnapshot(input);
}
