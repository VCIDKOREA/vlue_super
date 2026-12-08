/**
 * 개인 DCC — VLUE가 지정한 순서·목록 틀 안에서만 입력·저장.
 * 공식계정 DCC 카탈로그와 분리.
 */

export type PersonalDccFieldKey =
  | "name"
  | "displayName"
  | "title"
  | "jobTitle"
  | "department"
  | "organization"
  | "companyName"
  | "phone"
  | "email"
  | "website"
  | "fax"
  | "address"
  | "addressDetail"
  | "hqAddress"
  | "workplaceAddress"
  | "workplaceVerified"
  | "companyIntro"
  | "salesContent"
  | "customBackText"
  | "photoUrl"
  | "titlePhotoUrl"
  | "logoUrl"
  | "photoFocus"
  | "activityName"
  | "accountType"
  | "bankName"
  | "accountNumber"
  | "accountHolder"
  | "isGroupVerified"
  | "accountGroupDocName";

export type PersonalDccFieldDef = {
  key: PersonalDccFieldKey;
  labelKo: string;
  order: number;
  required: boolean;
  maxLength?: number;
};

/** 고정 순서·허용 키 — 이 목록 외 키는 저장하지 않음 */
export const PERSONAL_DCC_FIELD_CATALOG: readonly PersonalDccFieldDef[] = [
  { key: "name", labelKo: "이름", order: 1, required: false, maxLength: 120 },
  { key: "displayName", labelKo: "표시 이름", order: 2, required: false, maxLength: 120 },
  { key: "title", labelKo: "직함", order: 3, required: false, maxLength: 120 },
  { key: "jobTitle", labelKo: "직함(별칭)", order: 4, required: false, maxLength: 120 },
  { key: "department", labelKo: "부서", order: 5, required: false, maxLength: 120 },
  { key: "organization", labelKo: "소속/회사", order: 6, required: false, maxLength: 200 },
  { key: "companyName", labelKo: "회사명(별칭)", order: 7, required: false, maxLength: 200 },
  { key: "phone", labelKo: "연락처", order: 8, required: false, maxLength: 40 },
  { key: "email", labelKo: "이메일", order: 9, required: false, maxLength: 160 },
  { key: "website", labelKo: "웹사이트", order: 10, required: false, maxLength: 300 },
  { key: "fax", labelKo: "팩스", order: 11, required: false, maxLength: 40 },
  { key: "address", labelKo: "주소", order: 12, required: false, maxLength: 300 },
  { key: "addressDetail", labelKo: "상세주소", order: 13, required: false, maxLength: 120 },
  { key: "hqAddress", labelKo: "본사 주소", order: 14, required: false, maxLength: 300 },
  { key: "workplaceAddress", labelKo: "근무지 주소", order: 15, required: false, maxLength: 300 },
  { key: "workplaceVerified", labelKo: "근무지 인증", order: 16, required: false },
  { key: "companyIntro", labelKo: "소개", order: 17, required: false, maxLength: 2000 },
  { key: "salesContent", labelKo: "안내/영업 문구", order: 18, required: false, maxLength: 2000 },
  { key: "customBackText", labelKo: "뒷면 추가 문구", order: 19, required: false, maxLength: 2000 },
  { key: "photoUrl", labelKo: "사진", order: 20, required: false, maxLength: 2000 },
  { key: "titlePhotoUrl", labelKo: "직함 사진", order: 21, required: false, maxLength: 2000 },
  { key: "logoUrl", labelKo: "로고", order: 22, required: false, maxLength: 2000 },
  { key: "photoFocus", labelKo: "사진 포커스", order: 23, required: false, maxLength: 40 },
  { key: "activityName", labelKo: "활동명", order: 24, required: false, maxLength: 80 },
  { key: "accountType", labelKo: "계좌 유형", order: 25, required: false, maxLength: 40 },
  { key: "bankName", labelKo: "은행명", order: 26, required: false, maxLength: 80 },
  { key: "accountNumber", labelKo: "계좌번호", order: 27, required: false, maxLength: 64 },
  { key: "accountHolder", labelKo: "예금주", order: 28, required: false, maxLength: 80 },
  { key: "isGroupVerified", labelKo: "단체 계좌 인증", order: 29, required: false },
  { key: "accountGroupDocName", labelKo: "단체 증빙명", order: 30, required: false, maxLength: 120 }
] as const;

const PERSONAL_KEY_SET = new Set(
  PERSONAL_DCC_FIELD_CATALOG.map((f) => f.key as string)
);

export type PersonalDccValidationIssue = {
  key: string;
  code: "unknown_field" | "required" | "max_length" | "invalid_type";
  message: string;
};

/**
 * 허용 키만 남기고 검증.
 * unknown 키는 저장에서 제외(이슈로 기록). 필수/길이 위반 시 ok:false.
 */
export function sanitizePersonalDccSnapshot(
  input: Record<string, unknown> | null | undefined
):
  | { ok: true; snapshot: Record<string, unknown>; strippedKeys: string[] }
  | { ok: false; issues: PersonalDccValidationIssue[]; strippedKeys: string[] } {
  const issues: PersonalDccValidationIssue[] = [];
  const snapshot: Record<string, unknown> = {};
  const strippedKeys: string[] = [];
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};

  for (const key of Object.keys(src)) {
    if (!PERSONAL_KEY_SET.has(key)) {
      strippedKeys.push(key);
      issues.push({
        key,
        code: "unknown_field",
        message: `개인 DCC 허용 목록에 없는 항목은 저장되지 않습니다: ${key}`
      });
    }
  }

  for (const def of PERSONAL_DCC_FIELD_CATALOG) {
    const raw = src[def.key];
    if (raw == null || raw === "") {
      if (def.required) {
        const alt =
          def.key === "name" ? src.displayName : def.key === "displayName" ? src.name : null;
        if (alt == null || alt === "") {
          issues.push({
            key: def.key,
            code: "required",
            message: `${def.labelKo}은(는) 필수입니다.`
          });
        }
      }
      continue;
    }
    if (typeof raw === "boolean") {
      snapshot[def.key] = raw;
      continue;
    }
    if (typeof raw !== "string" && typeof raw !== "number") {
      issues.push({
        key: def.key,
        code: "invalid_type",
        message: `${def.labelKo} 형식이 올바르지 않습니다.`
      });
      continue;
    }
    const value = String(raw).trim();
    if (def.maxLength && value.length > def.maxLength) {
      issues.push({
        key: def.key,
        code: "max_length",
        message: `${def.labelKo}은(는) ${def.maxLength}자 이하여야 합니다.`
      });
      continue;
    }
    snapshot[def.key] = value;
  }

  const hard = issues.filter((i) => i.code !== "unknown_field");
  if (hard.length) return { ok: false, issues, strippedKeys };
  return { ok: true, snapshot, strippedKeys };
}
