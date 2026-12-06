import { fetchSpaceWorldBootstrap, postEnsureDefaultHome } from "./spaceWorldApi.js";

export const SPACE_WORLD_OPEN_EVENT = "vlue-open-space-world";
export const SPACE_WORLD_LOGIN_HINT_EVENT = "vlue-space-world-need-auth";

let enterInFlight = false;

/**
 * SPACE WORLD 진입 — bootstrap 기준 온보딩/진입 결정.
 * UI 셸은 SPACE_WORLD_OPEN_EVENT 로 연다.
 *
 * @returns {Promise<{ ok: boolean, status: string, message: string, bootstrap?: object, onboardingStep?: string, nextAction?: string, defaultHomeId?: string|null }>}
 */
export async function handleEnterSpaceWorld() {
  if (enterInFlight) {
    return {
      ok: false,
      status: "busy",
      message: "SPACE WORLD에 연결하는 중입니다…"
    };
  }
  enterInFlight = true;

  try {
    const loggedIn = (() => {
      try {
        return localStorage.getItem("vlue_logged_in") === "1";
      } catch {
        return false;
      }
    })();

    if (!loggedIn) {
      window.dispatchEvent(new CustomEvent(SPACE_WORLD_LOGIN_HINT_EVENT));
      return {
        ok: false,
        status: "need_auth",
        message: "SPACE WORLD에 들어가려면 로그인이 필요합니다."
      };
    }

    const { res, data } = await fetchSpaceWorldBootstrap();

    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent(SPACE_WORLD_LOGIN_HINT_EVENT));
      return {
        ok: false,
        status: "need_auth",
        message: "SPACE WORLD에 들어가려면 로그인이 필요합니다."
      };
    }

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        status: "error",
        message: data?.error || "SPACE WORLD 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        retryable: true
      };
    }

    const progress = data?.profile?.progress;
    const step = progress?.step || data?.profile?.onboardingStep || "need_region";
    let nextAction = progress?.nextAction || "select_region";
    let bootstrap = data;
    let defaultHomeId = data?.defaultHomeId ?? data?.profile?.defaultHomeId ?? null;

    // 서버 기준 need_home 이면 멱등 생성 후 재확인
    if (nextAction === "ensure_home") {
      const ensured = await postEnsureDefaultHome();
      if (ensured.res.ok && ensured.data?.ok && ensured.data?.home?.id) {
        defaultHomeId = ensured.data.home.id;
        const again = await fetchSpaceWorldBootstrap();
        if (again.res.ok && again.data?.ok) {
          bootstrap = again.data;
          nextAction = again.data?.profile?.progress?.nextAction || "enter_world";
        } else {
          nextAction = "enter_world";
        }
      }
    }

    const ready =
      bootstrap?.readyForClient === true &&
      (bootstrap?.profile?.progress?.step === "ready" ||
        bootstrap?.profile?.onboardingStep === "ready");

    const payload = {
      bootstrap,
      onboardingStep: bootstrap?.profile?.progress?.step || step,
      nextAction: ready ? "enter_world" : nextAction,
      defaultHomeId: bootstrap?.defaultHomeId ?? defaultHomeId
    };

    window.dispatchEvent(new CustomEvent(SPACE_WORLD_OPEN_EVENT, { detail: payload }));

    if (ready) {
      return {
        ok: true,
        status: "ready",
        message: "SPACE WORLD에 입장합니다.",
        ...payload
      };
    }

    return {
      ok: true,
      status: "onboarding",
      message: "SPACE WORLD 온보딩을 이어서 진행합니다.",
      ...payload
    };
  } catch {
    return {
      ok: false,
      status: "error",
      message: "SPACE WORLD에 연결하지 못했습니다. 네트워크를 확인해 주세요.",
      retryable: true
    };
  } finally {
    enterInFlight = false;
  }
}
