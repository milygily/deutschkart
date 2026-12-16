import * as webpush from 'web-push';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { globalWords, pushSubscriptions, starredWords, users } from '@/db/schema';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export interface NotificationWordItem {
  id: number;
  word: string;
  article: string | null;
  persianMeaning: string;
  exampleDe: string | null;
  exampleFa: string | null;
}

export const DEFAULT_REMINDER_HOURS = [8, 18];
export const MAX_REMINDER_HOURS = 18;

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
  return unique.length > 0 ? unique.slice(0, MAX_REMINDER_HOURS) : DEFAULT_REMINDER_HOURS;
}

/**
 * Picks 2 random words for a lock-screen micro-learning push notification:
 * - Priority 1: User's own Starred Words (⭐)
 * - Fallback (if < 2 starred words or guest): fills remaining slot(s) from globalWords
 */
export async function pickWordsForUserNotification(
  userId: number | null | undefined
): Promise<{ words: NotificationWordItem[]; fromStarred: boolean }> {
  const picked: NotificationWordItem[] = [];
  let fromStarred = false;

  try {
    if (userId) {
      const starredRows = await db
        .select({
          id: globalWords.id,
          word: globalWords.word,
          article: globalWords.article,
          persianMeaning: globalWords.persianMeaning,
          exampleDe: globalWords.exampleDe,
          exampleFa: globalWords.exampleFa,
        })
        .from(starredWords)
        .innerJoin(globalWords, eq(starredWords.wordId, globalWords.id))
        .where(eq(starredWords.userId, userId))
        .orderBy(sql`RANDOM()`)
        .limit(2);

      if (starredRows.length > 0) {
        picked.push(...starredRows);
        fromStarred = true;
      }
    }

    if (picked.length < 2) {
      const needed = 2 - picked.length;
      const existingIds = new Set(picked.map((w) => w.id));
      const fallbackRows = await db
        .select({
          id: globalWords.id,
          word: globalWords.word,
          article: globalWords.article,
          persianMeaning: globalWords.persianMeaning,
          exampleDe: globalWords.exampleDe,
          exampleFa: globalWords.exampleFa,
        })
        .from(globalWords)
        .orderBy(sql`RANDOM()`)
        .limit(needed + 3);

      for (const row of fallbackRows) {
        if (existingIds.has(row.id)) continue;
        existingIds.add(row.id);
        picked.push(row);
        if (picked.length >= 2) break;
      }
    }
  } catch (err) {
    console.error('pickWordsForUserNotification warning:', err);
  }

  return { words: picked, fromStarred };
}

function formatCompactWordLine(prefix: string, item: NotificationWordItem): string {
  const de = item.article ? `${item.article} ${item.word}` : item.word;
  const rawMeaning = item.persianMeaning.trim();
  const shortMeaning =
    rawMeaning.length > 34
      ? rawMeaning
          .split(/[،,]/)
          .slice(0, 2)
          .map((s) => s.trim())
          .filter(Boolean)
          .join('، ')
      : rawMeaning;
  return `${prefix} ${de} = ${shortMeaning}`;
}

function pickShortExampleLine(words: NotificationWordItem[]): string | null {
  const candidates = words
    .map((w) => (w.exampleDe || '').replace(/\s+/g, ' ').trim())
    .filter((ex) => ex.length >= 6);

  if (candidates.length === 0) return null;
  // Prefer the shortest example so the whole notification fits cleanly on iOS Lock Screen
  candidates.sort((a, b) => a.length - b.length);
  const best = candidates[0];
  if (best.length <= 74) {
    return `💬 ${best}`;
  }
  return `💬 ${best.slice(0, 71).trim()}...`;
}

export function buildStarredWordsNotification(params: {
  words: NotificationWordItem[];
  fromStarred: boolean;
  hour: number;
  dateStr: string;
  isTest?: boolean;
}): PushPayload {
  const { words, fromStarred, hour, dateStr, isTest = false } = params;
  const tag = isTest ? `dk-test-${Date.now()}` : `dk-reminder-${dateStr}-${hour}`;

  if (words.length === 0) {
    return {
      title: 'DeutschKart 🇩🇪 · وقت مرور آلمانیه!',
      body: 'بیا چند تا لغت ستاره‌دارت رو در ۵ دقیقه مرور کنیم تا همیشه یادت بمونه ⭐',
      url: '/starred',
      tag,
    };
  }

  const lines: string[] = [];
  if (words[0]) lines.push(formatCompactWordLine('۱)', words[0]));
  if (words[1]) lines.push(formatCompactWordLine('۲)', words[1]));

  const exampleLine = pickShortExampleLine(words);
  if (exampleLine) lines.push(exampleLine);

  const countLabel = words.length >= 2 ? '۲ لغت' : 'لغت';

  let title: string;
  if (isTest) {
    title = fromStarred
      ? `⭐ تست یادآور (${countLabel} ستاره‌دارت)`
      : `🔔 تست یادآور DeutschKart (${countLabel} پیشنهادی)`;
  } else if (fromStarred) {
    if (hour < 12) {
      title = `🌅 مرور صبحگاهی ${countLabel} ستاره‌دار ⭐`;
    } else if (hour >= 17) {
      title = `🌙 مرور عصرگاهی ${countLabel} ستاره‌دار ⭐`;
    } else {
      title = `⭐ مرور ${countLabel} ستاره‌دارت · DeutschKart`;
    }
  } else {
    if (hour < 12) {
      title = `🌅 ${countLabel} آلمانی صبحگاهی · DeutschKart`;
    } else if (hour >= 17) {
      title = `🌙 ${countLabel} آلمانی عصرگاهی · DeutschKart`;
    } else {
      title = `🇩🇪 ${countLabel} آلمانی برای مرور الان`;
    }
  }

  return {
    title,
    body: lines.join('\n'),
    url: fromStarred ? '/starred' : '/learn',
    tag,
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

    const { words, fromStarred } = await pickWordsForUserNotification(sub.userId);
    const payload = buildStarredWordsNotification({
      words,
      fromStarred,
      hour,
      dateStr,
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
