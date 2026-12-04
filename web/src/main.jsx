import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import AdminSecretApp from "./components/AdminSecretApp.jsx";
import AdminConsoleApp from "./components/admin-console/AdminConsoleApp.jsx";
import OfficialConsoleApp from "./components/official-console/OfficialConsoleApp.jsx";
import SuperAdminHqApp from "./components/hq/SuperAdminHqApp.jsx";
import VlueMarketingApp from "./site/VlueMarketingApp.jsx";
import ShowcaseWebApp from "./site/web/ShowcaseWebApp.jsx";
import { isShowcaseWebRoute } from "./lib/showcaseWebRoute.js";
import { isFamilyGuardRoute } from "./lib/familyGuardRoute.js";
import FamilyGuardPage from "./components/family/FamilyGuardPage.jsx";
import AppRootErrorBoundary from "./components/AppRootErrorBoundary.jsx";
import { isCurrentUrlAdminEntry } from "./lib/adminEntryPath.js";
import { isSuperAdminHqEntry } from "./lib/hqRoute.js";
import { isAdminConsoleEntry } from "./lib/adminRoute.js";
import {
  isOfficialConsoleEntry,
  redirectLegacyOfficialAdminToConsole
} from "./lib/officialConsoleRoute.js";
import { resolveSiteShell } from "./lib/siteMode.js";
import BrowserAppBlockedPage from "./components/BrowserAppBlockedPage.jsx";
import VmapInviteBridgePage from "./components/VmapInviteBridgePage.jsx";
import WwwStagingLockGate from "./components/WwwStagingLockGate.jsx";
import "./index.css";
import "./styles.css";
import "./styles/vlue-wide-shell.css";
import { applyAppSettingsToDocument } from "./lib/vlueAppSettings.js";
import { logProductionEnvBinding } from "./config.js";
import { ensurePricingConfigLoaded } from "./lib/pricingConfig.js";
import { VLUE_ANDROID_APP_UA_TOKEN } from "./lib/vlueClientAccess.js";

function isVmapInviteBridgePath(pathname = "") {
  const p = String(pathname || "").replace(/\/+$/, "") || "/";
  return p === "/invite/vmap";
}

try {
  if (typeof navigator !== "undefined" && String(navigator.userAgent || "").includes(VLUE_ANDROID_APP_UA_TOKEN)) {
    document.documentElement.classList.add("vlue-android-app");
  }
} catch {
  /* ignore */
}

/** www.vlue.kr/showcase · /biz → /#showcase · /#biz (해시 라우팅) */
function normalizeWwwShowcaseManagePath() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/showcase" && path !== "/biz") return;
  const view = path.slice(1);
  const search = window.location.search || "";
  window.history.replaceState(null, "", `/${search}#${view}`);
}

/** /refund · /refund/ · /terms · /privacy · /account-deletion → /#refund 등 */
const WWW_LEGAL_PATH_VIEWS = {
  "/terms": "terms",
  "/privacy": "privacy",
  "/refund": "refund",
  "/account-deletion": "account-deletion"
};

function normalizeWwwLegalPathname() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const view = WWW_LEGAL_PATH_VIEWS[path];
  if (!view) return;
  const search = window.location.search || "";
  window.history.replaceState(null, "", `/${search}#${view}`);
}

normalizeWwwShowcaseManagePath();
normalizeWwwLegalPathname();
const redirectedToOfficialConsole = redirectLegacyOfficialAdminToConsole();

applyAppSettingsToDocument();
logProductionEnvBinding();
ensurePricingConfigLoaded().catch(() => undefined);

function isPortoneV2PaymentCallbackPath(pathname = "") {
  const p = String(pathname || "").replace(/\/+$/, "") || "/";
  return p === "/app/payment/v2/callback" || p === "/payment/v2/callback";
}

const PortoneV2PaymentCallback = lazy(() => import("./components/PortoneV2PaymentCallback.jsx"));

const adminPath = import.meta.env.VITE_ADMIN_PATH;
const showOfficialConsole = isOfficialConsoleEntry();
const showAdminConsole = !showOfficialConsole && isAdminConsoleEntry();
const showHq = !showOfficialConsole && !showAdminConsole && isSuperAdminHqEntry();
const showAdminGate =
  !showOfficialConsole && !showAdminConsole && !showHq && adminPath && isCurrentUrlAdminEntry(adminPath);
const siteShell = resolveSiteShell();
const showPortoneV2Callback =
  typeof window !== "undefined" && isPortoneV2PaymentCallbackPath(window.location.pathname);
const showcasePublic =
  typeof window !== "undefined" && isShowcaseWebRoute(window.location.pathname);
const familyGuardPublic =
  typeof window !== "undefined" && isFamilyGuardRoute(window.location.pathname);

const rootEl = document.getElementById("root");
if (!rootEl) {
  document.body.innerHTML =
    '<p style="padding:24px;font-family:sans-serif">앱 루트(#root)를 찾을 수 없습니다.</p>';
} else if (!redirectedToOfficialConsole) {
  const vmapInviteBridge =
    typeof window !== "undefined" && isVmapInviteBridgePath(window.location.pathname);

  let Shell = App;
  if (showPortoneV2Callback) Shell = PortoneV2PaymentCallback;
  else if (familyGuardPublic) Shell = FamilyGuardPage;
  else if (vmapInviteBridge) Shell = VmapInviteBridgePage;
  else if (showOfficialConsole) Shell = OfficialConsoleApp;
  else if (showAdminConsole) Shell = AdminConsoleApp;
  else if (showHq) Shell = SuperAdminHqApp;
  else if (showAdminGate) Shell = AdminSecretApp;
  else if (showcasePublic) Shell = ShowcaseWebApp;
  else if (siteShell === "blocked") Shell = BrowserAppBlockedPage;
  else if (siteShell === "marketing") Shell = VlueMarketingApp;

  const appBlocked = siteShell === "blocked";
  /* 공개 쇼케이스·가족보호 링크·V-Map 초대·공식계정 콘솔은 Coming Soon 잠금 없이 바로 연다 */
  const shellTree =
    appBlocked || showcasePublic || familyGuardPublic || vmapInviteBridge || showOfficialConsole ? (
      <Shell />
    ) : (
      <WwwStagingLockGate>
        <Shell />
      </WwwStagingLockGate>
    );

  createRoot(rootEl).render(
    <React.StrictMode>
      <AppRootErrorBoundary>
        {showPortoneV2Callback ? (
          <Suspense fallback={<div style={{ padding: 24, textAlign: "center" }}>결제 확인 중…</div>}>
            {shellTree}
          </Suspense>
        ) : (
          shellTree
        )}
      </AppRootErrorBoundary>
    </React.StrictMode>
  );
}
