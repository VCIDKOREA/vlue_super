import { heartbeatSpaceHomeVisit, joinSpaceHomeVisit, leaveSpaceHomeVisit } from "./spaceWorldApi.js";

/** heartbeat 주기 — 서버 TTL(90s)보다 짧게 */
const HEARTBEAT_INTERVAL_MS = 35_000;

/**
 * HOME 방문 세션 클라이언트 관리.
 * leave 실패·브라우저 종료는 서버 TTL로 정리된다고 가정하지 않고 최선을 다해 leave.
 */
export function createSpaceHomeVisitSession() {
  let homeId = null;
  let visitId = null;
  let timer = null;
  let heartbeatInFlight = false;
  let stopped = true;

  async function tick() {
    if (stopped || !homeId || !visitId || heartbeatInFlight) return;
    heartbeatInFlight = true;
    try {
      const { res, data } = await heartbeatSpaceHomeVisit(homeId, visitId);
      if (!res.ok || !data?.ok) {
        /* 만료·권한 오류 시 로컬 세션 정리 — 재join은 UI에서 */
        if (res.status === 409 || res.status === 403 || res.status === 404) {
          visitId = null;
          stopTimers();
        }
      }
    } catch {
      /* 네트워크 단절 — TTL 대기 */
    } finally {
      heartbeatInFlight = false;
    }
  }

  function stopTimers() {
    if (timer != null) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  return {
    getVisitId: () => visitId,
    getHomeId: () => homeId,

    async join(nextHomeId) {
      stopped = false;
      homeId = nextHomeId;
      const { res, data } = await joinSpaceHomeVisit(nextHomeId, "web");
      if (!res.ok || !data?.ok || !data.visit?.id) {
        return { ok: false, error: data?.error || "입장에 실패했습니다.", data };
      }
      visitId = data.visit.id;
      stopTimers();
      timer = window.setInterval(() => {
        void tick();
      }, HEARTBEAT_INTERVAL_MS);
      return { ok: true, data };
    },

    async leave() {
      stopped = true;
      stopTimers();
      const hid = homeId;
      const vid = visitId;
      homeId = null;
      visitId = null;
      if (!hid || !vid) return { ok: true, skipped: true };
      try {
        const { res, data } = await leaveSpaceHomeVisit(hid, vid);
        return { ok: res.ok && data?.ok !== false, data };
      } catch {
        return { ok: false, networkError: true };
      }
    },

    dispose() {
      void this.leave();
    }
  };
}
