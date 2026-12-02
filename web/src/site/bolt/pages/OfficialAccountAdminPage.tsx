import { useEffect } from "react";
import { resolveOfficialAdminPortalUrl, detectOfficialAdminSurface } from "../../../lib/officialAccountApi.js";

/**
 * 레거시 임베드 페이지 — 전용 콘솔로 즉시 이동.
 * 일반 www 홈 헤더/푸터 안에 공식계정 UI를 두지 않는다.
 */
export default function OfficialAccountAdminPage() {
  useEffect(() => {
    const url = resolveOfficialAdminPortalUrl(detectOfficialAdminSurface());
    window.location.replace(url);
  }, []);

  return (
    <div className="flex min-h-[50vh] items-center justify-center bg-slate-950 px-4 text-[14px] font-bold text-slate-300">
      공식계정 전용 콘솔로 이동 중…
    </div>
  );
}
