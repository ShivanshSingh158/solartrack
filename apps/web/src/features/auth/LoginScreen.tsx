import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { ApiService } from '../../shared/api/solarApi';
import { SolarTrackLogo } from '../../shared/components/SolarTrackLogo';

interface LoginScreenProps {
  onLoginSuccess: (user?: any) => void;
}

interface SavedProfile {
  username: string;
  password?: string;
  quickSignInToken?: string;
  displayName?: string;
  accountsCount?: number;
  plantCount?: number;
  savedAt: number;
}

const SAVED_PROFILE_STORAGE_KEY = 'solartrack_saved_profile';

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [savedProfile, setSavedProfile] = useState<SavedProfile | null>(() => {
    try {
      const raw = localStorage.getItem(SAVED_PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.username && (parsed.quickSignInToken || parsed.password)) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return null;
  });

  const [isQuickMode, setIsQuickMode] = useState<boolean>(() => Boolean(savedProfile));
  const [username, setUsername] = useState<string>(() => savedProfile?.username || '');
  const [password, setPassword] = useState<string>('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // Optional 2nd Waaree ID right on Login screen (both 1-Click & Manual modes)
  const [showSecondAccount, setShowSecondAccount] = useState(false);
  const [secondUsername, setSecondUsername] = useState('');
  const [secondPassword, setSecondPassword] = useState('');
  const [showSecondPassword, setShowSecondPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const primaryUserRef = useRef<HTMLInputElement>(null);
  const errorBannerId = useId();
  const secondPanelId = useId();

  // Live IST Clock + Solar Arc (runs inside effect, keeping render pure)
  const [clockState, setClockState] = useState(() => {
    const d = new Date();
    return {
      hour: d.getHours(),
      totalMinutes: d.getHours() * 60 + d.getMinutes(),
      label:
        d.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }) + ' IST',
    };
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      setClockState({
        hour: d.getHours(),
        totalMinutes: d.getHours() * 60 + d.getMinutes(),
        label:
          d.toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }) + ' IST',
      });
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  const atmosphericTheme = useMemo(() => {
    const h = clockState.hour;
    if (h >= 6 && h < 12) {
      return {
        canvasBg: 'from-[#F6F6F3] via-[#FAF8F0] to-[#EEF5F0]',
        sunColor: '#EAB308',
        periodLabel: 'Morning Sun',
      };
    }
    if (h >= 12 && h < 16) {
      return {
        canvasBg: 'from-[#F6F6F3] via-[#FBFDF7] to-[#EFF7FB]',
        sunColor: '#F59E0B',
        periodLabel: 'Peak Solar Hours',
      };
    }
    if (h >= 16 && h < 19) {
      return {
        canvasBg: 'from-[#F6F6F3] via-[#FDF7F0] to-[#F5F3EF]',
        sunColor: '#EA580C',
        periodLabel: 'Evening Glow',
      };
    }
    return {
      canvasBg: 'from-[#F4F5F6] via-[#F6F6F3] to-[#EEF2F6]',
      sunColor: '#0284C7',
      periodLabel: 'Night Standby',
    };
  }, [clockState.hour]);

  const { sunX, sunY, isSunUp } = useMemo(() => {
    const dawnMin = 6 * 60 + 27;
    const duskMin = 17 * 60 + 19;
    const m = clockState.totalMinutes;
    if (m < dawnMin) return { sunX: 60, sunY: 122, isSunUp: false };
    if (m > duskMin) return { sunX: 620, sunY: 122, isSunUp: false };
    const ratio = (m - dawnMin) / (duskMin - dawnMin);
    const x = 60 + ratio * (620 - 60);
    const y = 122 - 4 * (122 - 24) * ratio * (1 - ratio);
    return { sunX: Math.round(x), sunY: Math.round(y), isSunUp: true };
  }, [clockState.totalMinutes]);

  const persistSavedTokenProfile = (
    userObj: any,
    fallbackUsername: string,
    quickToken?: string | null
  ) => {
    const tokenToKeep = quickToken || savedProfile?.quickSignInToken;
    if (!tokenToKeep) return;
    try {
      const profileToStore: SavedProfile = {
        username: userObj?.username || fallbackUsername,
        displayName: userObj?.displayName || userObj?.username || fallbackUsername,
        quickSignInToken: tokenToKeep,
        accountsCount: userObj?.accountsCount || 1,
        plantCount: userObj?.plantCount || 1,
        savedAt: Date.now(),
      };
      localStorage.setItem(SAVED_PROFILE_STORAGE_KEY, JSON.stringify(profileToStore));
      setSavedProfile(profileToStore);
    } catch {
      // Ignore storage quota errors
    }
  };

  const maybeLinkSecondAccount = async (
    baseUser: any,
    fallbackUsername: string,
    quickToken?: string | null
  ): Promise<{ finalUser: any; secondErr?: string }> => {
    const u2 = secondUsername.trim();
    const p2 = secondPassword.trim();
    if (!showSecondAccount || (!u2 && !p2)) {
      return { finalUser: baseUser };
    }
    if (!u2 || !p2) {
      return {
        finalUser: baseUser,
        secondErr: 'Signed in with ID #1, but ID #2 was incomplete. You can add it inside Settings.',
      };
    }
    setLoadingStage(`Connecting 2nd ID (${u2})...`);
    const linkRes = await ApiService.addAccount(u2, p2);
    if (linkRes?.errno === 0) {
      const mergedUser = linkRes.user || baseUser;
      persistSavedTokenProfile(mergedUser, fallbackUsername, quickToken);
      return { finalUser: mergedUser };
    }
    return {
      finalUser: baseUser,
      secondErr:
        linkRes?.error ||
        'Signed in with ID #1, but could not verify ID #2 password. Check Settings to retry.',
    };
  };

  const executeLogin = async (userToSubmit: string, passToSubmit: string) => {
    setErrorMessage(null);
    setIsLoading(true);
    setLoadingStage(showSecondAccount && secondUsername.trim() ? 'Signing in ID #1...' : 'Signing in...');

    try {
      const res = await ApiService.login({
        username: userToSubmit.trim(),
        password: passToSubmit.trim(),
        rememberMe,
      });
      if (res && res.authenticated) {
        if (rememberMe && res.quickSignInToken) {
          persistSavedTokenProfile(res.user, userToSubmit.trim(), res.quickSignInToken);
        }
        const { finalUser, secondErr } = await maybeLinkSecondAccount(
          res.user,
          userToSubmit.trim(),
          res.quickSignInToken
        );
        if (secondErr) {
          setErrorMessage(secondErr);
          if (rememberMe && res.quickSignInToken) setIsQuickMode(true);
          return;
        }
        onLoginSuccess(finalUser);
      } else {
        setErrorMessage(
          res?.error || 'Incorrect Waaree username or password. Please check and try again.'
        );
        primaryUserRef.current?.focus();
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not reach server. Please check your internet connection.');
    } finally {
      setIsLoading(false);
      setLoadingStage('');
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeLogin(username, password);
  };

  const handleQuickLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!savedProfile) return;

    if (savedProfile.quickSignInToken) {
      setErrorMessage(null);
      setIsLoading(true);
      setLoadingStage('Unlocking saved systems...');
      try {
        const res = await ApiService.quickSignIn(savedProfile.quickSignInToken);
        if (res && res.authenticated) {
          persistSavedTokenProfile(res.user, savedProfile.username, savedProfile.quickSignInToken);
          const { finalUser, secondErr } = await maybeLinkSecondAccount(
            res.user,
            savedProfile.username,
            savedProfile.quickSignInToken
          );
          if (secondErr) {
            setErrorMessage(secondErr);
            return;
          }
          onLoginSuccess(finalUser);
          return;
        }
        setErrorMessage(res?.error || 'Saved 1-Click session expired. Please enter your password once.');
        setIsQuickMode(false);
      } catch (err: any) {
        setErrorMessage(err?.message || 'Network error during 1-Click Sign-In.');
      } finally {
        setIsLoading(false);
        setLoadingStage('');
      }
      return;
    }

    if (savedProfile.password) {
      await executeLogin(savedProfile.username, savedProfile.password);
    }
  };

  const handleRemoveSavedProfile = async () => {
    const tokenToRevoke = savedProfile?.quickSignInToken;
    try {
      localStorage.removeItem(SAVED_PROFILE_STORAGE_KEY);
    } catch {}
    setSavedProfile(null);
    setIsQuickMode(false);
    setPassword('');
    setShowSecondAccount(false);
    if (tokenToRevoke) {
      await ApiService.logout({ forgetDevice: true, quickSignInToken: tokenToRevoke });
    }
  };

  const hasSecondFilled = showSecondAccount && Boolean(secondUsername.trim() && secondPassword.trim());

  return (
    <div
      className={`min-h-screen w-full overflow-x-hidden flex flex-col lg:flex-row bg-gradient-to-br ${atmosphericTheme.canvasBg} text-slate-900 font-sans selection:bg-emerald-500/20 relative`}
    >
      {/* Subtle Apple-style off-white & solar-emerald ambient light fields */}
      <div className="absolute -top-36 -left-32 w-[560px] h-[560px] bg-amber-200/20 rounded-full blur-[150px] pointer-events-none" />
      <div className="absolute -bottom-36 left-[28%] w-[520px] h-[520px] bg-emerald-200/20 rounded-full blur-[150px] pointer-events-none" />

      {/* ===================================================================== */}
      {/* LEFT STAGE: CALM APPLE SOLAR HERO OVERVIEW                             */}
      {/* ===================================================================== */}
      <section className="w-full lg:w-[54%] flex flex-col justify-between p-6 sm:p-10 lg:p-14 xl:p-16 relative z-10">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SolarTrackLogo size={42} className="shadow-xs rounded-2xl shrink-0" />
            <div>
              <div className="text-lg font-extrabold tracking-tight text-slate-900 flex items-center gap-2">
                <span>SolarTrack</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                  Live ₹
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Waaree Cloud · Web &amp; Mobile Sync
              </p>
            </div>
          </div>

          <div className="apple-glass-pill px-3 py-1.5 rounded-full flex items-center gap-2 text-xs text-slate-600 font-semibold shrink-0">
            <Sun className="w-3.5 h-3.5 text-amber-500" />
            <span className="hidden sm:inline">{atmosphericTheme.periodLabel}</span>
            <span className="hidden sm:inline text-slate-300">•</span>
            <span className="num text-slate-800">{clockState.label}</span>
          </div>
        </header>

        <div className="my-auto py-8 max-w-xl space-y-6">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-[2.5rem] font-extrabold text-slate-900 tracking-tight leading-[1.14]">
              All your rooftop solar systems, in one calm screen.
            </h1>
            <p className="text-sm sm:text-[15px] text-slate-600 font-normal leading-relaxed">
              Live power generation, 5-minute sun graphs, panel cleanliness reminders, and clear monthly Rupee (₹) bill savings across one or multiple Waaree accounts.
            </p>
          </div>

          {/* Frosted Glass Solar Curve Card */}
          <div className="apple-glass-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between text-xs pb-2.5 border-b border-slate-200/60">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                </span>
                <span className="font-bold text-slate-800">Today’s Sunlight Curve</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100/90 text-slate-600 font-semibold text-[11px]">
                Combined or Single View
              </span>
            </div>

            <div className="py-1">
              <svg viewBox="0 0 680 148" className="w-full h-32 sm:h-36 overflow-visible" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="appleSolarFillGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.16" />
                    <stop offset="45%" stopColor="#F59E0B" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.0" />
                  </linearGradient>
                  <linearGradient id="appleSolarLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#059669" />
                    <stop offset="40%" stopColor="#F59E0B" />
                    <stop offset="70%" stopColor="#D97706" />
                    <stop offset="100%" stopColor="#059669" />
                  </linearGradient>
                </defs>

                <line x1="40" y1="42" x2="640" y2="42" stroke="#E2E8F0" strokeOpacity="0.65" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="40" y1="82" x2="640" y2="82" stroke="#E2E8F0" strokeOpacity="0.65" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="40" y1="122" x2="640" y2="122" stroke="#CBD5E1" strokeWidth="1.2" />
                <line x1="340" y1="24" x2="340" y2="122" stroke="#CBD5E1" strokeWidth="1" strokeDasharray="2 3" />

                <path
                  d="M 60 122 C 160 120, 230 24, 340 24 C 450 24, 520 120, 620 122"
                  stroke="#94A3B8"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                  strokeOpacity="0.45"
                />
                <path
                  d="M 60 122 C 160 120, 235 30, 340 30 C 445 30, 520 120, 620 122 L 620 122 L 60 122 Z"
                  fill="url(#appleSolarFillGrad)"
                />
                <path
                  d="M 60 122 C 160 120, 235 30, 340 30 C 445 30, 520 120, 620 122"
                  stroke="url(#appleSolarLineGrad)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <circle cx="340" cy="30" r="3.5" fill="#D97706" />

                <g transform={`translate(${sunX}, ${sunY})`}>
                  <circle cx="0" cy="0" r="14" fill={atmosphericTheme.sunColor} fillOpacity={isSunUp ? 0.22 : 0.08} />
                  <circle cx="0" cy="0" r="5.5" fill={atmosphericTheme.sunColor} stroke="#FFFFFF" strokeWidth="2" />
                </g>

                <text x="60" y="138" fill="#64748B" fontSize="10.5" fontWeight="600" textAnchor="middle">Sunrise</text>
                <text x="340" y="138" fill="#334155" fontSize="10.5" fontWeight="700" textAnchor="middle">Peak Sun Hours</text>
                <text x="620" y="138" fill="#64748B" fontSize="10.5" fontWeight="600" textAnchor="middle">Sunset</text>
              </svg>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-emerald-600" />
                <span>Combine 2+ Waaree IDs in 1 click</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Synced with Phone App</span>
              </span>
            </div>
          </div>
        </div>

        <footer className="hidden lg:flex items-center gap-5 text-xs text-slate-400 font-medium">
          <span>Pure ₹ Rupee Savings</span>
          <span>•</span>
          <span>5-Minute Live Sync</span>
        </footer>
      </section>

      {/* ===================================================================== */}
      {/* RIGHT STAGE: APPLE GLASS SIGN-IN & OPTIONAL 2ND ACCOUNT LINKING       */}
      {/* ===================================================================== */}
      <section className="w-full lg:w-[46%] flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-white/75 backdrop-blur-3xl lg:border-l lg:border-white/90 lg:shadow-[-24px_0_60px_-16px_rgba(15,23,42,0.06)] relative z-20">
        <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
          <div className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            <span>Protected Waaree Login</span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold text-[11px]">
            1-Click Ready
          </span>
        </div>

        <div className="my-auto py-8 max-w-md w-full mx-auto">
          <div className="apple-glass-card rounded-3xl p-6 sm:p-8 space-y-5">
            {isQuickMode && savedProfile ? (
              /* MODE A: 1-Click Sign-In + Optional 2nd ID Linker */
              <form onSubmit={handleQuickLogin} className="space-y-5" aria-label="1-Click Solar Sign-In">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Saved Profile Ready
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
                    Welcome back
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Unlock your live solar dashboard in one click.
                  </p>
                </div>

                {errorMessage && (
                  <div
                    id={errorBannerId}
                    role="status"
                    aria-live="polite"
                    className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"
                  >
                    {errorMessage}
                  </div>
                )}

                {/* Saved Account Pill Card */}
                <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80 flex items-center gap-3.5 shadow-2xs">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-700 text-white flex items-center justify-center font-extrabold text-lg shrink-0 shadow-xs">
                    {(savedProfile.displayName || savedProfile.username).charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 text-sm truncate">
                      {savedProfile.displayName || savedProfile.username}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      @{savedProfile.username}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11.5px] text-emerald-700 font-semibold mt-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>
                        {(savedProfile.plantCount || 1) > 1
                          ? `All ${savedProfile.plantCount} Solar Systems Active`
                          : '1-Click Encrypted Vault Active'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 1-Click Primary Sign-In Focus (uxpeak: single hero CTA first, secondary link below) */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[48px] py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-bold text-sm tracking-tight transition duration-150 shadow-md hover:shadow-lg disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>{loadingStage || 'Signing in...'}</span>
                    </>
                  ) : (
                    <>
                      <span>{hasSecondFilled ? 'Sign In & Link 2nd ID' : 'Continue to Dashboard'}</span>
                      <ArrowRight className="w-4 h-4 text-emerald-400 group-hover:translate-x-1 transition" />
                    </>
                  )}
                </button>

                {/* Quiet secondary disclosure for linking a 2nd ID during 1-Click */}
                <div>
                  <button
                    type="button"
                    aria-expanded={showSecondAccount}
                    aria-controls={secondPanelId}
                    onClick={() => setShowSecondAccount((prev) => !prev)}
                    className="w-full px-3 py-2 rounded-xl flex items-center justify-between text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Plus className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Also link a 2nd Waaree ID</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                        showSecondAccount ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showSecondAccount && (
                    <fieldset
                      id={secondPanelId}
                      className="mt-2 rounded-2xl border border-slate-200/80 px-4 pb-4 pt-3 space-y-3 bg-slate-50/70"
                    >
                      <legend className="sr-only">Second Waaree Account Details</legend>
                      <div>
                        <label
                          htmlFor="quick-second-username"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          2nd Waaree ID or Mobile
                        </label>
                        <input
                          id="quick-second-username"
                          name="second_username"
                          type="text"
                          value={secondUsername}
                          onChange={(e) => setSecondUsername(e.target.value)}
                          placeholder="Second Waaree username"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          enterKeyHint="next"
                          className="w-full min-h-[44px] bg-white border border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 rounded-xl px-3.5 py-2 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus-visible:outline-none transition"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="quick-second-password"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          2nd Account Password
                        </label>
                        <div className="relative">
                          <input
                            id="quick-second-password"
                            name="second_password"
                            type={showSecondPassword ? 'text' : 'password'}
                            value={secondPassword}
                            onChange={(e) => setSecondPassword(e.target.value)}
                            placeholder="Password for 2nd account"
                            autoComplete="new-password"
                            enterKeyHint="done"
                            className="w-full min-h-[44px] bg-white border border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 rounded-xl px-3.5 py-2 pr-10 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus-visible:outline-none transition"
                          />
                          <button
                            type="button"
                            aria-pressed={showSecondPassword}
                            aria-label={showSecondPassword ? 'Hide second password' : 'Show second password'}
                            onClick={() => setShowSecondPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showSecondPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </fieldset>
                  )}
                </div>

                <div className="pt-1 flex items-center justify-between text-xs text-slate-500">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setIsQuickMode(false);
                    }}
                    className="font-semibold text-slate-700 hover:text-slate-900 hover:underline cursor-pointer py-1"
                  >
                    Use another account
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveSavedProfile}
                    className="flex items-center gap-1 text-slate-400 hover:text-rose-600 transition cursor-pointer py-1"
                    title="Forget saved account on this browser"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Forget</span>
                  </button>
                </div>
              </form>
            ) : (
              /* MODE B: Manual Sign-In Form + Optional 2nd Account Section */
              <form
                onSubmit={handleManualSubmit}
                method="POST"
                className="space-y-4"
                aria-label="Sign in with Waaree credentials"
              >
                <div>
                  <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                    Waaree Cloud Sign-In
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
                    Sign In
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Sign in with 1 or connect 2 Waaree IDs right here.
                  </p>
                </div>

                {errorMessage && (
                  <div
                    id={errorBannerId}
                    role="status"
                    aria-live="polite"
                    className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"
                  >
                    {errorMessage}
                  </div>
                )}

                <div>
                  <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Waaree ID or Mobile <span aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      ref={primaryUserRef}
                      id="login-username"
                      name="username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Enter Waaree username"
                      required
                      autoComplete="username"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      enterKeyHint="next"
                      aria-invalid={errorMessage ? true : undefined}
                      aria-describedby={errorMessage ? errorBannerId : undefined}
                      className="w-full min-h-[48px] bg-white border border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 rounded-2xl px-3.5 py-2.5 pr-10 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus-visible:outline-none transition"
                    />
                    <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password <span aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      required
                      autoComplete="current-password"
                      enterKeyHint={showSecondAccount ? 'next' : 'done'}
                      className="w-full min-h-[48px] bg-white border border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 rounded-2xl px-3.5 py-2.5 pr-11 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus-visible:outline-none transition"
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-1.5 rounded-lg transition focus-visible:outline-2 focus-visible:outline-emerald-600"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Expandable 2nd Waaree Account right on Sign-In */}
                <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={showSecondAccount}
                    aria-controls={secondPanelId}
                    onClick={() => setShowSecondAccount((prev) => !prev)}
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-100/70 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Plus className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Also connect a 2nd Waaree ID (optional)</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                        showSecondAccount ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showSecondAccount && (
                    <fieldset
                      id={secondPanelId}
                      className="px-4 pb-4 pt-2 border-t border-slate-200/60 space-y-3 bg-white/80"
                    >
                      <legend className="sr-only">Optional Second Waaree Account</legend>
                      <div>
                        <label
                          htmlFor="manual-second-username"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          2nd Waaree ID or Mobile
                        </label>
                        <input
                          id="manual-second-username"
                          name="second_username"
                          type="text"
                          value={secondUsername}
                          onChange={(e) => setSecondUsername(e.target.value)}
                          placeholder="Second Waaree username"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          enterKeyHint="next"
                          className="w-full min-h-[44px] bg-white border border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 rounded-xl px-3.5 py-2 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus-visible:outline-none transition"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="manual-second-password"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          2nd Account Password
                        </label>
                        <div className="relative">
                          <input
                            id="manual-second-password"
                            name="second_password"
                            type={showSecondPassword ? 'text' : 'password'}
                            value={secondPassword}
                            onChange={(e) => setSecondPassword(e.target.value)}
                            placeholder="Password for 2nd account"
                            autoComplete="new-password"
                            enterKeyHint="done"
                            className="w-full min-h-[44px] bg-white border border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 rounded-xl px-3.5 py-2 pr-10 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus-visible:outline-none transition"
                          />
                          <button
                            type="button"
                            aria-pressed={showSecondPassword}
                            aria-label={showSecondPassword ? 'Hide second password' : 'Show second password'}
                            onClick={() => setShowSecondPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showSecondPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </fieldset>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs pt-0.5">
                  <label
                    htmlFor="remember-device"
                    className="flex items-center gap-2 cursor-pointer select-none text-slate-600 font-medium py-1"
                  >
                    <input
                      id="remember-device"
                      name="rememberMe"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600 border-slate-300 rounded cursor-pointer"
                    />
                    <span>Save for 1-Click Sign-In</span>
                  </label>

                  {savedProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage(null);
                        setIsQuickMode(true);
                      }}
                      className="font-semibold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer py-1"
                    >
                      Back to saved
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[48px] mt-1 py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-bold text-sm tracking-tight transition duration-150 shadow-md hover:shadow-lg disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>{loadingStage || 'Signing in...'}</span>
                    </>
                  ) : (
                    <>
                      <span>{hasSecondFilled ? 'Sign In & Connect Both' : 'Sign In'}</span>
                      <ArrowRight className="w-4 h-4 text-emerald-400 group-hover:translate-x-1 transition" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>

        <footer className="flex items-center justify-between text-xs text-slate-400 font-medium">
          <span>Encrypted 1-Click Vault</span>
          <span>SolarTrack · India</span>
        </footer>
      </section>
    </div>
  );
};
