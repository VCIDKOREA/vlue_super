import { useCallback, useEffect, useState } from "react";
import { restoreMarketingAuthUser, vlueMarketingLogout } from "../../lib/vlueAuthApi.js";
import OfficialConsoleDesk from "./OfficialConsoleDesk";

/**
 * 공식계정 전용 콘솔 — 일반 www 홈(헤더/푸터)과 완전 분리된 독립 셸.
 * ops-console(AdminConsoleApp)과 동일한 진입 패턴.
 */
export default function OfficialConsoleApp() {
  const [user, setUser] = useState(() => restoreMarketingAuthUser());
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const restored = restoreMarketingAuthUser();
    setUser(restored);
    setChecking(false);
  }, []);

  const logout = useCallback(() => {
    void vlueMarketingLogout().finally(() => {
      try {
        sessionStorage.removeItem("vlue_auth_audience");
        sessionStorage.removeItem("vlue_official_intent");
        sessionStorage.removeItem("vlue_after_login_view");
      } catch {
        /* ignore */
      }
      setUser(null);
    });
  }, []);

  if (checking) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-950 text-[14px] font-bold text-slate-300">
        공식계정 콘솔 세션 확인 중…
      </div>
    );
  }

  return (
    <OfficialConsoleDesk
      user={user}
      onAuthSuccess={(next) => setUser(next)}
      onLogout={logout}
    />
  );
}
