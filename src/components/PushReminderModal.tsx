'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Send,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';

interface PushReminderModalProps {
  open: boolean;
  onClose: () => void;
  onStatusChange?: (active: boolean) => void;
}

const HOUR_OPTIONS: Array<{ hour: number; label: string; period: string }> = [
  { hour: 6, label: '06:00', period: 'صبح زود' },
  { hour: 7, label: '07:00', period: 'صبح زود' },
  { hour: 8, label: '08:00', period: 'صبح' },
  { hour: 9, label: '09:00', period: 'صبح' },
  { hour: 10, label: '10:00', period: 'صبح' },
  { hour: 11, label: '11:00', period: 'صبح' },
  { hour: 12, label: '12:00', period: 'ظهر' },
  { hour: 13, label: '13:00', period: 'ظهر' },
  { hour: 14, label: '14:00', period: 'بعدازظهر' },
  { hour: 15, label: '15:00', period: 'بعدازظهر' },
  { hour: 16, label: '16:00', period: 'عصر' },
  { hour: 17, label: '17:00', period: 'عصر' },
  { hour: 18, label: '18:00', period: 'عصر' },
  { hour: 19, label: '19:00', period: 'عصر' },
  { hour: 20, label: '20:00', period: 'شب' },
  { hour: 21, label: '21:00', period: 'شب' },
  { hour: 22, label: '22:00', period: 'شب' },
  { hour: 23, label: '23:00', period: 'آخر شب' },
];

const QUICK_PRESETS: Array<{ label: string; hours: number[] }> = [
  { label: '۲ بار (۸ و ۱۸)', hours: [8, 18] },
  { label: '۴ بار (۸، ۱۲، ۱۶، ۲۰)', hours: [8, 12, 16, 20] },
  { label: '۶ بار (۸، ۱۱، ۱۴، ۱۷، ۲۰، ۲۲)', hours: [8, 11, 14, 17, 20, 22] },
  { label: 'هر ۲ ساعت (۸ تا ۲۲)', hours: [8, 10, 12, 14, 16, 18, 20, 22] },
];

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output.buffer;
}

function detectIsIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches
  );
}

function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
  } catch {
    return 'Europe/Berlin';
  }
}

export function PushReminderModal({
  open,
  onClose,
  onStatusChange,
}: PushReminderModalProps) {
  const [supported, setSupported] = useState(true);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [subscribed, setSubscribed] = useState(false);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [reminderHours, setReminderHours] = useState<number[]>([8, 18]);
  const [skipIfGoalMet, setSkipIfGoalMet] = useState(false);
  const [timezone, setTimezone] = useState('Europe/Berlin');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const syncCurrentStatus = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const ios = detectIsIOS();
    const standalone = detectIsStandalone();
    setIsIOS(ios);
    setIsStandalone(standalone);
    setTimezone(detectTimezone());

    const hasPush =
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;
    setSupported(hasPush);

    if (!hasPush) {
      setLoading(false);
      onStatusChange?.(false);
      return;
    }

    setPermission(Notification.permission);

    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      const sub = await reg.pushManager.getSubscription();
      if (sub?.endpoint) {
        setEndpoint(sub.endpoint);
        const res = await fetch(
          `/api/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`,
          { cache: 'no-store' }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            subscribed?: boolean;
            enabled?: boolean;
            reminderHours?: number[];
            skipIfGoalMet?: boolean;
          };
          const active = Boolean(data.subscribed && data.enabled);
          setSubscribed(active);
          if (Array.isArray(data.reminderHours) && data.reminderHours.length > 0) {
            setReminderHours(data.reminderHours);
          }
          if (typeof data.skipIfGoalMet === 'boolean') {
            setSkipIfGoalMet(data.skipIfGoalMet);
          }
          onStatusChange?.(active);
        }
      } else {
        setSubscribed(false);
        setEndpoint(null);
        onStatusChange?.(false);
      }
    } catch {
      // ignore initial check errors
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  useEffect(() => {
    syncCurrentStatus();
  }, [syncCurrentStatus]);

  useEffect(() => {
    if (open) {
      setFeedback(null);
      syncCurrentStatus();
    }
  }, [open, syncCurrentStatus]);

  async function handleEnablePush() {
    setFeedback(null);
    setSaving(true);
    try {
      const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
      if (!vapidPublicKey) {
        throw new Error('کلید نوتیفیکیشن سرور هنوز تنظیم نشده است.');
      }

      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        throw new Error(
          'اجازه نوتیفیکیشن داده نشد. از تنظیمات گوشی (Notifications) نوتیفیکیشن DeutschKart را فعال کن.'
        );
      }

      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const subJson = sub.toJSON();
      const tz = detectTimezone();
      const hoursToSave = reminderHours.length > 0 ? reminderHours : [8, 18];

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: subJson,
          reminderHours: hoursToSave,
          timezone: tz,
          enabled: true,
          skipIfGoalMet,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'خطا در فعال‌سازی یادآور');
      }

      setEndpoint(sub.endpoint);
      setSubscribed(true);
      setTimezone(tz);
      onStatusChange?.(true);
      setFeedback({
        type: 'ok',
        text: 'یادآور روزانه فعال شد! می‌توانی همین الان دکمه تست را بزنی 🎉',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'خطا در فعال‌سازی نوتیفیکیشن. لطفاً دوباره امتحان کن.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function persistPreferences(nextHours: number[], nextSkip: boolean) {
    if (!subscribed || !endpoint) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint,
          reminderHours: nextHours,
          timezone: detectTimezone(),
          enabled: true,
          skipIfGoalMet: nextSkip,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'خطا در ذخیره ساعت‌ها');
      }
      setFeedback({ type: 'ok', text: 'ساعت‌های یادآوری ذخیره شد ✓' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات',
      });
    } finally {
      setSaving(false);
    }
  }

  function toggleHour(hour: number) {
    setReminderHours((prev) => {
      const exists = prev.includes(hour);
      if (exists && prev.length === 1) {
        setFeedback({ type: 'err', text: 'حداقل یک ساعت یادآوری باید انتخاب باشد.' });
        return prev;
      }
      const next = exists
        ? prev.filter((h) => h !== hour)
        : [...prev, hour].sort((a, b) => a - b).slice(0, 18);
      void persistPreferences(next, skipIfGoalMet);
      return next;
    });
  }

  function applyPreset(hours: number[]) {
    const sorted = [...hours].sort((a, b) => a - b);
    setReminderHours(sorted);
    void persistPreferences(sorted, skipIfGoalMet);
  }

  function toggleSkipIfGoalMet() {
    const next = !skipIfGoalMet;
    setSkipIfGoalMet(next);
    void persistPreferences(reminderHours, next);
  }

  async function handleDisablePush() {
    setSaving(true);
    setFeedback(null);
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await fetch('/api/push/subscribe', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          await sub.unsubscribe().catch(() => {});
        } else if (endpoint) {
          await fetch('/api/push/subscribe', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint }),
          });
        }
      }
      setSubscribed(false);
      setEndpoint(null);
      onStatusChange?.(false);
      setFeedback({ type: 'ok', text: 'یادآور روزانه روی این دستگاه غیرفعال شد.' });
    } catch {
      setFeedback({ type: 'err', text: 'خطا در غیرفعال‌سازی یادآور.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTest() {
    if (!endpoint) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'ارسال نوتیفیکیشن تستی ناموفق بود.');
      }
      setFeedback({
        type: 'ok',
        text: 'نوتیفیکیشن تستی ارسال شد! تا چند ثانیه دیگر روی گوشی ظاهر می‌شود 🔔',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ارسال نوتیفیکیشن تستی',
      });
    } finally {
      setTesting(false);
    }
  }

  if (!open) return null;

  const needsIOSHomeScreen = isIOS && !isStandalone && !supported;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-[2rem] sm:rounded-[2rem] bg-white border-2 border-slate-100 shadow-2xl p-5 sm:p-6 pb-safe-bar space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl border-b-4 flex items-center justify-center shadow-sm ${
                subscribed
                  ? 'bg-emerald-500 border-emerald-700 text-white'
                  : 'bg-amber-400 border-amber-600 text-white'
              }`}
            >
              {subscribed ? <BellRing className="w-6 h-6" /> : <Bell className="w-6 h-6" />}
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-800">
                یادآور تمرین روزانه 🔔
              </h2>
              <p className="text-xs font-bold text-slate-400">
                نوتیفیکیشن هوشمند روی گوشی حتی وقتی برنامه بسته است
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="w-9 h-9 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center shrink-0 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Loading */}
        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-sm font-bold text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin" />
            در حال بررسی وضعیت گوشی...
          </div>
        ) : needsIOSHomeScreen ? (
          <div className="rounded-2xl bg-amber-50 border-2 border-amber-200 p-4 space-y-2.5 text-right">
            <div className="flex items-center gap-2 text-sm font-black text-amber-800">
              <Smartphone className="w-5 h-5 shrink-0" />
              یک قدم تا فعال‌سازی در آیفون
            </div>
            <p className="text-xs sm:text-sm font-bold text-amber-900/80 leading-relaxed">
              اپل نوتیفیکیشن را فقط زمانی فعال می‌کند که برنامه را از آیکون روی{' '}
              <strong>صفحه اصلی (Home Screen)</strong> باز کنی:
            </p>
            <ol className="text-xs font-extrabold text-amber-900 space-y-1.5 list-decimal list-inside">
              <li>
                اگر هنوز اضافه نکردی، دکمه Share ⬆️ را بزن و{' '}
                <span className="font-de">Add to Home Screen</span> را انتخاب کن.
              </li>
              <li>برنامه را از آیکون DeutschKart روی صفحه اصلی باز کن و دوباره روی زنگوله 🔔 بزن!</li>
            </ol>
          </div>
        ) : !supported ? (
          <div className="rounded-2xl bg-slate-50 border-2 border-slate-200 p-4 text-xs sm:text-sm font-bold text-slate-600 leading-relaxed">
            این مرورگر از Push Notification پشتیبانی نمی‌کند. روی آیفون (iOS 16.4+) برنامه را از
            طریق Add to Home Screen باز کن، یا در اندروید و کامپیوتر با Chrome/Safari امتحان کن.
          </div>
        ) : (
          <>
            {/* Status Banner */}
            <div
              className={`rounded-2xl border-2 p-3.5 flex items-center justify-between gap-2 ${
                subscribed
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {subscribed ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <Clock className="w-5 h-5 text-slate-400 shrink-0" />
                )}
                <div className="leading-tight">
                  <div className="text-xs sm:text-sm font-black text-slate-800">
                    {subscribed ? 'یادآور روی این دستگاه فعال است' : 'یادآور هنوز فعال نشده'}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 font-de mt-0.5">
                    منطقه زمانی: {timezone}
                  </div>
                </div>
              </div>
              {subscribed && (
                <span className="rounded-full bg-emerald-500 text-white text-[10px] font-black px-2.5 py-1">
                  فعال ✓
                </span>
              )}
            </div>

            {permission === 'denied' && (
              <div className="rounded-2xl bg-rose-50 border-2 border-rose-200 p-3 text-xs font-bold text-rose-700 leading-relaxed">
                اجازه نوتیفیکیشن در تنظیمات گوشی بسته است. لطفاً به{' '}
                <strong>Settings → Notifications → DeutschKart</strong> برو و{' '}
                <strong>Allow Notifications</strong> را روشن کن.
              </div>
            )}

            {/* Starred Words Micro-Learning Info */}
            <div className="rounded-2xl bg-amber-50 border border-amber-200/90 px-3.5 py-2.5 text-xs font-bold text-amber-900 leading-relaxed">
              ⭐ در هر نوتیفیکیشن <strong>۲ کلمه از کلمات ستاره‌دارت</strong> همراه با معنی فارسی و
              یک مثال کوتاه آلمانی برایت می‌آید تا روی صفحه قفل گوشی هم مرور کنی!
            </div>

            {/* Hour Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-black text-slate-700">
                  ⏰ ساعت‌های یادآوری روزانه:
                </span>
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-black text-emerald-700">
                  {reminderHours.length} بار در روز
                </span>
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((preset) => {
                  const isExact =
                    preset.hours.length === reminderHours.length &&
                    preset.hours.every((h, idx) => reminderHours[idx] === h);
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={saving}
                      onClick={() => applyPreset(preset.hours)}
                      className={`rounded-xl border px-2.5 py-1 text-[11px] font-extrabold transition ${
                        isExact
                          ? 'bg-emerald-100 border-emerald-400 text-emerald-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50/60'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* All 18 Hours Grid (06:00 - 23:00) */}
              <div className="grid grid-cols-6 sm:grid-cols-6 gap-1.5" dir="ltr">
                {HOUR_OPTIONS.map((opt) => {
                  const active = reminderHours.includes(opt.hour);
                  return (
                    <button
                      key={opt.hour}
                      type="button"
                      disabled={saving}
                      onClick={() => toggleHour(opt.hour)}
                      title={`${opt.label} (${opt.period})`}
                      className={`rounded-xl border-2 py-2 px-0.5 text-center transition ${
                        active
                          ? 'bg-emerald-500 border-emerald-600 text-white shadow-xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/40'
                      }`}
                    >
                      <div className="font-de text-xs font-black">{opt.label}</div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] font-bold text-slate-400 leading-relaxed">
                هر چند ساعت از ۶ صبح تا ۱۱ شب که دوست داری می‌توانی هم‌زمان انتخاب کنی (بازه ارسال
                بین ۰ تا ۱۵ دقیقه پس از هر ساعت).
              </p>
            </div>

            {/* Smart skip toggle */}
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 border border-slate-200/80 p-3">
              <div className="leading-tight">
                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  وقتی هدف XP امروز کامل شد یادآوری نفرست
                </div>
                <div className="text-[11px] font-medium text-slate-400 mt-0.5">
                  اگر امروز تمرینت را انجام دادی، مزاحمت نمی‌شوم
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={toggleSkipIfGoalMet}
                className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${
                  skipIfGoalMet ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    skipIfGoalMet ? '-translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Feedback message */}
            {feedback && (
              <div
                className={`rounded-2xl p-3 text-xs font-extrabold leading-relaxed ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                    : 'bg-rose-50 border border-rose-200 text-rose-700'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Primary Actions */}
            <div className="space-y-2 pt-1">
              {!subscribed ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleEnablePush}
                  className="btn-3d w-full rounded-2xl bg-emerald-500 border-b-4 border-emerald-700 text-white py-3.5 font-black text-sm sm:text-base flex items-center justify-center gap-2 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <BellRing className="w-5 h-5" />
                  )}
                  فعال‌سازی یادآور ({reminderHours.length} بار در روز)
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={testing || saving}
                    onClick={handleSendTest}
                    className="btn-3d rounded-2xl bg-sky-500 border-b-4 border-sky-700 text-white py-3 font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 hover:bg-sky-400 disabled:opacity-50"
                  >
                    {testing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    ارسال تست فوری 🔔
                  </button>
                  <button
                    type="button"
                    disabled={saving || testing}
                    onClick={handleDisablePush}
                    className="btn-3d rounded-2xl bg-rose-50 border-2 border-rose-200 border-b-4 text-rose-600 py-3 font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <BellOff className="w-4 h-4" />
                    غیرفعال کردن
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
