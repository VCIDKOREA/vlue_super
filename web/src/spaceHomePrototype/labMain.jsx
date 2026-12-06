/**
 * SPACE HOME Living Lab 전용 엔트리.
 * App / pricing / auth / Prisma / API 를 로드하지 않는다.
 */
import React from "react";
import { createRoot } from "react-dom/client";
import SpaceHomeLivingLabApp from "./SpaceHomeLivingLabApp.jsx";

const rootEl = document.getElementById("root");
if (!rootEl) {
  document.body.innerHTML =
    '<p style="padding:24px;font-family:sans-serif;color:#fff">루트를 찾을 수 없습니다.</p>';
} else {
  createRoot(rootEl).render(
    <React.StrictMode>
      <SpaceHomeLivingLabApp />
    </React.StrictMode>
  );
}
