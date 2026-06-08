/**
 * Channel status service — surfaces a single, dashboard-friendly view of
 * which trustee alert channels are actually configured & reachable right
 * now. Mirrors the `whatsappStatus()` pattern from whatsapp-notifier and
 * adds a live Telegram bot.getMe() ping plus an in-memory record of when
 * each channel was last test-fired from the Trustee Action Center.
 */
import TelegramBot from 'node-telegram-bot-api';
import { whatsappStatus } from './whatsapp-notifier';

export type ChannelKey = 'dashboard' | 'telegram' | 'whatsapp';

export interface ChannelStatus {
  channel: ChannelKey;
  configured: boolean;
  reachable: boolean;
  detail: string;
  /** Provider/transport identifier (e.g. 'meta', 'twilio', 'telegram-bot'). */
  provider?: string | null;
  /** Recipient or chat id (redacted for display). */
  recipient?: string | null;
  /** Last "Send test alert" attempt for this channel — ISO string or null. */
  lastTestAt?: string | null;
  /** Whether the most recent test attempt succeeded. */
  lastTestOk?: boolean | null;
}

// In-memory record of last test-fire per channel. Cleared on process
// restart, which matches the existing behavior of the other in-process
// stores in this service (e.g. circuit breakers).
type TestRecord = { at: string; ok: boolean };
const lastTestByChannel: Record<ChannelKey, TestRecord | null> = {
  dashboard: null,
  telegram: null,
  whatsapp: null,
};

export function recordChannelTest(channel: ChannelKey, ok: boolean): void {
  lastTestByChannel[channel] = { at: new Date().toISOString(), ok };
}

function maskRecipient(value: string | null | undefined): string | null {
  if (!value) return null;
  const s = String(value);
  if (s.length <= 4) return '****';
  return `${s.slice(0, 3)}…${s.slice(-2)}`;
}

/**
 * Confirm the Telegram bot token is valid and TELEGRAM_CHAT_ID is set by
 * making a single bot.getMe() call. Times out after 5s so a hung Telegram
 * API can't stall the dashboard.
 */
export async function telegramStatus(): Promise<ChannelStatus> {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  const chatId = process.env.TELEGRAM_CHAT_ID || '';
  const last = lastTestByChannel.telegram;

  if (!token) {
    return {
      channel: 'telegram',
      configured: false,
      reachable: false,
      detail: 'TELEGRAM_BOT_TOKEN is not set',
      provider: 'telegram-bot',
      recipient: null,
      lastTestAt: last?.at ?? null,
      lastTestOk: last?.ok ?? null,
    };
  }
  if (!chatId) {
    return {
      channel: 'telegram',
      configured: false,
      reachable: false,
      detail: 'TELEGRAM_CHAT_ID is not set',
      provider: 'telegram-bot',
      recipient: null,
      lastTestAt: last?.at ?? null,
      lastTestOk: last?.ok ?? null,
    };
  }

  try {
    const bot = new TelegramBot(token, { polling: false });
    const timeout = new Promise<never>((_resolve, reject) =>
      setTimeout(() => reject(new Error('telegram getMe timed out after 5s')), 5000),
    );
    const me: TelegramBot.User = await Promise.race([bot.getMe(), timeout]);
    return {
      channel: 'telegram',
      configured: true,
      reachable: true,
      detail: me.username ? `Connected as @${me.username}` : 'Connected',
      provider: 'telegram-bot',
      recipient: maskRecipient(chatId),
      lastTestAt: last?.at ?? null,
      lastTestOk: last?.ok ?? null,
    };
  } catch (err: any) {
    return {
      channel: 'telegram',
      configured: true,
      reachable: false,
      detail: `bot.getMe() failed: ${err?.message ?? 'unknown error'}`,
      provider: 'telegram-bot',
      recipient: maskRecipient(chatId),
      lastTestAt: last?.at ?? null,
      lastTestOk: last?.ok ?? null,
    };
  }
}

export function dashboardStatus(): ChannelStatus {
  // The in-app dashboard is always available — alert rows are written to
  // user_notifications so trustees see them on next load.
  const last = lastTestByChannel.dashboard;
  return {
    channel: 'dashboard',
    configured: true,
    reachable: true,
    detail: 'In-app notifications always deliver',
    provider: 'in-app',
    recipient: null,
    lastTestAt: last?.at ?? null,
    lastTestOk: last?.ok ?? null,
  };
}

export function whatsappChannelStatus(): ChannelStatus {
  const s = whatsappStatus();
  const last = lastTestByChannel.whatsapp;
  if (s.provider === 'none') {
    return {
      channel: 'whatsapp',
      configured: false,
      reachable: false,
      detail: 'WhatsApp is turned off — trustee alerts are delivered via Telegram',
      provider: null,
      recipient: null,
      lastTestAt: last?.at ?? null,
      lastTestOk: last?.ok ?? null,
    };
  }
  if (!s.configured) {
    return {
      channel: 'whatsapp',
      configured: false,
      reachable: false,
      detail: `${s.provider} provider configured, but WHATSAPP_TRUSTEE_NUMBER is missing`,
      provider: s.provider,
      recipient: null,
      lastTestAt: last?.at ?? null,
      lastTestOk: last?.ok ?? null,
    };
  }
  return {
    channel: 'whatsapp',
    configured: true,
    // We treat a configured provider+recipient as "reachable"; an actual
    // send is what the Send-test-alert button is for.
    reachable: true,
    detail: `Ready via ${s.provider}`,
    provider: s.provider,
    recipient: maskRecipient(s.recipient),
    lastTestAt: last?.at ?? null,
    lastTestOk: last?.ok ?? null,
  };
}

export async function getChannelStatuses(): Promise<{
  channels: ChannelStatus[];
  checkedAt: string;
}> {
  const [tg] = await Promise.all([telegramStatus()]);
  return {
    channels: [dashboardStatus(), tg, whatsappChannelStatus()],
    checkedAt: new Date().toISOString(),
  };
}
