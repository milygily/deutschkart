import * as webpush from 'web-push';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { germanIdioms, globalWords, pushSubscriptions, users } from '@/db/schema';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export const DEFAULT_REMINDER_HOURS = [8, 18];

let vapidConfigured = false;

export function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:reminders@deutschkart.vercel.app';
  if (!publicKey || !privateKey) return false;

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

/**
 * Returns local YYYY-MM-DD and 0..23 hour in the subscriber's IANA timezone (e.g. Europe/Berlin).
 * Falls back cleanly to Europe/Berlin if an invalid timezone string was stored.
 */
export function getLocalDateAndHour(now: Date, timeZone: string): { dateStr: string; hour: number } {
  const safeTz = (() => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format(now);
      return timeZone;
    } catch {
      return 'Europe/Berlin';
    }
  })();

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;

  return { dateStr: `${year}-${month}-${day}`, hour };
}

export function sanitizeReminderHours(raw: unknown): number[] {
  if (!Array.isArray(raw)) return DEFAULT_REMINDER_HOURS;
  const unique = Array.from(
    new Set(
      raw
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 23)
    )
  ).sort((a, b) => a - b);
  return unique.length > 0 ? unique.slice(0, 6) : DEFAULT_REMINDER_HOURS;
}

export async function pickDailyMotivationSnippet(): Promise<{
  wordSnippet: string | null;
  idiomSnippet: string | null;
}> {
  try {
    const [wordRows, idiomRows] = await Promise.all([
      db
        .select({
          article: globalWords.article,
          word: globalWords.word,
          persianMeaning: globalWords.persianMeaning,
        })
        .from(globalWords)
        .orderBy(sql`RANDOM()`)
        .limit(1),
      db
        .select({
          expressionDe: germanIdioms.expressionDe,
          persianEquivalent: germanIdioms.persianEquivalent,
        })
        .from(germanIdioms)
        .orderBy(sql`RANDOM()`)
        .limit(1),
    ]);

    const w = wordRows[0];
    const wordSnippet = w
      ? `${w.article ? `${w.article} ` : ''}${w.word} = ${w.persianMeaning}`
      : null;

    const idm = idiomRows[0];
    const idiomSnippet = idm ? `«${idm.expressionDe}» (${idm.persianEquivalent})` : null;

    return { wordSnippet, idiomSnippet };
  } catch {
    return { wordSnippet: null, idiomSnippet: null };
  }
}

export function buildReminderPayload(params: {
  hour: number;
  dateStr: string;
  userName?: string | null;
  streakCount?: number;
  dailyXp?: number;
  dailyGoal?: number;
  wordSnippet?: string | null;
  idiomSnippet?: string | null;
}): PushPayload {
  const {
    hour,
    dateStr,
    userName,
    streakCount = 0,
    dailyXp = 0,
    dailyGoal = 50,
    wordSnippet,
    idiomSnippet,
  } = params;

  const greetingName = userName ? `${userName} جان` : 'رفیق';
  const remainingXp = Math.max(0, dailyGoal - dailyXp);
  const isMorning = hour < 13;
  const isEvening = hour >= 17;

  if (isMorning) {
    if (wordSnippet) {
      return {
        title: `🌅 صبح بخیر ${greetingName}! لغت صبحگاهی آلمانی`,
        body: `${wordSnippet} — فقط ۵ دقیقه تمرین در DeutschKart روزت رو می‌سازه!`,
        url: '/learn',
        tag: `dk-reminder-${dateStr}-${hour}`,
      };
    }
    return {
      title: `🌅 صبح بخیر ${greetingName}! وقت تمرین آلمانیه`,
      body: '۵ دقیقه مرور لغات و گرامر B1 همین اول صبح کلی جلو می‌اندازتت 🇩🇪',
      url: '/learn',
      tag: `dk-reminder-${dateStr}-${hour}`,
    };
  }

  if (isEvening) {
    if (streakCount > 0 && remainingXp > 0) {
      return {
        title: `🔥 زنجیره ${streakCount} روزه‌ت رو حفظ کن!`,
        body: `فقط ${remainingXp} XP تا تکمیل هدف امروزت مونده — بیا یک تمرین کوتاه ۵ دقیقه‌ای بزنیم!`,
        url: '/learn',
        tag: `dk-reminder-${dateStr}-${hour}`,
      };
    }
    if (idiomSnippet) {
      return {
        title: `✨ عصر بخیر ${greetingName}! اصطلاح امروز رو بلدی؟`,
        body: `${idiomSnippet} — بزن بریم چند تا کلمه مرور کنیم!`,
        url: '/idioms',
        tag: `dk-reminder-${dateStr}-${hour}`,
      };
    }
    return {
      title: `🇩🇪 ساعت تمرین عصرگاهی DeutschKart!`,
      body: 'بیا چند تا فلش‌کارت و تمرین گرامری مرور کنیم تا آلمانی‌ت همیشه تازه بمونه 💪',
      url: '/grammar',
      tag: `dk-reminder-${dateStr}-${hour}`,
    };
  }

  // Afternoon / custom hour
  return {
    title: `⚡ وقت یک استراحت ۵ دقیقه‌ای با آلمانی!`,
    body: wordSnippet
      ? `کلمه الان: ${wordSnippet} — بزن بریم مرور کنیم!`
      : 'یک درس کوتاه در DeutschKart بزن تا امتیاز روزانه‌ت بالا بره 🇩🇪',
    url: '/learn',
    tag: `dk-reminder-${dateStr}-${hour}`,
  };
}

export async function sendWebPushToSub(
  sub: { id: number; endpoint: string; p256dh: string; auth: string },
  payload: PushPayload
): Promise<'sent' | 'expired' | 'error'> {
  if (!ensureVapidConfigured()) {
    throw new Error('VAPID keys are not configured');
  }

  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify(payload),
      {
        TTL: 60 * 60, // 1 hour
        urgency: 'normal',
      }
    );
    return 'sent';
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode;
    if (statusCode === 404 || statusCode === 410) {
      // Subscription permanently revoked or app removed from device -> clean up automatically
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
      return 'expired';
    }
    console.error('Web Push delivery error:', statusCode, err);
    return 'error';
  }
}

export async function dispatchDueReminders(now = new Date()) {
  if (!ensureVapidConfigured()) {
    return { checked: 0, sent: 0, skipped: 0, expired: 0, errors: 0 };
  }

  const activeSubs = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      timezone: pushSubscriptions.timezone,
      reminderHours: pushSubscriptions.reminderHours,
      skipIfGoalMet: pushSubscriptions.skipIfGoalMet,
      lastSentSlot: pushSubscriptions.lastSentSlot,
      userName: users.name,
      streakCount: users.streakCount,
      dailyXp: users.dailyXp,
      dailyXpDate: users.dailyXpDate,
      dailyGoal: users.dailyGoal,
    })
    .from(pushSubscriptions)
    .leftJoin(users, eq(pushSubscriptions.userId, users.id))
    .where(eq(pushSubscriptions.enabled, true));

  if (activeSubs.length === 0) {
    return { checked: 0, sent: 0, skipped: 0, expired: 0, errors: 0 };
  }

  const { wordSnippet, idiomSnippet } = await pickDailyMotivationSnippet();

  let sent = 0;
  let skipped = 0;
  let expired = 0;
  let errors = 0;

  for (const sub of activeSubs) {
    const { dateStr, hour } = getLocalDateAndHour(now, sub.timezone || 'Europe/Berlin');
    const hours = sanitizeReminderHours(sub.reminderHours);

    if (!hours.includes(hour)) {
      skipped += 1;
      continue;
    }

    const slotKey = `${dateStr}-${hour}`;
    if (sub.lastSentSlot === slotKey) {
      skipped += 1;
      continue;
    }

    const effectiveDailyXp = sub.dailyXpDate === dateStr ? sub.dailyXp || 0 : 0;
    const effectiveGoal = sub.dailyGoal || 50;

    if (sub.skipIfGoalMet && sub.userId && effectiveDailyXp >= effectiveGoal) {
      await db
        .update(pushSubscriptions)
        .set({ lastSentSlot: slotKey, updatedAt: new Date() })
        .where(eq(pushSubscriptions.id, sub.id));
      skipped += 1;
      continue;
    }

    const payload = buildReminderPayload({
      hour,
      dateStr,
      userName: sub.userName,
      streakCount: sub.streakCount || 0,
      dailyXp: effectiveDailyXp,
      dailyGoal: effectiveGoal,
      wordSnippet,
      idiomSnippet,
    });

    const outcome = await sendWebPushToSub(sub, payload);
    if (outcome === 'sent') {
      sent += 1;
      await db
        .update(pushSubscriptions)
        .set({ lastSentSlot: slotKey, updatedAt: new Date() })
        .where(eq(pushSubscriptions.id, sub.id));
    } else if (outcome === 'expired') {
      expired += 1;
    } else {
      errors += 1;
    }
  }

  return { checked: activeSubs.length, sent, skipped, expired, errors };
}
