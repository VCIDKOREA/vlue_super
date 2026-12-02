import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import VLUE_BRAND_LOGO from '../../../assets/vlue-shield-logo.svg?url';
import VlueOnboarding from '../../../components/VlueOnboarding.jsx';
import SignupErrorBoundary from '../../../components/SignupErrorBoundary.jsx';
import PostSignupPaymentModal from '../../../components/PostSignupPaymentModal.jsx';
import KakaoLoginButton from '../../../components/auth/KakaoLoginButton.jsx';
import GoogleLoginButton from '../../../components/auth/GoogleLoginButton.jsx';
import NaverLoginButton from '../../../components/auth/NaverLoginButton.jsx';
import InstagramLoginButton from '../../../components/auth/InstagramLoginButton.jsx';
import { VlueEyeMark } from '../../../components/VlueEyeMark.jsx';
import {
  beginWebSignup,
  restoreMarketingAuthUser,
  VLUE_MARKETING_SESSION_KEY,
  VLUE_APP_SESSION_KEY,
  vlueLoginWithCredentials,
} from '../../../lib/vlueAuthApi.js';
import { isBillableMembershipKind, normalizeMembershipKind } from '../../../lib/membershipBm.js';
import { writePendingPayment } from '../../../lib/postSignupPayment.js';
import { v1WebShell } from '../../../lib/v1ReleaseScope.js';
export type MarketingAuthUser = {
  userId: string;
  loginId: string;
  legalName?: string;
  email: string;
  grade?: 'basic' | 'certified';
};

interface AuthModalProps {
  onClose: () => void;
  onSuccess: (user: MarketingAuthUser) => void;
  initialMode?: Mode;
  autoStartSignup?: boolean;
  /** 개인 | 공식계정 — 공식계정은 SNS·개인 가입 차단 */
  initialAudience?: AuthAudience;
}

type Mode = 'login' | 'signup' | 'signup_certified';
type AuthAudience = 'personal' | 'official';

const SAVED_ID_KEY = 'vlue_saved_login_id';
const SAVED_PASSWORD_KEY = 'vlue_saved_login_password';
const REMEMBER_KEY = 'vlue_remember_login';
const AFTER_LOGIN_KEY = 'vlue_after_login_view';

function readInitialAudience(fallback: AuthAudience): AuthAudience {
  try {
    const stored = sessionStorage.getItem('vlue_auth_audience');
    if (stored === 'official') return 'official';
    if (stored === 'personal') return 'personal';
  } catch {
    /* ignore */
  }
  return fallback;
}

export default function AuthModal({
  onClose,
  onSuccess,
  initialMode = 'login',
  autoStartSignup = false,
  initialAudience = 'personal',
}: AuthModalProps) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [audience, setAudience] = useState<AuthAudience>(() => readInitialAudience(initialAudience));
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [rememberLogin, setRememberLogin] = useState(false);
  const [generalAuthOpen, setGeneralAuthOpen] = useState(false);
  const [hasRestoredLogin, setHasRestoredLogin] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [pwEyeBlinkSeq, setPwEyeBlinkSeq] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [postSignupPaymentOpen, setPostSignupPaymentOpen] = useState(false);
  const [postSignupPending, setPostSignupPending] = useState<{
    membershipKind: string;
    billingCycle: string;
    amountKrw: number;
    label?: string;
  } | null>(null);

  useEffect(() => {
    try {
      const remembered = localStorage.getItem(REMEMBER_KEY) === '1';
      const saved = localStorage.getItem(SAVED_ID_KEY) || '';
      const savedPw = localStorage.getItem(SAVED_PASSWORD_KEY) || '';
      setRememberLogin(remembered);
      if (remembered && saved) {
        setLoginId(saved);
        if (savedPw) setPassword(savedPw);
        setHasRestoredLogin(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const startSignup = (nextMode: Mode = 'signup') => {
    setMode(nextMode);
    beginWebSignup(nextMode);
    setOnboardingOpen(true);
  };

  useEffect(() => {
    if (!autoStartSignup) return;
    if (initialMode !== 'signup' && initialMode !== 'signup_certified') return;
    beginWebSignup(initialMode);
    setMode(initialMode);
    setOnboardingOpen(true);
  }, [autoStartSignup, initialMode]);

  /** PASS redirect 복귀 — AuthModal만 열린 상태에서도 온보딩을 강제 오픈 */
  useEffect(() => {
    try {
      const hasDraft = Boolean(sessionStorage.getItem('vlue_pass_cert_draft_v1'));
      const q = new URLSearchParams(window.location.search || '');
      const hasCertReturn = Boolean(q.get('imp_uid') || q.get('impUid') || q.get('success'));
      if (!hasDraft && !hasCertReturn) return;
      beginWebSignup('signup');
      setMode('signup');
      setOnboardingOpen(true);
    } catch {
      /* ignore */
    }
  }, []);

  const finishPostSignupPayment = () => {
    setPostSignupPaymentOpen(false);
    setPostSignupPending(null);
    onClose();
  };

  const handleOnboardingComplete = (payload?: {
    membershipKind?: string;
    membershipTier?: string;
    postSignupPayment?: {
      membershipKind: string;
      billingCycle: string;
      amountKrw: number;
      label?: string;
    } | null;
  }) => {
    try {
      localStorage.setItem(VLUE_MARKETING_SESSION_KEY, '1');
      localStorage.setItem(VLUE_APP_SESSION_KEY, '1');
    } catch {
      /* ignore */
    }

    const tier = normalizeMembershipKind(payload?.membershipKind || payload?.membershipTier);
    const billable = Boolean(payload?.postSignupPayment && isBillableMembershipKind(tier));
    const webPayEnabled = Boolean(v1WebShell.webSubscribePayment);
    const needsPayment = billable && webPayEnabled;

    if (needsPayment && payload?.postSignupPayment) {
      writePendingPayment(payload.postSignupPayment);
      setPostSignupPending(payload.postSignupPayment);
      setPostSignupPaymentOpen(true);
    }

    setOnboardingOpen(false);
    const user = restoreMarketingAuthUser();
    if (user) onSuccess(user);
    if (!needsPayment) {
      if (billable && webPayEnabled) {
        try {
          window.location.hash = 'checkout';
        } catch {
          /* ignore */
        }
      }
      onClose();
    }
  };

  const togglePasswordVisible = () => {
    setPwEyeBlinkSeq((n) => n + 1);
    setPasswordVisible((v) => !v);
  };

  const persistRememberedCredentials = () => {
    try {
      if (rememberLogin) {
        localStorage.setItem(REMEMBER_KEY, '1');
        localStorage.setItem(SAVED_ID_KEY, String(loginId || '').trim());
        localStorage.setItem(SAVED_PASSWORD_KEY, String(password || ''));
      } else {
        localStorage.removeItem(REMEMBER_KEY);
        localStorage.removeItem(SAVED_ID_KEY);
        localStorage.removeItem(SAVED_PASSWORD_KEY);
      }
    } catch {
      /* ignore */
    }
  };

  const setAudienceTrack = (next: AuthAudience) => {
    setAudience(next);
    setError('');
    setGeneralAuthOpen(next === 'official');
    try {
      sessionStorage.setItem('vlue_auth_audience', next);
      if (next === 'official') {
        sessionStorage.setItem(AFTER_LOGIN_KEY, 'official-console');
      }
    } catch {
      /* ignore */
    }
  };

  const goOfficialApply = () => {
    try {
      sessionStorage.setItem('vlue_auth_audience', 'official');
      sessionStorage.setItem('vlue_official_intent', 'apply');
    } catch {
      /* ignore */
    }
    onClose();
    try {
      const mobile =
        typeof window !== 'undefined' &&
        (window.location.pathname.startsWith('/m/') ||
          (window.matchMedia && window.matchMedia('(max-width: 768px)').matches));
      window.location.assign(mobile ? '/m/official-console' : '/official-console');
    } catch {
      /* ignore */
    }
  };

  const handleLoginSubmit = async () => {
    const id = String(loginId || '').trim();
    const pw = String(password || '').trim();
    if (!id || !pw) {
      setError('아이디와 비밀번호를 입력해 주세요.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      if (audience === 'official') {
        try {
          sessionStorage.setItem(AFTER_LOGIN_KEY, 'official-console');
        } catch {
          /* ignore */
        }
      }
      const result = await vlueLoginWithCredentials({ loginId: id, password: pw });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      persistRememberedCredentials();
      if (result.redirect) return;
      if (audience === 'official') {
        const mobile =
          typeof window !== 'undefined' &&
          (window.location.pathname.startsWith('/m/') ||
            (window.matchMedia && window.matchMedia('(max-width: 768px)').matches));
        window.location.assign(mobile ? '/m/official-console' : '/official-console');
        return;
      }
      onSuccess(result.user);
    } catch {
      setError('서버에 연결할 수 없습니다. API가 실행 중인지 확인해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  if (onboardingOpen) {
    return (
      <>
        <SignupErrorBoundary onCancel={() => setOnboardingOpen(false)}>
          <VlueOnboarding
            layout="marketing"
            signupIntent={mode === 'signup_certified' ? 'trust' : 'general'}
            onComplete={handleOnboardingComplete}
            onCancel={() => setOnboardingOpen(false)}
          />
        </SignupErrorBoundary>
        {v1WebShell.webSubscribePayment ? (
          <PostSignupPaymentModal
            open={postSignupPaymentOpen && Boolean(postSignupPending)}
            pending={postSignupPending}
            onComplete={finishPostSignupPayment}
            onSkip={finishPostSignupPayment}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#191f28]/40" onClick={onClose} />
      <div className="relative max-h-[min(92dvh,760px)] w-full max-w-md overflow-hidden rounded-[28px] border border-slate-200 bg-[#fafbfc] shadow-[0_18px_48px_rgba(15,23,42,0.18)]">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-slate-400 shadow-sm transition hover:text-slate-600 active:scale-95"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex max-h-[min(92dvh,760px)] flex-col items-center overflow-y-auto overscroll-y-contain px-5 pb-6 pt-8 sm:pt-9">
          <img
            src={VLUE_BRAND_LOGO}
            alt=""
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 rounded-2xl object-cover shadow-sm ring-1 ring-blue-900/10"
            draggable={false}
          />
          <h2 className="mt-4 text-[24px] font-bold tracking-tight text-slate-900">VLUÉ</h2>
          <p className="mt-2 w-full max-w-[300px] text-center text-[13px] font-normal leading-snug text-slate-600 [text-wrap:pretty] [word-break:keep-all] sm:max-w-[320px] sm:text-[14px] sm:leading-relaxed">
            검증된 연결로 대화하고, 비즈니스를 이어갑니다.
          </p>

          <div
            className="mt-5 grid w-full max-w-[300px] grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
            role="tablist"
            aria-label="계정 유형"
          >
            <button
              type="button"
              role="tab"
              aria-selected={audience === 'personal'}
              onClick={() => setAudienceTrack('personal')}
              className={`rounded-lg py-2 text-[13px] font-bold transition ${
                audience === 'personal' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              개인
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={audience === 'official'}
              onClick={() => setAudienceTrack('official')}
              className={`rounded-lg py-2 text-[13px] font-bold transition ${
                audience === 'official' ? 'bg-white text-amber-950 shadow-sm' : 'text-slate-500'
              }`}
            >
              공식계정
            </button>
          </div>

          {error ? (
            <p className="mt-4 w-full max-w-[300px] rounded-lg bg-rose-50 px-3 py-2 text-center text-[12px] text-rose-600" role="alert">
              {error}
            </p>
          ) : null}

          {audience === 'official' ? (
            <div className="mt-5 flex w-full max-w-[300px] flex-col items-center">
              <p className="mb-3 w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] font-medium leading-relaxed text-amber-950 [word-break:keep-all]">
                공식계정은 SNS 연동(카카오·구글·네이버·인스타그램)을 사용할 수 없습니다.
                신청 후 VLUÉ 관리자 승인이 필요합니다.
              </p>
              <button
                type="button"
                onClick={goOfficialApply}
                className="w-full rounded-xl border border-amber-300 bg-amber-50 py-3 text-[14px] font-extrabold text-amber-950 transition hover:bg-amber-100 active:scale-[0.99]"
              >
                공식계정 신청하기
              </button>
              <div className="my-3 flex w-full items-center gap-2">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium text-slate-400">또는 로그인</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              <div className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <input
                  type="text"
                  name="loginId"
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="공식계정 아이디"
                  className="w-full border-0 bg-white px-3 py-2.5 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none ring-0"
                  spellCheck={false}
                />
                <div className="h-px bg-slate-100" />
                <div className="relative flex items-center">
                  <input
                    type={passwordVisible ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleLoginSubmit();
                    }}
                    placeholder="비밀번호"
                    className="w-full border-0 bg-white py-2.5 pl-3 pr-11 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none ring-0"
                  />
                  <button
                    type="button"
                    onClick={togglePasswordVisible}
                    className="absolute right-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-50 active:scale-95"
                    aria-label={passwordVisible ? '비밀번호 숨기기' : '비밀번호 표시'}
                  >
                    <VlueEyeMark
                      key={pwEyeBlinkSeq}
                      variant="header"
                      tone="muted"
                      svgWidth={22}
                      svgHeight={20}
                      wrapClassName={`vlue-header-eye-wrap vlue-login-pw-eye ${pwEyeBlinkSeq > 0 ? 'vlue-header-eye-wrap--nav-loading' : ''}`}
                    />
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLoginSubmit()}
                disabled={loading}
                className="mt-3 w-full rounded-xl bg-slate-900 py-3 text-[14px] font-bold text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-70"
              >
                {loading ? '로그인 중…' : '공식계정 로그인하기'}
              </button>
            </div>
          ) : !generalAuthOpen ? (
            <div className="mt-6 flex w-full max-w-[300px] flex-col items-center">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setGeneralAuthOpen(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] py-3.5 text-[15px] font-bold text-white shadow-md shadow-blue-500/20 transition hover:brightness-105 active:scale-[0.99]"
              >
                <span>최초 회원가입 / VLUÉ 로그인</span>
              </button>
              <p className="mt-1.5 w-full text-center text-[11px] font-medium text-blue-700 [word-break:keep-all]">
                처음 이용하시는 경우 휴대폰 본인인증으로 가입해 주세요.
              </p>

              <div className="my-3 flex w-full items-center gap-2">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium text-slate-400">SNS 연동 회원 로그인</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <div className="flex w-full flex-col gap-2">
                <KakaoLoginButton disabled={loading} />
                <GoogleLoginButton disabled={loading} />
                <NaverLoginButton disabled={loading} />
                <InstagramLoginButton disabled={loading} />
              </div>
            </div>
          ) : (
            <div className="mt-6 w-full max-w-[300px]">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <input
                  type="text"
                  name="loginId"
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="가입 시 설정한 아이디"
                  className="w-full border-0 bg-white px-3 py-2.5 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none ring-0"
                  spellCheck={false}
                />
                <div className="h-px bg-slate-100" />
                <div className="relative flex items-center">
                  <input
                    type={passwordVisible ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleLoginSubmit();
                    }}
                    placeholder="비밀번호"
                    className="w-full border-0 bg-white py-2.5 pl-3 pr-11 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none ring-0"
                  />
                  <button
                    type="button"
                    onClick={togglePasswordVisible}
                    className="absolute right-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-50 active:scale-95"
                    aria-label={passwordVisible ? '비밀번호 숨기기' : '비밀번호 표시'}
                    title={passwordVisible ? '비밀번호 숨기기' : '비밀번호 표시'}
                  >
                    <VlueEyeMark
                      key={pwEyeBlinkSeq}
                      variant="header"
                      tone="muted"
                      svgWidth={22}
                      svgHeight={20}
                      wrapClassName={`vlue-header-eye-wrap vlue-login-pw-eye ${pwEyeBlinkSeq > 0 ? 'vlue-header-eye-wrap--nav-loading' : ''}`}
                    />
                  </button>
                </div>
              </div>

              <label className="mt-3 flex cursor-pointer items-start gap-2 text-[12px] text-slate-600">
                <input
                  type="checkbox"
                  checked={rememberLogin}
                  onChange={(e) => setRememberLogin(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-blue-600"
                />
                <span className="min-w-0 leading-snug">아이디·비밀번호 저장</span>
              </label>
              {hasRestoredLogin ? (
                <button
                  type="button"
                  onClick={() => {
                    setLoginId('');
                    setPassword('');
                    setHasRestoredLogin(false);
                    try {
                      localStorage.removeItem(SAVED_ID_KEY);
                      localStorage.removeItem(SAVED_PASSWORD_KEY);
                      localStorage.removeItem(REMEMBER_KEY);
                    } catch {
                      /* ignore */
                    }
                    setRememberLogin(false);
                  }}
                  className="mt-1.5 text-left text-[11px] font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                >
                  다른 아이디로 로그인
                </button>
              ) : null}

              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => void handleLoginSubmit()}
                  disabled={loading}
                  className="w-full rounded-lg bg-blue-600 py-2 text-[13px] font-semibold text-white transition active:scale-[0.99] active:bg-blue-700 disabled:cursor-wait disabled:opacity-70"
                >
                  {loading ? '로그인 중…' : '로그인'}
                </button>
                <button
                  type="button"
                  onClick={() => startSignup('signup')}
                  disabled={loading}
                  className="mt-1.5 w-full rounded-lg border border-indigo-600 bg-indigo-600 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-50"
                >
                  회원가입
                </button>
                <button
                  type="button"
                  onClick={() => startSignup('signup_certified')}
                  disabled={loading}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white py-2 text-[12px] font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.99] disabled:opacity-50"
                >
                  신뢰인증 가입
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setGeneralAuthOpen(false);
                  }}
                  className="mt-3 w-full py-1 text-[12px] font-semibold text-slate-500 transition hover:text-slate-700"
                >
                  간편 로그인으로 돌아가기
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {v1WebShell.webSubscribePayment ? (
        <PostSignupPaymentModal
          open={postSignupPaymentOpen && Boolean(postSignupPending)}
          pending={postSignupPending}
          onComplete={finishPostSignupPayment}
          onSkip={finishPostSignupPayment}
        />
      ) : null}
    </div>
  );
}
