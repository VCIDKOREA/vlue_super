/**
 * 공식계정 DCC — VLUÉ 템플릿 내 선택형 목록 + [기타] 커스텀 타이틀/본문.
 * 공개 목록 역할([대표자] 등) → 전화번호 매핑.
 */

export type OfficialDccCatalogKey =
  | "company_name"
  | "dept_intro"
  | "customer_center"
  | "rep_email"
  | "biz_registration_no"
  | "address"
  | "company_account_info"
  | "custom_other";

export type OfficialDccCatalogItemDef = {
  key: OfficialDccCatalogKey;
  labelKo: string;
  /** 상호는 사업자 인증 후 고정 — 값 수정 불가 */
  lockedValueFromBizVerify?: boolean;
  allowsCustomTitle: boolean;
  order: number;
};

export const OFFICIAL_DCC_CATALOG: readonly OfficialDccCatalogItemDef[] = [
  {
    key: "company_name",
    labelKo: "상호",
    lockedValueFromBizVerify: true,
    allowsCustomTitle: false,
    order: 1
  },
  {
    key: "dept_intro",
    labelKo: "관리부서소개",
    allowsCustomTitle: false,
    order: 2
  },
  {
    key: "customer_center",
    labelKo: "고객센터",
    allowsCustomTitle: false,
    order: 3
  },
  {
    key: "rep_email",
    labelKo: "대표이메일",
    allowsCustomTitle: false,
    order: 4
  },
  {
    key: "biz_registration_no",
    labelKo: "회사 사업자번호",
    allowsCustomTitle: false,
    order: 5
  },
  {
    key: "address",
    labelKo: "주소",
    allowsCustomTitle: false,
    order: 6
  },
  {
    key: "company_account_info",
    labelKo: "회사 계좌 안내",
    allowsCustomTitle: false,
    order: 7
  },
  {
    key: "custom_other",
    labelKo: "기타",
    allowsCustomTitle: true,
    order: 99
  }
] as const;

/** 저장된 공식 DCC 필드 행 */
export type OfficialDccFieldRow = {
  key: OfficialDccCatalogKey;
  /** [기타]일 때 관리자가 입력한 제목 */
  customTitle?: string;
  body: string;
  sortOrder: number;
  enabled: boolean;
};

/** 공개 목록 역할 — 전화번호 매핑 */
export type OfficialPublicDirectoryRoleKey =
  | "representative"
  | "consulting"
  | "customer_center"
  | "custom";

export type OfficialPublicDirectoryRoleDef = {
  key: OfficialPublicDirectoryRoleKey;
  labelKo: string;
  /** UI/송출 브래킷 표기 */
  bracketLabelKo: string;
  allowsCustomLabel: boolean;
};

export const OFFICIAL_PUBLIC_DIRECTORY_ROLES: readonly OfficialPublicDirectoryRoleDef[] = [
  {
    key: "representative",
    labelKo: "대표자",
    bracketLabelKo: "[대표자]",
    allowsCustomLabel: false
  },
  {
    key: "consulting",
    labelKo: "상담문의",
    bracketLabelKo: "[상담문의]",
    allowsCustomLabel: false
  },
  {
    key: "customer_center",
    labelKo: "고객센터",
    bracketLabelKo: "[고객센터]",
    allowsCustomLabel: false
  },
  {
    key: "custom",
    labelKo: "직접입력",
    bracketLabelKo: "[직접입력]",
    allowsCustomLabel: true
  }
] as const;

export type OfficialPublicDirectoryEntry = {
  roleKey: OfficialPublicDirectoryRoleKey;
  /** roleKey=custom 일 때 */
  customLabel?: string;
  phoneE164: string;
  phoneDigits: string;
  sortOrder: number;
  enabled: boolean;
};

export type OfficialDccFieldsValidationIssue = {
  index?: number;
  code:
    | "unknown_key"
    | "company_name_immutable"
    | "custom_title_required"
    | "body_required"
    | "duplicate_key";
  message: string;
};

const CATALOG_BY_KEY = new Map(OFFICIAL_DCC_CATALOG.map((c) => [c.key, c]));

export function validateOfficialDccFieldRows(
  rows: OfficialDccFieldRow[],
  opts: { lockedCompanyName: string }
): { ok: true; rows: OfficialDccFieldRow[] } | { ok: false; issues: OfficialDccFieldsValidationIssue[] } {
  const issues: OfficialDccFieldsValidationIssue[] = [];
  const seen = new Set<string>();
  const out: OfficialDccFieldRow[] = [];

  rows.forEach((row, index) => {
    const def = CATALOG_BY_KEY.get(row.key);
    if (!def) {
      issues.push({
        index,
        code: "unknown_key",
        message: `알 수 없는 공식 DCC 항목: ${row.key}`
      });
      return;
    }
    const dedupeKey = row.key === "custom_other" ? `custom_other:${row.customTitle || index}` : row.key;
    if (row.key !== "custom_other" && seen.has(dedupeKey)) {
      issues.push({ index, code: "duplicate_key", message: `${def.labelKo} 항목이 중복됩니다.` });
      return;
    }
    seen.add(dedupeKey);

    if (def.lockedValueFromBizVerify) {
      const locked = String(opts.lockedCompanyName || "").trim();
      if (!locked) {
        issues.push({
          index,
          code: "company_name_immutable",
          message: "사업자 인증 후 고정된 상호가 없습니다."
        });
        return;
      }
      if (String(row.body || "").trim() && String(row.body).trim() !== locked) {
        issues.push({
          index,
          code: "company_name_immutable",
          message: "상호명은 사업자번호 인증 후 수정할 수 없습니다."
        });
        return;
      }
      out.push({
        key: row.key,
        body: locked,
        sortOrder: Number.isFinite(row.sortOrder) ? row.sortOrder : def.order,
        enabled: row.enabled !== false
      });
      return;
    }

    if (def.allowsCustomTitle) {
      const title = String(row.customTitle || "").trim();
      if (!title) {
        issues.push({
          index,
          code: "custom_title_required",
          message: "[기타] 항목은 제목(타이틀)이 필요합니다."
        });
        return;
      }
    }

    const body = String(row.body || "").trim();
    if (row.enabled !== false && !body) {
      issues.push({
        index,
        code: "body_required",
        message: `${def.labelKo} 내용을 입력해 주세요.`
      });
      return;
    }

    out.push({
      key: row.key,
      customTitle: def.allowsCustomTitle ? String(row.customTitle || "").trim() : undefined,
      body,
      sortOrder: Number.isFinite(row.sortOrder) ? row.sortOrder : def.order,
      enabled: row.enabled !== false
    });
  });

  if (issues.length) return { ok: false, issues };
  out.sort((a, b) => a.sortOrder - b.sortOrder);
  return { ok: true, rows: out };
}

export function validateOfficialPublicDirectory(
  entries: OfficialPublicDirectoryEntry[]
): { ok: true; entries: OfficialPublicDirectoryEntry[] } | { ok: false; message: string } {
  const roleSet = new Set(OFFICIAL_PUBLIC_DIRECTORY_ROLES.map((r) => r.key));
  const out: OfficialPublicDirectoryEntry[] = [];
  for (const [i, e] of entries.entries()) {
    if (!roleSet.has(e.roleKey)) {
      return { ok: false, message: `알 수 없는 공개 목록 역할(${i}): ${e.roleKey}` };
    }
    const digits = String(e.phoneDigits || e.phoneE164 || "").replace(/\D/g, "");
    if (digits.length < 8) {
      return { ok: false, message: `공개 목록 전화번호가 올바르지 않습니다(${i}).` };
    }
    if (e.roleKey === "custom" && !String(e.customLabel || "").trim()) {
      return { ok: false, message: "직접입력 역할은 라벨이 필요합니다." };
    }
    out.push({
      roleKey: e.roleKey,
      customLabel: e.roleKey === "custom" ? String(e.customLabel || "").trim() : undefined,
      phoneE164: String(e.phoneE164 || "").trim(),
      phoneDigits: digits,
      sortOrder: Number.isFinite(e.sortOrder) ? e.sortOrder : i,
      enabled: e.enabled !== false
    });
  }
  return { ok: true, entries: out };
}
