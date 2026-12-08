import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CreditCard,
  Lock,
  Megaphone,
  Phone,
  Plus,
  Shield,
  Trash2,
  Users,
  Image as ImageIcon,
  LayoutTemplate
} from "lucide-react";
import { VlueBrandMark } from "../VlueBrandLogo.jsx";
import {
  addOfficialNumber,
  addOfficialStaff,
  completeOfficialBizVerify,
  completeOfficialRepPhoneAuth,
  detectOfficialAdminSurface,
  fetchMyOfficialAccounts,
  fetchOfficialAccount,
  leaveOfficialStaff,
  listOfficialNotifications,
  removeOfficialNumber,
  saveOfficialDccFields,
  saveOfficialPublicDirectory,
  saveOfficialShowcase,
  saveOfficialStripBanner,
  sendOfficialNotification,
  startOfficialAccountSignup,
  submitOfficialApplicationForReview
} from "../../lib/officialAccountApi.js";
import { vlueLoginWithCredentials } from "../../lib/vlueAuthApi.js";
/** 브라우저 번들 — @vlue/shared 배럴(node:crypto) 회피, 정책 SoT와 동일 값 유지 */
type OfficialApplicantRole = "REPRESENTATIVE" | "DELEGATE";
type OfficialOrgType = "BUSINESS" | "INSTITUTION" | "ASSOCIATION";
type OfficialReviewUx = "DRAFT" | "PENDING" | "ACTIVE" | "REJECTED" | "SUSPENDED";

const OFFICIAL_ORG_TYPE_LABELS_KO: Record<OfficialOrgType, string> = {
  BUSINESS: "사업자",
  INSTITUTION: "기관",
  ASSOCIATION: "단체"
};
const OFFICIAL_APPLICANT_ROLE_LABELS_KO: Record<OfficialApplicantRole, string> = {
  REPRESENTATIVE: "대표자 본인",
  DELEGATE: "담당자(위임)"
};

function resolveOfficialAccountReviewUx(status: string | null | undefined): OfficialReviewUx {
  const s = String(status || "");
  if (s === "rejected") return "REJECTED";
  if (s === "suspended") return "SUSPENDED";
  if (s === "active" || s === "comp_approved") return "ACTIVE";
  if (s === "pending_admin_review") return "PENDING";
  return "DRAFT";
}

function isOfficialAccountFullyActive(status: string | null | undefined): boolean {
  return resolveOfficialAccountReviewUx(status) === "ACTIVE";
}

type Props = {
  user?: { email?: string; loginId?: string; id?: string; userId?: string } | null;
  onAuthSuccess?: (user: {
    userId: string;
    loginId: string;
    legalName?: string;
    email: string;
    grade?: "basic" | "certified";
  }) => void;
  onLogout?: () => void;
};

type TabId = "dcc" | "numbers" | "showcase" | "staff" | "notify" | "billing";

const DCC_CATALOG = [
  { key: "company_name", labelKo: "상호", locked: true },
  { key: "dept_intro", labelKo: "관리부서소개", locked: false },
  { key: "customer_center", labelKo: "고객센터", locked: false },
  { key: "rep_email", labelKo: "대표이메일", locked: false },
  { key: "biz_registration_no", labelKo: "회사 사업자번호", locked: false },
  { key: "address", labelKo: "주소", locked: false },
  { key: "company_account_info", labelKo: "회사 계좌 안내", locked: false },
  { key: "custom_other", labelKo: "기타", locked: false, customTitle: true }
] as const;

const PUBLIC_ROLES = [
  { key: "representative", label: "[대표자]", custom: false },
  { key: "consulting", label: "[상담문의]", custom: false },
  { key: "customer_center", label: "[고객센터]", custom: false },
  { key: "custom", label: "[직접입력]", custom: true }
] as const;

type DccRow = {
  key: string;
  customTitle?: string;
  body: string;
  sortOrder: number;
  enabled: boolean;
};

type DirEntry = {
  roleKey: string;
  customLabel?: string;
  phoneE164: string;
  phoneDigits: string;
  sortOrder: number;
  enabled: boolean;
};

/**
 * 공식계정 전용 콘솔 데스크 — 일반 www 홈과 분리된 독립 레이아웃.
 */
export default function OfficialConsoleDesk({
  user,
  onAuthSuccess,
  onLogout
}: Props) {
  const surface = useMemo(() => detectOfficialAdminSurface(), []);
  const isMobile = surface === "mobile_web";

  const [tab, setTab] = useState<TabId>("dcc");
  const [busy, setBusy] = useState(false);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [account, setAccount] = useState<Record<string, unknown> | null>(null);
  const [gateLoginId, setGateLoginId] = useState("");
  const [gatePassword, setGatePassword] = useState("");
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState("");
  const [applyUnlocked, setApplyUnlocked] = useState(false);
  const [numbers, setNumbers] = useState<Array<Record<string, unknown>>>([]);
  const [staff, setStaff] = useState<Array<Record<string, unknown>>>([]);
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);

  /** 가입·인증 폼 */
  const [bizNo, setBizNo] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [repName, setRepName] = useState("");
  const [orgType, setOrgType] = useState<OfficialOrgType>("BUSINESS");
  const [applicantRole, setApplicantRole] = useState<OfficialApplicantRole>("REPRESENTATIVE");
  const [delegationProofUrl, setDelegationProofUrl] = useState("");
  const [delegationProofNote, setDelegationProofNote] = useState("");

  /** DCC 선택형 */
  const [dccRows, setDccRows] = useState<DccRow[]>([]);
  const [addCatalogKey, setAddCatalogKey] = useState("dept_intro");

  /** 공개목록 */
  const [dirEntries, setDirEntries] = useState<DirEntry[]>([]);
  const [dirRole, setDirRole] = useState("representative");
  const [dirPhone, setDirPhone] = useState("");
  const [dirCustomLabel, setDirCustomLabel] = useState("");

  /** 번호 */
  const [newPhone, setNewPhone] = useState("");
  const [newPhoneLabel, setNewPhoneLabel] = useState("");

  /** 쇼케이스·띠배너 */
  const [showcaseIntro, setShowcaseIntro] = useState("");
  const [bannerTitle, setBannerTitle] = useState("");
  const [bannerBody, setBannerBody] = useState("");
  const [bannerImageUrl, setBannerImageUrl] = useState("");
  const [logoUrl, setLogoUrl] = useState("");

  /** 직원·알림 */
  const [staffUserId, setStaffUserId] = useState("");
  const [notifyTitle, setNotifyTitle] = useState("");
  const [notifyBody, setNotifyBody] = useState("");

  const accountId = String(account?.id || "");
  const hasAccount = Boolean(accountId);
  const lockedCompany = String(account?.companyNameLocked || companyName || "");
  const bizVerified = Boolean(account?.bizVerifiedAt);
  const repAuthed = Boolean(account?.repPhoneAuthAt);
  const status = hasAccount ? String(account?.status || "draft") : "";
  const reviewUx = hasAccount ? resolveOfficialAccountReviewUx(status) : null;
  const isFullyActive = isOfficialAccountFullyActive(status);
  const rejectReason = String(account?.adminRejectReason || "");
  const canShowApplyForm =
    applyUnlocked || reviewUx === "DRAFT" || reviewUx === "REJECTED" || (!hasAccount && applyUnlocked);

  const flash = (msg: string) => {
    setOkMsg(msg);
    setError("");
    window.setTimeout(() => setOkMsg(""), 2800);
  };

  const loadAccountBundle = useCallback(async (id: string) => {
    const res = await fetchOfficialAccount(id, surface);
    const acc = res.account as Record<string, unknown>;
    setAccount(acc);
    setNumbers(Array.isArray(acc.numbers) ? (acc.numbers as Array<Record<string, unknown>>) : []);
    setStaff(Array.isArray(acc.staff) ? (acc.staff as Array<Record<string, unknown>>) : []);
    if (acc.orgType === "INSTITUTION" || acc.orgType === "ASSOCIATION" || acc.orgType === "BUSINESS") {
      setOrgType(acc.orgType);
    }
    if (acc.applicantRole === "DELEGATE" || acc.applicantRole === "REPRESENTATIVE") {
      setApplicantRole(acc.applicantRole);
    }
    setDelegationProofUrl(String(acc.delegationProofUrl || ""));
    setDelegationProofNote(String(acc.delegationProofNote || ""));
    setBizNo(String(acc.businessRegistrationNo || ""));
    setCompanyName(String(acc.companyNameLocked || ""));
    setRepName(String(acc.representativeNameOnBizReg || ""));
    const fields = Array.isArray(acc.dccFieldsJson) ? (acc.dccFieldsJson as DccRow[]) : [];
    setDccRows(fields);
    const dirs = Array.isArray(acc.publicDirectoryJson)
      ? (acc.publicDirectoryJson as DirEntry[])
      : [];
    setDirEntries(dirs);
    const showcase = (acc.showcaseStyleJson || {}) as Record<string, unknown>;
    setShowcaseIntro(String(showcase.companyIntro || showcase.intro || ""));
    const banner = (acc.stripBannerJson || {}) as Record<string, unknown>;
    setBannerTitle(String(banner.title || ""));
    setBannerBody(String(banner.body || ""));
    setBannerImageUrl(String(banner.imageUrl || ""));
    setLogoUrl(String(acc.logoUrl || ""));
    try {
      const n = await listOfficialNotifications(id, 30);
      setNotifications(Array.isArray(n.notifications) ? n.notifications : []);
    } catch {
      setNotifications([]);
    }
  }, [surface]);

  const refreshMine = useCallback(async () => {
    if (!user) {
      setAccountsLoaded(false);
      setAccount(null);
      return;
    }
    setBusy(true);
    setError("");
    setAccountsLoaded(false);
    try {
      const res = await fetchMyOfficialAccounts();
      const list = Array.isArray(res.accounts) ? res.accounts : [];
      if (list.length) {
        await loadAccountBundle(String(list[0].id));
        const ux = resolveOfficialAccountReviewUx(String(list[0].status || ""));
        if (ux === "ACTIVE") setTab("dcc");
        if (ux === "DRAFT" || ux === "REJECTED") setApplyUnlocked(true);
      } else {
        setAccount(null);
        setNumbers([]);
        setStaff([]);
        setNotifications([]);
        try {
          const intent = sessionStorage.getItem("vlue_official_intent");
          if (intent === "apply") setApplyUnlocked(true);
        } catch {
          /* ignore */
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "공식계정 조회 실패");
      setAccount(null);
    } finally {
      setBusy(false);
      setAccountsLoaded(true);
    }
  }, [user, loadAccountBundle]);

  useEffect(() => {
    void refreshMine();
  }, [refreshMine]);

  const submitOfficialGateLogin = async () => {
    setGateError("");
    setGateBusy(true);
    try {
      sessionStorage.setItem("vlue_after_login_view", "official-console");
      sessionStorage.setItem("vlue_auth_audience", "official");
      sessionStorage.setItem("vlue_official_intent", "login");
      const result = await vlueLoginWithCredentials({
        loginId: gateLoginId,
        password: gatePassword
      });
      if (!result.ok) {
        setGateError(result.error || "로그인에 실패했습니다.");
        return;
      }
      onAuthSuccess?.(result.user);
    } catch {
      setGateError("서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setGateBusy(false);
    }
  };

  const onStartSignup = async () => {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const res = await startOfficialAccountSignup({
        businessRegistrationNo: bizNo,
        proposedCompanyName: companyName,
        representativeNameOnBizReg: repName,
        surface,
        orgType,
        applicantRole,
        delegationProofUrl: delegationProofUrl || null,
        delegationProofNote: delegationProofNote || null
      });
      setAccount(res.account);
      flash("신청 초안이 생성되었습니다. 증빙 인증을 진행해 주세요.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "신청 시작 실패");
    } finally {
      setBusy(false);
    }
  };

  const onBizVerify = async () => {
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      const res = await completeOfficialBizVerify(accountId, {
        verifiedCompanyName: lockedCompany || companyName,
        representativeNameOnBizReg: repName || String(account?.representativeNameOnBizReg || "")
      });
      setAccount(res.account);
      flash("사업자 인증 완료 · 상호명이 고정되었습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "사업자 인증 실패");
    } finally {
      setBusy(false);
    }
  };

  const onRepAuth = async () => {
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      const res = await completeOfficialRepPhoneAuth(accountId);
      setAccount(res.account);
      flash("대표자 인증 완료 · 신청서가 제출되었습니다. VLUE 관리자 승인을 기다려 주세요.");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "대표자 인증 실패 (PASS 본인인증 실명 = 사업자등록증 대표자명)"
      );
    } finally {
      setBusy(false);
    }
  };

  const onSubmitReview = async () => {
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      const res = await submitOfficialApplicationForReview(accountId, {
        orgType,
        applicantRole,
        delegationProofUrl: delegationProofUrl || null,
        delegationProofNote: delegationProofNote || null
      });
      setAccount(res.account);
      flash("신청서가 제출되었습니다. VLUE 관리자 승인 대기 중입니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "신청서 제출 실패");
    } finally {
      setBusy(false);
    }
  };

  const addDccField = () => {
    const def = DCC_CATALOG.find((c) => c.key === addCatalogKey);
    if (!def) return;
    if (def.key !== "custom_other" && dccRows.some((r) => r.key === def.key)) {
      setError("이미 추가된 항목입니다.");
      return;
    }
    setDccRows((prev) => [
      ...prev,
      {
        key: def.key,
        customTitle: def.customTitle ? "" : undefined,
        body: def.key === "company_name" ? lockedCompany : "",
        sortOrder: prev.length + 1,
        enabled: true
      }
    ]);
    setError("");
  };

  const saveDcc = async () => {
    if (!accountId) return;
    setBusy(true);
    try {
      const rows = dccRows.map((r, i) =>
        r.key === "company_name"
          ? { ...r, body: lockedCompany, sortOrder: i + 1 }
          : { ...r, sortOrder: i + 1 }
      );
      const res = await saveOfficialDccFields(accountId, rows);
      setAccount(res.account);
      flash("공식계정 DCC가 저장되었습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "DCC 저장 실패");
    } finally {
      setBusy(false);
    }
  };

  const saveDirectory = async () => {
    if (!accountId) return;
    setBusy(true);
    try {
      const res = await saveOfficialPublicDirectory(accountId, dirEntries);
      setAccount(res.account);
      flash("공개 목록이 저장되었습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "공개 목록 저장 실패");
    } finally {
      setBusy(false);
    }
  };

  const addDirectoryRow = () => {
    const digits = dirPhone.replace(/\D/g, "");
    if (digits.length < 8) {
      setError("전화번호를 확인해 주세요.");
      return;
    }
    if (dirRole === "custom" && !dirCustomLabel.trim()) {
      setError("직접입력 라벨이 필요합니다.");
      return;
    }
    setDirEntries((prev) => [
      ...prev,
      {
        roleKey: dirRole,
        customLabel: dirRole === "custom" ? dirCustomLabel.trim() : undefined,
        phoneE164: dirPhone.trim(),
        phoneDigits: digits,
        sortOrder: prev.length,
        enabled: true
      }
    ]);
    setDirPhone("");
    setDirCustomLabel("");
    setError("");
  };

  const onAddNumber = async () => {
    if (!accountId) return;
    setBusy(true);
    try {
      const res = await addOfficialNumber(accountId, {
        rawPhone: newPhone,
        label: newPhoneLabel || undefined,
        isPrimary: numbers.length === 0
      });
      setNumbers((prev) => [...prev.filter((n) => n.id !== res.number?.id), res.number]);
      setNewPhone("");
      setNewPhoneLabel("");
      flash("번호가 등록되었습니다. 어느 번호로 조회돼도 동일 공식 DCC가 매칭됩니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "번호 등록 실패");
    } finally {
      setBusy(false);
    }
  };

  const onRemoveNumber = async (numberId: string) => {
    if (!accountId) return;
    setBusy(true);
    try {
      await removeOfficialNumber(accountId, numberId);
      setNumbers((prev) =>
        prev.map((n) => (n.id === numberId ? { ...n, enabled: false } : n))
      );
      flash("번호가 비활성화되었습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "번호 삭제 실패");
    } finally {
      setBusy(false);
    }
  };

  const saveShowcaseBanner = async () => {
    if (!accountId) return;
    setBusy(true);
    try {
      await saveOfficialShowcase(accountId, {
        companyIntro: showcaseIntro,
        intro: showcaseIntro,
        __vlueTemplateShell: true,
        __preventStripBannerCrop: true
      });
      await saveOfficialStripBanner(accountId, {
        stripBannerJson: {
          title: bannerTitle,
          body: bannerBody,
          imageUrl: bannerImageUrl
        },
        logoUrl: logoUrl || null
      });
      flash("쇼케이스·띠배너·로고가 저장되었습니다.");
      await loadAccountBundle(accountId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장 실패");
    } finally {
      setBusy(false);
    }
  };

  const onAddStaff = async () => {
    if (!accountId || !staffUserId.trim()) return;
    setBusy(true);
    try {
      await addOfficialStaff(accountId, { memberUserId: staffUserId.trim(), role: "STAFF" });
      flash("직원이 등록되었습니다. 회사 띠배너·로고가 통일 적용됩니다.");
      setStaffUserId("");
      await loadAccountBundle(accountId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "직원 등록 실패");
    } finally {
      setBusy(false);
    }
  };

  const onLeaveStaff = async (memberUserId: string) => {
    if (!accountId) return;
    setBusy(true);
    try {
      await leaveOfficialStaff(accountId, memberUserId);
      flash("소속 해제 · 회사 배너/로고 연동이 회수되었습니다.");
      await loadAccountBundle(accountId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "소속 해제 실패");
    } finally {
      setBusy(false);
    }
  };

  const onSendNotify = async () => {
    if (!accountId) return;
    setBusy(true);
    try {
      await sendOfficialNotification(accountId, {
        title: notifyTitle,
        body: notifyBody
      });
      setNotifyTitle("");
      setNotifyBody("");
      flash("조직 알림이 발송·기록되었습니다.");
      const n = await listOfficialNotifications(accountId, 30);
      setNotifications(Array.isArray(n.notifications) ? n.notifications : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "알림 발송 실패");
    } finally {
      setBusy(false);
    }
  };

  const tabs: { id: TabId; label: string }[] = [
    { id: "dcc", label: "공식 DCC·미니홈" },
    { id: "numbers", label: "공개 목록·번호" },
    { id: "showcase", label: "쇼케이스·띠배너·로고" },
    { id: "staff", label: "직원 관리" },
    { id: "notify", label: "조직 알림" },
    { id: "billing", label: "구독·결제" }
  ];

  const shellPad = isMobile ? "px-3 py-4" : "px-6 py-8 sm:px-8";
  const card = "rounded-2xl border border-slate-200 bg-white shadow-sm";

  /** 1) 미인증 — 전용 가로형 로그인 관문 (일반 홈 UI 없음) */
  if (!user) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-950 px-4 py-10">
        <form
          className="flex w-full max-w-[860px] overflow-hidden rounded-[28px] border border-slate-700 bg-slate-900 shadow-2xl"
          onSubmit={(e) => {
            e.preventDefault();
            void submitOfficialGateLogin();
          }}
        >
          <aside className="hidden w-[42%] shrink-0 flex-col justify-center border-r border-slate-700 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-8 py-10 sm:flex">
            <VlueBrandMark size={40} className="text-white" />
            <p className="mt-5 text-[11px] font-bold uppercase tracking-widest text-amber-400">
              VLUE Official Console
            </p>
            <h1 className="mt-2 text-[24px] font-black text-white">공식계정 콘솔</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-400" style={{ wordBreak: "keep-all" }}>
              승인된 공식계정만 접근할 수 있습니다. SNS 연동 로그인은 사용할 수 없습니다.
            </p>
          </aside>

          <div className="min-w-0 flex-1 px-5 py-7 sm:px-8 sm:py-9">
            <div className="sm:hidden">
              <p className="text-center text-[11px] font-bold uppercase tracking-widest text-amber-400">
                VLUE Official Console
              </p>
              <h1 className="mt-2 text-center text-[20px] font-black text-white">공식계정 콘솔</h1>
              <p className="mt-1 text-center text-[12px] text-slate-400" style={{ wordBreak: "keep-all" }}>
                승인된 공식계정만 접근할 수 있습니다.
              </p>
            </div>

            <div className="mt-5 grid gap-3 sm:mt-0 sm:grid-cols-2">
              <label className="block text-[11px] font-bold text-slate-400">
                아이디
                <input
                  value={gateLoginId}
                  onChange={(e) => setGateLoginId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2.5 text-[14px] text-white"
                  autoComplete="username"
                />
              </label>
              <label className="block text-[11px] font-bold text-slate-400">
                비밀번호
                <input
                  type="password"
                  value={gatePassword}
                  onChange={(e) => setGatePassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2.5 text-[14px] text-white"
                  autoComplete="current-password"
                />
              </label>
            </div>
            {gateError ? <p className="mt-3 text-[12px] font-semibold text-rose-400">{gateError}</p> : null}
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.setItem("vlue_auth_audience", "official");
                    sessionStorage.setItem("vlue_official_intent", "apply");
                  } catch {
                    /* ignore */
                  }
                  setGateError(
                    "신청을 위해 먼저 아이디·비밀번호로 로그인해 주세요. 로그인 후 신청서가 열립니다."
                  );
                  setApplyUnlocked(true);
                }}
                className="rounded-xl border border-slate-600 bg-slate-800 py-3 text-[13px] font-bold text-slate-200"
              >
                공식계정 신청하기
              </button>
              <button
                type="submit"
                disabled={gateBusy}
                className="rounded-xl bg-amber-500 py-3 text-[14px] font-black text-slate-950 disabled:opacity-60"
              >
                {gateBusy ? "로그인 중…" : "공식계정 로그인하기"}
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  /** 2) 세션·승인 상태 확인 전 */
  if (!accountsLoaded) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-950 px-4">
        <p className="text-[14px] font-bold text-slate-300">공식계정 인증·승인 상태 확인 중…</p>
      </div>
    );
  }

  /** 3) PENDING — 전용 심사 대기 화면 */
  if (reviewUx === "PENDING") {
    return (
      <div className="min-h-[100dvh] bg-slate-100">
        <header className="border-b border-slate-200 bg-white px-4 py-3">
          <div className="mx-auto flex max-w-3xl items-center justify-between">
            <p className="text-[14px] font-black text-slate-900">VLUE 공식계정 콘솔</p>
            <button
              type="button"
              onClick={() => onLogout?.()}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-600"
            >
              로그아웃
            </button>
          </div>
        </header>
        <main className={`mx-auto max-w-3xl ${shellPad}`}>
          <section className={`${card} space-y-3 p-5 sm:p-6`}>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-900">
              PENDING · 검토 중
            </div>
            <h1 className="text-lg font-black text-slate-900">신청서가 접수되었습니다</h1>
            <p className="text-sm leading-relaxed text-slate-600" style={{ wordBreak: "keep-all" }}>
              VLUE 관리자 승인 대기 중입니다. 승인 완료 전까지 관리 콘솔은 열리지 않습니다.
            </p>
            <ul className="space-y-1.5 text-[12px] text-slate-600">
              <li>· 상호/기관/단체명: <strong>{lockedCompany || "—"}</strong></li>
              <li>· 유형: {OFFICIAL_ORG_TYPE_LABELS_KO[orgType]} · {OFFICIAL_APPLICANT_ROLE_LABELS_KO[applicantRole]}</li>
              <li>· 대표자명: {String(account?.representativeNameOnBizReg || repName || "—")}</li>
            </ul>
            <button
              type="button"
              disabled={busy}
              onClick={() => void refreshMine()}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-bold text-slate-700"
            >
              심사 상태 새로고침
            </button>
          </section>
        </main>
      </div>
    );
  }

  /** 4) 승인 전 — 전용 신청/반려 화면 (일반 홈 네비 없음) */
  if (!isFullyActive) {
    return (
      <div className="min-h-[100dvh] bg-slate-100">
        <header className="border-b border-slate-200 bg-white px-4 py-3">
          <div className="mx-auto flex max-w-3xl items-center justify-between">
            <p className="text-[14px] font-black text-slate-900">VLUE 공식계정 콘솔</p>
            <button
              type="button"
              onClick={() => onLogout?.()}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-600"
            >
              로그아웃
            </button>
          </div>
        </header>
        <main className={`mx-auto max-w-3xl ${shellPad}`}>
        {(error || okMsg) && (
          <p
            className={`mb-3 rounded-xl px-3 py-2 text-[12px] font-semibold ${
              error
                ? "border border-rose-200 bg-rose-50 text-rose-800"
                : "border border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {error || okMsg}
          </p>
        )}

        {reviewUx === "REJECTED" ? (
          <section className={`${card} mb-3 space-y-3 border-rose-200 p-5 sm:p-6`}>
            <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-bold text-rose-800">
              REJECTED · 반려
            </div>
            <h1 className="text-lg font-black text-slate-900">신청이 반려되었습니다</h1>
            <p className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-900" style={{ wordBreak: "keep-all" }}>
              반려 사유: {rejectReason || "관리자에게 문의해 주세요."}
            </p>
          </section>
        ) : null}

        {!canShowApplyForm ? (
          <section className={`${card} space-y-4 p-6 text-center`}>
            <VlueBrandMark size={28} className="mx-auto" />
            <h1 className="text-xl font-black text-slate-900">공식계정 신청</h1>
            <p className="text-sm text-slate-600" style={{ wordBreak: "keep-all" }}>
              승인된 공식계정이 없습니다. 신청서를 제출한 뒤 VLUE 관리자 승인을 받으면 전용 콘솔이 열립니다.
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.setItem("vlue_official_intent", "apply");
                } catch {
                  /* ignore */
                }
                setApplyUnlocked(true);
              }}
              className="w-full rounded-xl bg-amber-500 py-3 text-[14px] font-extrabold text-slate-950"
            >
              공식계정 신청서 작성
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void refreshMine()}
              className="w-full rounded-xl border border-slate-200 py-2.5 text-[13px] font-bold text-slate-700"
            >
              승인 상태 다시 확인
            </button>
          </section>
        ) : (
        <section className={`${card} mt-0 space-y-4 p-4 sm:p-5`}>
          <h2 className="text-sm font-black text-slate-800">공식계정 신청서 · 증빙 · 대표자/담당자 인증</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[11px] font-bold text-slate-600">
              유형 (사업자·기관·단체)
              <select
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as OfficialOrgType)}
                disabled={bizVerified && reviewUx !== "REJECTED"}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                {(Object.keys(OFFICIAL_ORG_TYPE_LABELS_KO) as OfficialOrgType[]).map((k) => (
                  <option key={k} value={k}>
                    {OFFICIAL_ORG_TYPE_LABELS_KO[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-bold text-slate-600">
              신청자
              <select
                value={applicantRole}
                onChange={(e) => setApplicantRole(e.target.value as OfficialApplicantRole)}
                disabled={reviewUx === "PENDING"}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {(Object.keys(OFFICIAL_APPLICANT_ROLE_LABELS_KO) as OfficialApplicantRole[]).map((k) => (
                  <option key={k} value={k}>
                    {OFFICIAL_APPLICANT_ROLE_LABELS_KO[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-bold text-slate-600">
              사업자·기관 등록번호
              <input
                value={bizNo}
                onChange={(e) => setBizNo(e.target.value)}
                disabled={bizVerified && reviewUx !== "REJECTED"}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
                placeholder="000-00-00000"
              />
            </label>
            <label className="block text-[11px] font-bold text-slate-600">
              상호·기관·단체명 {bizVerified ? "(고정)" : ""}
              <input
                value={bizVerified ? lockedCompany : companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                disabled={bizVerified && reviewUx !== "REJECTED"}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </label>
            <label className="block text-[11px] font-bold text-slate-600 sm:col-span-2">
              등록증 대표자 성명 (PASS 실명 일치)
              <input
                value={repName}
                onChange={(e) => setRepName(e.target.value)}
                disabled={repAuthed && reviewUx !== "REJECTED"}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
                placeholder="대표자 실명"
              />
            </label>
            {applicantRole === "DELEGATE" ? (
              <>
                <label className="block text-[11px] font-bold text-slate-600 sm:col-span-2">
                  재직·위임 증빙 URL
                  <input
                    value={delegationProofUrl}
                    onChange={(e) => setDelegationProofUrl(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    placeholder="https://..."
                  />
                </label>
                <label className="block text-[11px] font-bold text-slate-600 sm:col-span-2">
                  재직·위임 증빙 메모
                  <textarea
                    value={delegationProofNote}
                    onChange={(e) => setDelegationProofNote(e.target.value)}
                    rows={2}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    placeholder="담당자 성명·부서·위임 관계 등"
                  />
                </label>
              </>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {!accountId || reviewUx === "REJECTED" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStartSignup()}
                className="rounded-xl bg-amber-500 px-4 py-2.5 text-[13px] font-extrabold text-slate-900 disabled:opacity-50"
              >
                {reviewUx === "REJECTED" ? "신청서 다시 작성" : "공식계정 신청 시작"}
              </button>
            ) : null}
            {accountId && !bizVerified ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onBizVerify()}
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
              >
                증빙 인증 · 상호/기관명 고정
              </button>
            ) : null}
            {bizVerified && applicantRole === "REPRESENTATIVE" && !repAuthed ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onRepAuth()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
              >
                <Shield className="h-4 w-4" />
                대표자 PASS 인증 후 신청서 제출
              </button>
            ) : null}
            {bizVerified && applicantRole === "DELEGATE" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSubmitReview()}
                className="rounded-xl bg-amber-600 px-4 py-2.5 text-[13px] font-extrabold text-white disabled:opacity-50"
              >
                증빙 포함 신청서 제출 (관리자 승인 대기)
              </button>
            ) : null}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500" style={{ wordBreak: "keep-all" }}>
            증빙 확인 후 상호/기관/단체명은 고정됩니다. 대표자 본인 신청은 PASS 실명=등록증 대표자명 일치가 필수이며,
            담당자 신청은 재직·위임 증빙과 VLUE 관리자 승인이 필요합니다. 제출 즉시 이용이 시작되지 않습니다.
          </p>
        </section>
        )}
        </main>
      </div>
    );
  }

  const monthlyKrw = Number(account?.monthlyAmountKrw ?? 14100);
  const adminComp = Boolean(account?.adminCompApproved) || status === "comp_approved";

  /** 5) ACTIVE — ops-console급 전용 대시보드 */
  return (
    <div className="min-h-[100dvh] bg-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-black text-slate-900">VLUE 공식계정 콘솔</p>
            <p className="truncate text-[11px] text-slate-500">
              {lockedCompany || "공식계정"} · {OFFICIAL_ORG_TYPE_LABELS_KO[orgType]}
              <span className="ml-2 inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                APPROVED
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLogout?.()}
            className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-600"
          >
            로그아웃
          </button>
        </div>
        <nav className={`mx-auto mt-3 flex max-w-6xl gap-2 ${isMobile ? "overflow-x-auto pb-1" : "flex-wrap"}`}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-bold ${
                tab === t.id ? "bg-amber-500 text-slate-950" : "bg-slate-100 text-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className={`mx-auto max-w-6xl px-4 py-5 ${isMobile ? "pb-24" : "pb-12"}`}>
      {(error || okMsg) && (
        <p
          className={`mb-3 rounded-xl px-3 py-2 text-[12px] font-semibold ${
            error
              ? "border border-rose-200 bg-rose-50 text-rose-800"
              : "border border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {error || okMsg}
        </p>
      )}

      {tab === "dcc" && (
        <section className={`${card} space-y-4 p-4 sm:p-5`}>
          <div className="flex items-center gap-2">
            <LayoutTemplate className="h-4 w-4 text-primary-600" />
            <h2 className="text-sm font-black text-slate-800">공식계정 DCC (선택형 · VLUE 템플릿)</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={addCatalogKey}
              onChange={(e) => setAddCatalogKey(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-[12px]"
            >
              {DCC_CATALOG.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.labelKo}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addDccField}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-[12px] font-bold"
            >
              <Plus className="h-3.5 w-3.5" /> 항목 추가
            </button>
          </div>
          <div className="space-y-3">
            {dccRows.map((row, idx) => {
              const def = DCC_CATALOG.find((c) => c.key === row.key);
              const locked = Boolean(def?.locked) || row.key === "company_name";
              return (
                <div key={`${row.key}-${idx}`} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-slate-800">
                      {def?.labelKo || row.key}
                      {locked ? " · 고정" : ""}
                    </span>
                    {!locked ? (
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-rose-600"
                        onClick={() => setDccRows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        삭제
                      </button>
                    ) : null}
                  </div>
                  {def?.customTitle ? (
                    <input
                      value={row.customTitle || ""}
                      onChange={(e) =>
                        setDccRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, customTitle: e.target.value } : r
                          )
                        )
                      }
                      placeholder="[기타] 항목 제목(타이틀)"
                      className="mb-2 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px]"
                    />
                  ) : null}
                  <textarea
                    value={locked ? lockedCompany : row.body}
                    disabled={locked}
                    onChange={(e) =>
                      setDccRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, body: e.target.value } : r))
                      )
                    }
                    rows={2}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] disabled:bg-slate-100"
                    placeholder="내용 입력"
                  />
                </div>
              );
            })}
          </div>
          <button
            type="button"
            disabled={busy || !accountId}
            onClick={() => void saveDcc()}
            className="rounded-xl bg-primary-600 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
          >
            DCC 저장
          </button>
        </section>
      )}

      {tab === "numbers" && (
        <section className="space-y-4">
          <div className={`${card} space-y-3 p-4 sm:p-5`}>
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-amber-600" />
              <h2 className="text-sm font-black text-slate-800">공식 번호 등록</h2>
            </div>
            <p className="text-[11px] text-slate-500">
              070 / 080 / 지역번호 / 8자리 대표번호. 대표번호가 없으면 010도 등록 가능.
              등록된 어느 번호로 착신·조회돼도 동일 공식 DCC가 매칭됩니다.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="전화번호"
                className="min-w-[10rem] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                value={newPhoneLabel}
                onChange={(e) => setNewPhoneLabel(e.target.value)}
                placeholder="부서 라벨(선택)"
                className="w-36 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={busy || !accountId}
                onClick={() => void onAddNumber()}
                className="rounded-xl bg-slate-900 px-3 py-2 text-[12px] font-bold text-white"
              >
                등록
              </button>
            </div>
            <ul className="space-y-1.5">
              {numbers
                .filter((n) => n.enabled !== false)
                .map((n) => (
                  <li
                    key={String(n.id)}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-[12px]"
                  >
                    <span>
                      <strong>{String(n.phoneDigits || n.phoneE164)}</strong>
                      <span className="ml-2 text-slate-500">{String(n.kind || "")}</span>
                      {n.label ? <span className="ml-2 text-slate-600">· {String(n.label)}</span> : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onRemoveNumber(String(n.id))}
                      className="text-rose-600"
                      aria-label="번호 비활성"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
            </ul>
          </div>

          <div className={`${card} space-y-3 p-4 sm:p-5`}>
            <h2 className="text-sm font-black text-slate-800">공개 목록 · 번호 매핑</h2>
            <div className="flex flex-wrap gap-2">
              <select
                value={dirRole}
                onChange={(e) => setDirRole(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-[12px]"
              >
                {PUBLIC_ROLES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
              {dirRole === "custom" ? (
                <input
                  value={dirCustomLabel}
                  onChange={(e) => setDirCustomLabel(e.target.value)}
                  placeholder="직접입력 라벨"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-[12px]"
                />
              ) : null}
              <input
                value={dirPhone}
                onChange={(e) => setDirPhone(e.target.value)}
                placeholder="매핑 전화번호"
                className="min-w-[10rem] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-[12px]"
              />
              <button
                type="button"
                onClick={addDirectoryRow}
                className="rounded-xl border border-slate-200 px-3 py-2 text-[12px] font-bold"
              >
                추가
              </button>
            </div>
            <ul className="space-y-1.5">
              {dirEntries.map((e, i) => (
                <li
                  key={`${e.roleKey}-${i}`}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-[12px]"
                >
                  <span>
                    {PUBLIC_ROLES.find((r) => r.key === e.roleKey)?.label || e.roleKey}
                    {e.customLabel ? ` ${e.customLabel}` : ""} · {e.phoneDigits || e.phoneE164}
                  </span>
                  <button
                    type="button"
                    className="text-rose-600"
                    onClick={() => setDirEntries((prev) => prev.filter((_, j) => j !== i))}
                  >
                    삭제
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy || !accountId}
              onClick={() => void saveDirectory()}
              className="rounded-xl bg-primary-600 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
            >
              공개 목록 저장
            </button>
          </div>
        </section>
      )}

      {tab === "showcase" && (
        <section className={`${card} space-y-4 p-4 sm:p-5`}>
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-primary-600" />
            <h2 className="text-sm font-black text-slate-800">쇼케이스 · 띠배너 · 로고</h2>
          </div>
          <p className="text-[11px] text-slate-500">
            발신 시 수신자에게 커스텀 띠배너 송출 · 일반 발신자 수신 시 구글 띠배너. VLUE 템플릿 셸을 유지합니다.
          </p>
          <label className="block text-[11px] font-bold text-slate-600">
            쇼케이스 소개
            <textarea
              value={showcaseIntro}
              onChange={(e) => setShowcaseIntro(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[11px] font-bold text-slate-600">
              띠배너 제목
              <input
                value={bannerTitle}
                onChange={(e) => setBannerTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-[11px] font-bold text-slate-600">
              띠배너 이미지 URL
              <input
                value={bannerImageUrl}
                onChange={(e) => setBannerImageUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="block text-[11px] font-bold text-slate-600">
            띠배너 본문
            <textarea
              value={bannerBody}
              onChange={(e) => setBannerBody(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-[11px] font-bold text-slate-600">
            회사 로고 URL (직원 통일 적용)
            <input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="button"
            disabled={busy || !accountId}
            onClick={() => void saveShowcaseBanner()}
            className="rounded-xl bg-primary-600 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
          >
            쇼케이스·띠배너 저장
          </button>
        </section>
      )}

      {tab === "staff" && (
        <section className={`${card} space-y-4 p-4 sm:p-5`}>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-black text-slate-800">직원 등록 · 소속 해제</h2>
          </div>
          <p className="text-[11px] text-slate-500">
            등록 시 직원 하단 띠배너·회사 로고가 귀사 설정으로 통일됩니다. 퇴사(소속 해제) 시 연동이 회수됩니다.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              value={staffUserId}
              onChange={(e) => setStaffUserId(e.target.value)}
              placeholder="직원 사용자 UUID"
              className="min-w-[12rem] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={busy || !accountId}
              onClick={() => void onAddStaff()}
              className="rounded-xl bg-slate-900 px-4 py-2 text-[12px] font-bold text-white"
            >
              등록
            </button>
          </div>
          <ul className="space-y-1.5">
            {staff
              .filter((s) => !s.leftAt)
              .map((s) => (
                <li
                  key={String(s.id)}
                  className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-[12px]"
                >
                  <span>
                    {String(s.userId).slice(0, 8)}… · {String(s.role)}
                    {s.companyBrandingApplied ? " · 배너/로고 통일" : ""}
                  </span>
                  {s.role !== "OWNER" ? (
                    <button
                      type="button"
                      className="font-semibold text-rose-600"
                      onClick={() => void onLeaveStaff(String(s.userId))}
                    >
                      소속 해제
                    </button>
                  ) : (
                    <span className="text-slate-400">OWNER</span>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}

      {tab === "notify" && (
        <section className={`${card} space-y-4 p-4 sm:p-5`}>
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-primary-600" />
            <h2 className="text-sm font-black text-slate-800">조직 알림전송</h2>
          </div>
          <input
            value={notifyTitle}
            onChange={(e) => setNotifyTitle(e.target.value)}
            placeholder="알림 제목"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <textarea
            value={notifyBody}
            onChange={(e) => setNotifyBody(e.target.value)}
            placeholder="알림 본문"
            rows={3}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={busy || !accountId}
            onClick={() => void onSendNotify()}
            className="rounded-xl bg-primary-600 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
          >
            알림 발송
          </button>
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">발송 이력</h3>
            <ul className="mt-2 space-y-1.5">
              {notifications.map((n) => (
                <li key={String(n.id)} className="rounded-lg bg-slate-50 px-3 py-2 text-[12px]">
                  <strong>{String(n.title)}</strong>
                  <span className="ml-2 text-slate-500">
                    {n.sentAt ? new Date(String(n.sentAt)).toLocaleString("ko-KR") : ""}
                    {" · "}
                    {String(n.recipientCount || 0)}명
                  </span>
                  <p className="mt-0.5 text-slate-600">{String(n.body)}</p>
                </li>
              ))}
              {!notifications.length ? (
                <li className="text-[12px] text-slate-400">아직 발송 이력이 없습니다.</li>
              ) : null}
            </ul>
          </div>
        </section>
      )}

      {tab === "billing" && (
        <section className={`${card} space-y-4 p-4 sm:p-5`}>
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-black text-slate-800">공식계정 구독·결제</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">월 구독료</p>
              <p className="mt-1 text-2xl font-black text-slate-900">
                {adminComp ? "0원" : `${monthlyKrw.toLocaleString("ko-KR")}원`}
                <span className="ml-1 text-[13px] font-semibold text-slate-500">/월 · VAT 포함</span>
              </p>
              <p className="mt-2 text-[12px] text-slate-600" style={{ wordBreak: "keep-all" }}>
                공식계정 기본 요금은 14,100원/월입니다. 지자체·복지기관 등 VLUE 관리자 무상 승인 시 0원입니다.
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">승인·청구 상태</p>
              <p className="mt-2 text-[13px] font-bold text-slate-800">
                {adminComp ? "무상 승인(admin_comp)" : "유료 구독"}
              </p>
              <p className="mt-1 text-[12px] text-slate-600">계정 상태: {status}</p>
              <p className="mt-1 flex items-center gap-1 text-[12px] text-slate-600">
                <Lock className="h-3.5 w-3.5" />
                상호 고정: {lockedCompany || "—"}
              </p>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500" style={{ wordBreak: "keep-all" }}>
            결제·청구 변경은 VLUE 운영 정책에 따릅니다. 무상 승인 여부는 관리자 콘솔에서만 변경할 수 있습니다.
          </p>
        </section>
      )}
      </main>
    </div>
  );
}
