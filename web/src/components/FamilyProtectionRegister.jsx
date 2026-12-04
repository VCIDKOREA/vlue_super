import { useEffect, useMemo, useState } from "react";
import { requestGuardianPassImpUid } from "../lib/parentalConsentApi.js";
import { normalizeMembershipKind } from "../lib/membershipBm.js";
import { displayFamilyUser, useFamilyProtection } from "../hooks/useFamilyProtection.js";
import { issueProtectionInvite, lookupFamilyInviteCandidates } from "../lib/familyProtectionApi.js";
import { protectionInviteShareUrl } from "../lib/protectionInvite.js";
import MembershipUpgradeModal from "./MembershipUpgradeModal.jsx";
import FamilySecurityDashboard from "./FamilySecurityDashboard.jsx";
import FamilyMembersCircleModal from "./FamilyMembersCircleModal.jsx";
import { EXPAND_FAMILY_KEY } from "../lib/posDashboardConstants.js";
import FamilySeatPurchasePanel from "./family/FamilySeatPurchasePanel.jsx";
import { MAX_FAMILY_MEMBERS } from "../lib/membershipBm.js";

/** 친구검색 — 가족 보호 등록·알림 설정 (대버튼 탭 시 펼침) */
export default function FamilyProtectionRegister({ isDarkMode = false, prefillHandle = "", onToast }) {
  const [expanded, setExpanded] = useState(false);
  const [wardHandle, setWardHandle] = useState("");
  const [familyRelation, setFamilyRelation] = useState("parent");
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [slotHint, setSlotHint] = useState("");
  const [circleOpen, setCircleOpen] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchHint, setSearchHint] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [inviteIssued, setInviteIssued] = useState(null);
  const [inviteBusy, setInviteBusy] = useState(false);

  const fp = useFamilyProtection();

  const membershipTier = useMemo(() => {
    try {
      return normalizeMembershipKind(
        localStorage.getItem("vlue_membership_kind") || localStorage.getItem("vlue_membership_tier") || "free"
      );
    } catch {
      return "free";
    }
  }, [expanded, fp.data?.memberSlots?.memberCount]);

  const slots = fp.data?.memberSlots;
  const slotMax =
    slots?.isPaid === false
      ? 0
      : slots?.maxMembers > 0
        ? slots.maxMembers
        : (slots?.baseMaxMembers || MAX_FAMILY_MEMBERS) + 1;
  const slotCountRaw =
    slots?.memberCount ??
    1 + fp.asGuardian.filter((l) => l.status === "active" || l.status === "pending").length;
  const slotCount = slots?.isPaid === false ? 0 : slotCountRaw;
  const showExpandCta =
    slots?.needsExtension ||
    slots?.inviteBlockCode === "FAMILY_SLOT_LIMIT" ||
    slots?.inviteBlockCode === "FAMILY_SLOT_NEEDS_EXTENSION" ||
    slotHint.includes("추가");

  useEffect(() => {
    try {
      if (sessionStorage.getItem(EXPAND_FAMILY_KEY) === "1") {
        setExpanded(true);
        sessionStorage.removeItem(EXPAND_FAMILY_KEY);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const panel = isDarkMode ? "border-white/10 bg-[#151821]" : "border-indigo-100 bg-white";
  const sub = isDarkMode ? "text-gray-400" : "text-gray-500";
  const strong = isDarkMode ? "text-gray-100" : "text-gray-900";
  const inputCls = isDarkMode
    ? "border-white/15 bg-[#1f2937] text-gray-100"
    : "border-gray-200 bg-white text-gray-900";

  const toast = (text) => {
    const msg = String(text || "").trim();
    if (!msg) return;
    if (typeof onToast === "function") {
      onToast(msg);
      return;
    }
    fp.setMsg(msg);
    setTimeout(() => fp.setMsg(""), 3200);
  };

  const handleExpand = () => {
    setExpanded((v) => {
      const next = !v;
      if (next && prefillHandle && !wardHandle.trim()) {
        setWardHandle(String(prefillHandle).replace(/^@+/, ""));
      }
      return next;
    });
  };

  const onSearch = async () => {
    setSlotHint("");
    setSearchHint("");
    setSelectedCandidate(null);
    setCandidates([]);
    const q = wardHandle.trim();
    if (!q) {
      setSearchHint("아이디 또는 전화번호를 입력해 주세요.");
      return;
    }
    setSearchBusy(true);
    try {
      const data = await lookupFamilyInviteCandidates(q);
      const list = Array.isArray(data?.candidates) ? data.candidates : [];
      setCandidates(list);
      if (!list.length) {
        setSearchHint(data?.message || "일치하는 회원을 찾지 못했습니다.");
      } else if (list.length === 1 && !list[0].alreadyLinked) {
        setSelectedCandidate(list[0]);
      }
    } catch (e) {
      setSearchHint(e?.message || "조회에 실패했습니다.");
    } finally {
      setSearchBusy(false);
    }
  };

  const inviteTargetKey = (c) => String(c?.inviteKey || c?.publicHandle || "").trim();
  const canInviteOrResend = (c) =>
    Boolean(c) && (!c.alreadyLinked || c.linkStatus === "pending");
  const inviteBlockedActive = (c) => Boolean(c?.alreadyLinked && c?.linkStatus !== "pending");

  const onInviteCandidate = async (candidate) => {
    const target = candidate || selectedCandidate;
    const key = inviteTargetKey(target);
    if (!key) {
      setSlotHint("먼저 가족을 조회한 뒤 목록에서 선택해 주세요.");
      return;
    }
    if (inviteBlockedActive(target)) {
      setSlotHint("이미 등록된 가족입니다.");
      return;
    }
    setSlotHint("");
    try {
      try {
        const text = await fp.addLink(key, familyRelation, undefined);
        setWardHandle("");
        setCandidates([]);
        setSelectedCandidate(null);
        setSearchHint("");
        toast(text);
        return;
      } catch (first) {
        if (familyRelation !== "child" || first?.code !== "GUARDIAN_PASS_REQUIRED") {
          throw first;
        }
        const guardianImpUid = await requestGuardianPassImpUid();
        const text = await fp.addLink(key, familyRelation, guardianImpUid);
        setWardHandle("");
        setCandidates([]);
        setSelectedCandidate(null);
        setSearchHint("");
        toast(text);
      }
    } catch (e) {
      const msg = e?.message || "등록 실패";
      setSlotHint(msg);
      toast(msg);
      if (e?.needsExtension || e?.code === "FAMILY_SLOT_NEEDS_EXTENSION" || e?.code === "FAMILY_SLOT_LIMIT") {
        setUpgradeOpen(true);
      }
    }
  };

  const onAdd = async () => {
    if (selectedCandidate || candidates.length === 1) {
      await onInviteCandidate(selectedCandidate || candidates[0]);
      return;
    }
    setSlotHint("조회 후 목록에서 가족을 선택한 뒤 초대해 주세요.");
  };

  const inviteSelection =
    selectedCandidate || (candidates.length === 1 ? candidates[0] : null);
  const inviteIsResend = inviteSelection?.linkStatus === "pending";
  const inviteButtonDisabled =
    fp.busy ||
    searchBusy ||
    !fp.data?.canInviteFamily ||
    !canInviteOrResend(inviteSelection);

  const activeCount = fp.asGuardian.filter((l) => l.status === "active").length;
  const guide = fp.guide;
  const uiMode = fp.data?.uiMode || (fp.data?.canInviteFamily ? "guardian_full" : "guide_only");
  const showGuardianPanel = uiMode === "guardian_full";
  const showWardPanel = uiMode === "ward_only";
  const settingsBox = isDarkMode ? "border-white/10 bg-white/5" : "border-gray-100 bg-gray-50/90";

  const relationLabel = (link) => {
    if (link?.familyRelation === "child") return "자녀";
    if (link?.familyRelation === "relative") return "가족";
    return "부모(노부모)";
  };

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={handleExpand}
        aria-expanded={expanded}
        className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-4 text-left shadow-md transition active:scale-[0.99] ${
          expanded
            ? isDarkMode
              ? "border-indigo-400/40 bg-gradient-to-r from-indigo-600/30 to-violet-600/25"
              : "border-indigo-200 bg-gradient-to-r from-indigo-600 to-violet-600"
            : isDarkMode
              ? "border-indigo-500/30 bg-gradient-to-r from-indigo-700/40 to-violet-700/35"
              : "border-indigo-100 bg-gradient-to-r from-indigo-500 to-violet-500"
        }`}
      >
        <div className="min-w-0 flex-1">
          <p className={`text-[10px] font-bold uppercase tracking-wider ${expanded && !isDarkMode ? "text-indigo-100" : "text-indigo-100/90"}`}>
            Family Protection
          </p>
          <p className={`mt-0.5 text-[17px] font-black leading-tight ${expanded && !isDarkMode ? "text-white" : "text-white"}`}>
            가족 보호
          </p>
          <p className={`mt-1 text-[11px] leading-snug ${expanded && !isDarkMode ? "text-indigo-50/95" : "text-indigo-100/85"}`}>
            등록 · 알림 설정 · 보호 현황
            {activeCount > 0 ? ` · 보호 중 ${activeCount}명` : ""}
          </p>
        </div>
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[18px] font-black ${
            isDarkMode ? "bg-white/15 text-white" : "bg-white/20 text-white"
          }`}
          aria-hidden
        >
          {expanded ? "−" : "+"}
        </span>
      </button>

      {expanded ? (
        <div className={`mt-2 rounded-2xl border p-3 shadow-sm ${panel}`}>
          <div
            className={`rounded-xl border px-3 py-2.5 ${
              isDarkMode ? "border-indigo-500/30 bg-indigo-500/10" : "border-indigo-200 bg-indigo-50/90"
            }`}
          >
            <p className={`text-[12px] font-black ${isDarkMode ? "text-indigo-100" : "text-indigo-950"}`}>
              가족 보호 이용 현황: {slotCount} / {slotMax} 명
            </p>
            <p className={`mt-1 text-[10px] leading-relaxed ${sub}`}>
              {slots?.isPaid === false
                ? "개인 DCC(월 5,600원) 구독 후 가족보호 옵션(인당 월 700원)을 추가해 주세요."
                : `가족보호 옵션 인당 월 700원 · 최대 ${MAX_FAMILY_MEMBERS}명 · 다음 결제일 합산 청구(일할 없음).`}
            </p>
            {slots?.isPaid === false || showExpandCta ? (
              <button
                type="button"
                onClick={() => setUpgradeOpen(true)}
                className="mt-2 w-full rounded-lg bg-violet-600 py-2.5 text-[12px] font-black text-white shadow-sm"
              >
                {slots?.isPaid === false ? "개인 DCC 구독하기" : "가족 인원 추가·결제"}
              </button>
            ) : null}
          </div>

          {slots?.isPaid !== false ? (
            <div className="mt-3">
              <FamilySeatPurchasePanel
                onComplete={() => {
                  void fp.refresh?.();
                  onToast?.("가족보호 슬롯이 반영되었습니다.");
                }}
              />
            </div>
          ) : null}

          {guide ? (
            <div className={`rounded-xl border px-3 py-2.5 ${isDarkMode ? "border-blue-500/20 bg-blue-500/10" : "border-blue-100 bg-blue-50/80"}`}>
              <p className={`text-[11px] font-bold ${isDarkMode ? "text-blue-200" : "text-blue-800"}`}>이용 방법</p>
              <p className={`mt-1 text-[11px] leading-relaxed ${sub}`}>{guide.summary}</p>
              <ol className={`mt-1.5 list-decimal space-y-0.5 pl-4 text-[10px] ${sub}`}>
                {(guide.steps || []).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => setCircleOpen(true)}
            className={`mt-3 w-full rounded-xl border py-2.5 text-[12px] font-black ${
              isDarkMode ? "border-indigo-400/30 bg-indigo-500/15 text-indigo-100" : "border-indigo-200 bg-indigo-50 text-indigo-800"
            }`}
          >
            구성원 확인
          </button>

          {showWardPanel ? (
            <div className={`mt-3 rounded-xl border px-3 py-3 ${isDarkMode ? "border-emerald-500/25 bg-emerald-500/10" : "border-emerald-100 bg-emerald-50/90"}`}>
              <p className={`text-[12px] font-black ${isDarkMode ? "text-emerald-100" : "text-emerald-900"}`}>가족 보호 수신 안내</p>
              <p className={`mt-1.5 text-[11px] leading-relaxed ${sub}`}>
                무료·유료 회원 모두 가족 보호 <span className="font-bold">초대를 받을 수</span> 있습니다.
                초대 수락·거절은 <span className="font-bold">푸시 알림·알림함</span>에서 처리하세요.
              </p>
              <p className={`mt-1.5 text-[11px] leading-relaxed ${sub}`}>
                가족을 <span className="font-bold">직접 등록·신청</span>하려면 유료 회원(VLUÉ 멤버십)이 필요합니다.
              </p>
            </div>
          ) : null}

          {!showGuardianPanel && uiMode === "guide_only" ? (
            <div className={`mt-3 rounded-xl border px-3 py-3 ${isDarkMode ? "border-amber-500/25 bg-amber-500/10" : "border-amber-100 bg-amber-50/90"}`}>
              <p className={`text-[12px] font-black ${isDarkMode ? "text-amber-100" : "text-amber-900"}`}>유료 회원 전용 — 가족 보호 신청</p>
              <p className={`mt-1.5 text-[11px] leading-relaxed ${sub}`}>
                부모·자녀·가족을 등록하고 보호 알림을 설정하려면 VLUÉ 유료 멤버십이 필요합니다.
                초대를 받은 경우에는 알림함에서 수락·거절할 수 있습니다.
              </p>
              <button
                type="button"
                onClick={() => setUpgradeOpen(true)}
                className="mt-2 w-full rounded-lg bg-violet-600 py-2.5 text-[12px] font-black text-white"
              >
                멤버십 안내
              </button>
            </div>
          ) : null}

          {showGuardianPanel ? (
          <div className={`mt-3 space-y-2.5`}>
            <div className={`rounded-xl border p-2.5 ${settingsBox}`}>
              <p className={`text-[11px] font-bold ${strong}`}>부모(노부모) 보호</p>
              <p className={`mt-0.5 text-[10px] leading-relaxed ${sub}`}>
                VLUÉ 비회원·저장되지 않은 모르는 번호(내선·대표·휴대폰)와 장시간 통화, 원격제어 앱, 112·119·금감원 등 정부·공공기관 통화 시 알림 (네이티브 연동).
                원격 감지 시 본인 단말은 묵음·앱 진입 차단되고, 가족 전원에게 긴급 푸시가 갑니다. 앱 중단/삭제 시 마지막 위치는 24시간 V-MAP에 유지됩니다.
              </p>
              <label className={`mt-2 flex items-center justify-between text-[11px] ${sub}`}>
                <span>골든타임(미접속·미작동) 알림</span>
                <input type="checkbox" checked={fp.noAppEnabled} onChange={(e) => fp.setNoAppEnabled(e.target.checked)} />
              </label>
              {fp.noAppEnabled ? (
                <div className="mt-1.5 space-y-1.5">
                  <p className={`text-[10px] font-bold ${strong}`}>감지 기준 (오탐 방지)</p>
                  <label className={`flex items-start gap-2 rounded-lg border px-2 py-1.5 text-[10px] leading-snug ${isDarkMode ? "border-white/10 bg-white/5" : "border-slate-200 bg-slate-50"} ${sub}`}>
                    <input
                      type="radio"
                      name="noAppDetectionMode"
                      className="mt-0.5 shrink-0"
                      checked={fp.noAppDetectionMode === "device_idle"}
                      onChange={() => fp.setNoAppDetectionMode("device_idle")}
                    />
                    <span>
                      <span className={`font-bold ${strong}`}>A. 휴대기기 실제 미작동</span>
                      <span className="mt-0.5 block">
                        안드로이드 백그라운드 센싱(화면 켜짐·UsageStats). 유튜브·전화 등 타 앱 사용 중이면 알림하지 않습니다.
                      </span>
                    </span>
                  </label>
                  <label className={`flex items-start gap-2 rounded-lg border px-2 py-1.5 text-[10px] leading-snug ${isDarkMode ? "border-white/10 bg-white/5" : "border-slate-200 bg-slate-50"} ${sub}`}>
                    <input
                      type="radio"
                      name="noAppDetectionMode"
                      className="mt-0.5 shrink-0"
                      checked={fp.noAppDetectionMode !== "device_idle"}
                      onChange={() => fp.setNoAppDetectionMode("app_open")}
                    />
                    <span>
                      <span className={`font-bold ${strong}`}>B. VLUE 앱 미접속</span>
                      <span className="mt-0.5 block">VLUE 앱을 열지 않은 시간 기준으로 알림합니다.</span>
                    </span>
                  </label>
                  <label className={`mt-1 block text-[10px] ${sub}`}>
                    기준 시간
                    <input type="number" min={1} max={168} value={fp.noAppHours} onChange={(e) => fp.setNoAppHours(e.target.value)} className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 text-[12px] ${inputCls}`} />
                  </label>
                </div>
              ) : null}
              <label className={`mt-2 flex items-center justify-between text-[11px] ${sub}`}>
                <span>부재중 전화</span>
                <input type="checkbox" checked={fp.missedCallEnabled} onChange={(e) => fp.setMissedCallEnabled(e.target.checked)} />
              </label>
              {fp.missedCallEnabled ? (
                <label className={`mt-1 block text-[10px] ${sub}`}>
                  부재중 (통 이상)
                  <input type="number" min={1} max={20} value={fp.missedCallThreshold} onChange={(e) => fp.setMissedCallThreshold(e.target.value)} className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 text-[12px] ${inputCls}`} />
                </label>
              ) : null}
              <label className={`mt-2 flex items-start justify-between gap-2 text-[11px] ${sub}`}>
                <span className="min-w-0 flex-1 leading-snug">
                  비회원 장시간 통화 + 저장되지 않은 모르는 번호
                  <span className={`mt-0.5 block text-[9px] font-medium ${sub}`}>
                    (일반내선·대표번호·휴대폰번호 · 기기 주소록·통화기록 권한 필요)
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="mt-0.5 shrink-0"
                  checked={fp.elderLongCallEnabled}
                  onChange={(e) => fp.setElderLongCallEnabled(e.target.checked)}
                />
              </label>
              {fp.elderLongCallEnabled ? (
                <label className={`mt-1 block text-[10px] ${sub}`}>
                  기준 (분)
                  <input type="number" min={3} max={180} value={fp.elderLongCallMinutes} onChange={(e) => fp.setElderLongCallMinutes(e.target.value)} className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 text-[12px] ${inputCls}`} />
                </label>
              ) : null}
              <label className={`mt-2 flex items-start justify-between gap-2 text-[11px] ${sub}`}>
                <span className="min-w-0 flex-1 leading-snug">
                  원격제어·원격보안 (TeamViewer·AnyDesk·RustDesk 등)
                  <span className={`mt-0.5 block text-[9px] font-medium ${sub}`}>
                    1차: 가족 긴급 푸시 · 본인 앱 진입/터치 차단(묵음) · 2차: 강제종료/삭제 알림 · 마지막 위치 24시간
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="mt-0.5 shrink-0"
                  checked={fp.elderRemoteAppEnabled}
                  onChange={(e) => fp.setElderRemoteAppEnabled(e.target.checked)}
                />
              </label>
              {fp.elderRemoteAppEnabled ? (
                <div className={`mt-2 rounded-lg border px-2.5 py-2 text-[10px] leading-relaxed ${isDarkMode ? "border-amber-400/25 bg-amber-500/10 text-amber-100" : "border-amber-200 bg-amber-50 text-amber-950"}`}>
                  <p className="font-bold">동의·안내 (위치·푸시)</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>가족 위치 확인(V-MAP)은 보호 연결·동의된 구성원에게만 공유됩니다.</li>
                    <li>원격 제어 앱이 작동하면 피해자 단말에는 알림 없이 앱 진입이 차단되고, 가족 전원(본인 제외)에게 긴급 푸시가 발송됩니다.</li>
                    <li>앱이 강제 종료되거나 삭제되면 2차 푸시가 가며, 마지막 확인 위치는 24시간 동안 지도에 표시됩니다.</li>
                    <li>자녀 폰에도 동일 원격보안 원리가 적용됩니다. 푸시 탭 시 해당 구성원의 마지막 위치로 이동합니다.</li>
                  </ul>
                </div>
              ) : null}
              <label className={`mt-2 flex items-center justify-between text-[11px] ${sub}`}>
                <span>정부·공공기관 통화</span>
                <input type="checkbox" checked={fp.elderGovCallEnabled} onChange={(e) => fp.setElderGovCallEnabled(e.target.checked)} />
              </label>
            </div>

            <div className={`rounded-xl border p-2.5 ${settingsBox}`}>
              <p className={`text-[11px] font-bold ${strong}`}>자녀 보호</p>
              <p className={`mt-0.5 text-[10px] leading-relaxed ${sub}`}>
                도박·유해·VPN·딥웹 사이트. 계좌·입출금 알림은 제공하지 않습니다.
              </p>
              <label className={`mt-2 flex items-center justify-between text-[11px] ${sub}`}>
                <span>유해·도박·VPN 사이트</span>
                <input type="checkbox" checked={fp.childSiteEnabled} onChange={(e) => fp.setChildSiteEnabled(e.target.checked)} />
              </label>
            </div>

            <button
              type="button"
              disabled={fp.busy}
              onClick={async () => {
                try {
                  toast(await fp.saveSettings());
                } catch (e) {
                  toast(e?.message || "저장 실패");
                }
              }}
              className={`w-full rounded-lg border py-2.5 text-[12px] font-bold disabled:opacity-50 ${
                isDarkMode ? "border-blue-400/30 bg-blue-500/20 text-blue-200" : "border-blue-200 bg-blue-50 text-blue-700"
              }`}
            >
              보호 설정 저장
            </button>
          </div>
          ) : null}

          {showGuardianPanel ? (
          <>
          <p className={`mt-3 text-[11px] font-bold ${strong}`}>가족 등록</p>
          {!fp.data?.canInviteFamily && fp.data?.inviteBlockReason ? (
            <p className={`mt-1 text-[10px] font-semibold ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>
              {fp.data.inviteBlockReason}
            </p>
          ) : null}

          <p className={`mt-2 text-[10px] font-semibold ${sub}`}>관계 선택 · 부모·자녀는 보호 기능, 가족은 알림만</p>
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              onClick={() => setFamilyRelation("parent")}
              className={`flex-1 rounded-xl py-2.5 text-[12px] font-black ${
                familyRelation === "parent"
                  ? "bg-indigo-600 text-white"
                  : isDarkMode
                    ? "bg-white/10 text-gray-400"
                    : "bg-gray-100 text-gray-500"
              }`}
            >
              부모
            </button>
            <button
              type="button"
              onClick={() => setFamilyRelation("child")}
              className={`flex-1 rounded-xl py-2.5 text-[12px] font-black ${
                familyRelation === "child"
                  ? "bg-violet-600 text-white"
                  : isDarkMode
                    ? "bg-white/10 text-gray-400"
                    : "bg-gray-100 text-gray-500"
              }`}
            >
              자녀
            </button>
            <button
              type="button"
              onClick={() => setFamilyRelation("relative")}
              className={`flex-1 rounded-xl py-2.5 text-[12px] font-black ${
                familyRelation === "relative"
                  ? "bg-emerald-600 text-white"
                  : isDarkMode
                    ? "bg-white/10 text-gray-400"
                    : "bg-gray-100 text-gray-500"
              }`}
            >
              가족
            </button>
          </div>

          <div className={`mt-3 rounded-xl border px-3 py-3 ${isDarkMode ? "border-violet-400/30 bg-violet-500/10" : "border-violet-100 bg-violet-50"}`}>
            <p className={`text-[12px] font-black ${strong}`}>자녀·부모님 초대 코드</p>
            <p className={`mt-1 text-[11px] leading-relaxed ${sub}`}>
              법정대리인 동의 후 6자리 코드가 만들어집니다. 만 14세 미만 자녀는 이 코드를 입력해 가입하고, 부모님은 링크를 연 뒤 본인인증·약관 동의만 하면 자녀 그룹에 연결됩니다.
            </p>
            <label className={`mt-2 flex items-start gap-2 text-[11px] font-semibold ${strong}`}>
              <input
                type="checkbox"
                className="mt-0.5"
                checked={guardianConsent}
                onChange={(e) => setGuardianConsent(e.target.checked)}
              />
              <span>법정대리인으로서 가족 보호 초대를 만들고, 미성년 자녀의 가입에 동의합니다.</span>
            </label>
            <button
              type="button"
              disabled={inviteBusy || !guardianConsent}
              onClick={() => {
                setInviteBusy(true);
                issueProtectionInvite(true)
                  .then((data) => {
                    setInviteIssued(data);
                    toast(`초대 코드 ${data.inviteCode}`);
                  })
                  .catch((e) => toast(e?.message || "초대 코드를 만들지 못했습니다."))
                  .finally(() => setInviteBusy(false));
              }}
              className="mt-2 w-full rounded-xl bg-violet-600 py-2.5 text-[12px] font-black text-white disabled:opacity-50"
            >
              {inviteBusy ? "만드는 중…" : "6자리 초대 코드 만들기"}
            </button>
            {inviteIssued?.inviteCode ? (
              <div className="mt-2">
                <p className="text-center text-[22px] font-black tracking-[0.28em] text-violet-700">{inviteIssued.inviteCode}</p>
                <p className={`text-center text-[10px] ${sub}`}>
                  남은 자리 {inviteIssued.slots?.remaining ?? "-"}명
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const url = protectionInviteShareUrl(inviteIssued.inviteCode);
                      const text = `VLUÉ 가족보호 초대입니다. 설치 후 본인인증과 약관 동의를 마치면 자동으로 연결됩니다. ${url}`;
                      if (navigator.share) {
                        navigator.share({ title: "VLUÉ 가족보호", text, url }).catch(() => {});
                        return;
                      }
                      window.location.href = `sms:?body=${encodeURIComponent(text)}`;
                    }}
                    className="flex-1 rounded-lg bg-slate-900 py-2 text-[11px] font-bold text-white"
                  >
                    문자·공유
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = protectionInviteShareUrl(inviteIssued.inviteCode);
                      navigator.clipboard?.writeText(url).then(
                        () => toast("초대 링크를 복사했습니다."),
                        () => toast(url)
                      );
                    }}
                    className={`flex-1 rounded-lg border py-2 text-[11px] font-bold ${isDarkMode ? "border-white/15 text-gray-100" : "border-slate-200 text-slate-800"}`}
                  >
                    링크 복사
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <label className={`mt-3 block text-[11px] font-bold ${strong}`}>가족 VLUÉ 아이디 · 전화번호</label>
          <div className="mt-1.5 flex gap-2">
            <input
              type="text"
              inputMode="text"
              autoComplete="tel"
              value={wardHandle}
              onChange={(e) => {
                setWardHandle(e.target.value);
                setSelectedCandidate(null);
                setCandidates([]);
                setSearchHint("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void onSearch();
                }
              }}
              placeholder="예: mom, @아이디, 010-1234-5678"
              className={`min-w-0 flex-1 rounded-xl border px-3 py-3 text-[13px] font-bold outline-none ${inputCls}`}
            />
            <button
              type="button"
              disabled={fp.busy || searchBusy || !wardHandle.trim() || !fp.data?.canInviteFamily}
              onClick={() => void onSearch()}
              className="shrink-0 rounded-xl bg-slate-800 px-4 text-[13px] font-black text-white disabled:opacity-50"
            >
              {searchBusy ? "조회 중…" : "조회"}
            </button>
          </div>
          <p className={`mt-1.5 text-[10px] leading-relaxed ${sub}`}>
            먼저 조회해 이름·아이디를 확인한 뒤 초대해 주세요. 잘못 초대되는 것을 막기 위함입니다.
          </p>

          {searchHint ? (
            <p className={`mt-2 text-[11px] font-semibold ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>
              {searchHint}
            </p>
          ) : null}

          {candidates.length > 0 ? (
            <div className="mt-2 space-y-1.5">
              <p className={`text-[11px] font-bold ${strong}`}>조회 결과 · 초대할 가족을 선택</p>
              {candidates.map((c) => {
                const selected = selectedCandidate?.userId === c.userId;
                const blocked = Boolean(c.alreadyLinked && c.linkStatus !== "pending");
                return (
                  <button
                    key={c.userId}
                    type="button"
                    disabled={blocked}
                    onClick={() => setSelectedCandidate(c)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                      blocked
                        ? isDarkMode
                          ? "border-white/5 bg-white/5 opacity-60"
                          : "border-gray-100 bg-gray-50 opacity-70"
                        : selected
                          ? isDarkMode
                            ? "border-blue-400/50 bg-blue-500/20"
                            : "border-blue-300 bg-blue-50"
                          : isDarkMode
                            ? "border-white/10 bg-white/5"
                            : "border-gray-100 bg-white"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className={`truncate text-[13px] font-black ${strong}`}>{c.displayName}</p>
                      <p className={`mt-0.5 truncate text-[11px] ${sub}`}>
                        {c.publicHandle ? `@${c.publicHandle}` : "아이디 없음"}
                        {c.phoneMasked ? ` · ${c.phoneMasked}` : ""}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${
                        blocked
                          ? isDarkMode
                            ? "bg-white/10 text-gray-400"
                            : "bg-gray-100 text-gray-500"
                          : selected
                            ? "bg-blue-600 text-white"
                            : isDarkMode
                              ? "bg-white/10 text-gray-300"
                              : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {c.alreadyLinked
                        ? c.linkStatus === "pending"
                          ? selected
                            ? "재전송 선택"
                            : "초대 중 · 재전송"
                          : "등록됨"
                        : selected
                          ? "선택됨"
                          : "선택"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <button
            type="button"
            disabled={inviteButtonDisabled}
            onClick={() => void onAdd()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-[14px] font-black text-white shadow-sm transition active:scale-[0.99] disabled:opacity-50"
            aria-busy={fp.busy}
          >
            {fp.busy ? (
              <>
                <span
                  className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/30 border-t-white"
                  aria-hidden
                />
                <span>승인 요청 보내는 중…</span>
              </>
            ) : inviteIsResend ? (
              "승인 요청 다시 보내기"
            ) : familyRelation === "child" ? (
              "PASS 인증 후 자녀 초대"
            ) : familyRelation === "relative" ? (
              "선택한 가족 초대 (알림 수신)"
            ) : (
              "선택한 가족 초대 (승인 요청)"
            )}
          </button>

            </>
          ) : null}

          {fp.loading && !fp.data ? (
            <p className={`mt-3 text-center text-[11px] ${sub}`}>불러오는 중…</p>
          ) : (
            <>
              {fp.asWard.length > 0 && (
                <div className="mt-3">
                  <p className={`text-[11px] font-bold ${strong}`}>받은 가족 보호 요청</p>
                  <p className={`mt-0.5 text-[10px] ${sub}`}>아래에서 바로 수락·거절하거나 알림함에서도 처리할 수 있습니다.</p>
                  {fp.asWard.map((link) => (
                    <div
                      key={link.id}
                      className={`mt-1.5 rounded-xl border px-2.5 py-2 ${
                        isDarkMode ? "border-white/10" : "border-gray-100"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className={`truncate text-[12px] font-bold ${strong}`}>
                            {displayFamilyUser(link.guardianUser)} · {relationLabel(link)}
                          </p>
                          <p className={`text-[10px] ${sub}`}>
                            {link.status === "pending" ? "승인 대기" : "보호 연결됨"}
                          </p>
                        </div>
                        {link.status !== "pending" ? (
                          <span className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${isDarkMode ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-50 text-emerald-700"}`}>
                            확인
                          </span>
                        ) : null}
                      </div>
                      {link.status === "pending" ? (
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            disabled={fp.busy}
                            onClick={async () => {
                              try {
                                toast(await fp.acceptLink(link.id));
                              } catch (e) {
                                toast(e?.message || "수락 실패");
                              }
                            }}
                            className="flex-1 rounded-lg bg-emerald-600 py-2 text-[11px] font-bold text-white disabled:opacity-50"
                          >
                            {fp.busy ? "처리 중…" : "수락"}
                          </button>
                          <button
                            type="button"
                            disabled={fp.busy}
                            onClick={async () => {
                              try {
                                toast(await fp.rejectLink(link.id));
                              } catch (e) {
                                toast(e?.message || "거절 실패");
                              }
                            }}
                            className="flex-1 rounded-lg border border-red-200 bg-red-50 py-2 text-[11px] font-bold text-red-700 disabled:opacity-50"
                          >
                            거절
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {showGuardianPanel && fp.asGuardian.length > 0 && (
                <div className="mt-3">
                  <p className={`text-[11px] font-bold ${strong}`}>등록한 가족</p>
                  {fp.asGuardian.map((link) => (
                    <div
                      key={link.id}
                      className={`mt-1.5 flex items-center justify-between rounded-xl border px-2.5 py-2 ${
                        isDarkMode ? "border-white/10" : "border-gray-100"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className={`truncate text-[12px] font-bold ${strong}`}>
                          {displayFamilyUser(link.wardUser)} · {relationLabel(link)}
                        </p>
                        <p className={`text-[10px] ${sub}`}>
                          {link.status === "active"
                            ? link.familyRelation === "relative"
                              ? "알림 연결됨"
                              : "보호 중"
                            : "승인 대기"}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          type="button"
                          disabled={fp.busy}
                          onClick={async () => {
                            try {
                              toast(await fp.revokeLink(link.id));
                            } catch (e) {
                              toast(e?.message || "해지 실패");
                            }
                          }}
                          className="rounded-lg border border-red-200 px-2 py-1 text-[9px] font-bold text-red-600"
                        >
                          해지
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {showGuardianPanel && fp.data ? (
                <FamilySecurityDashboard isDarkMode={isDarkMode} onToast={toast} />
              ) : null}

              {showGuardianPanel && fp.alerts.length > 0 && (
                <div className="mt-3">
                  <p className={`text-[11px] font-bold ${strong}`}>최근 보호 알림</p>
                  {fp.alerts.slice(0, 6).map((a) => (
                    <div
                      key={a.id}
                      className={`mt-1.5 rounded-xl border px-2.5 py-2 ${
                        isDarkMode ? "border-amber-500/20 bg-amber-500/10" : "border-amber-100 bg-amber-50/80"
                      }`}
                    >
                      <p className={`text-[12px] font-bold ${isDarkMode ? "text-amber-200" : "text-amber-900"}`}>{a.title}</p>
                      <p className={`mt-0.5 text-[11px] ${sub}`}>{a.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {fp.data?.degraded && !fp.data?.offlineDemo ? (
            <p className={`mt-2 rounded-lg border px-2 py-1.5 text-[10px] font-semibold ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
              서버 응답이 지연되어 일부 데이터만 불러왔습니다. 잠시 후 새로고침해 주세요.
            </p>
          ) : null}

          <p className={`mt-3 text-[9px] leading-snug ${sub}`}>
            앱 접속은 실행·화면 복귀 시에만 기록됩니다. 부재중 전화는 휴대폰 통화앱 연동 시 자동 집계됩니다.
          </p>

          {fp.msg ? (
            <p
              className={`mt-2 text-center text-[11px] font-semibold ${
                fp.data?.offlineDemo ? (isDarkMode ? "text-amber-300" : "text-amber-700") : "text-blue-600"
              }`}
            >
              {fp.msg}
            </p>
          ) : null}

          {slotHint ? (
            <p className={`mt-2 text-center text-[11px] font-bold ${isDarkMode ? "text-amber-300" : "text-amber-800"}`}>
              {slotHint}
            </p>
          ) : null}
        </div>
      ) : null}

      <FamilyMembersCircleModal open={circleOpen} onClose={() => setCircleOpen(false)} isDarkMode={isDarkMode} />

      <MembershipUpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        membershipTier={membershipTier}
        isDarkMode={isDarkMode}
        onMembershipTierChange={() => {
          setUpgradeOpen(false);
          setSlotHint("");
        }}
      />
    </div>
  );
}
