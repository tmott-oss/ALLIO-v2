import { describe, it, expect, vi, beforeEach } from 'vitest';

// Build hoisted mocks BEFORE importing the SUT.
const usersRows: any[] = [];
const prefsRows: any[] = [];
const createdNotifications: any[] = [];
const dedupeBehavior: { send: boolean; reason: string } = { send: true, reason: 'fresh' };
const sendToTrusteeMock = vi.fn(async () => true);
const sendWhatsAppMock = vi.fn(async () => ({ ok: true, rowId: 'wa_123' }));

vi.mock('../../artifacts/api-server/src/db', () => {
  // Tiny chained query builder that returns the arrays above.
  const makeChain = (rows: any[]) => {
    const builder: any = {
      from: () => builder,
      where: () => Promise.resolve(rows),
      leftJoin: () => builder,
      innerJoin: () => builder,
    };
    return builder;
  };
  let nextRows: any[] = usersRows;
  return {
    db: {
      select: () => {
        // Alternate between users and prefs based on call order.
        const rows = nextRows;
        nextRows = nextRows === usersRows ? prefsRows : usersRows;
        return makeChain(rows);
      },
    },
  };
});

vi.mock('@shared/schema', () => ({
  users: { id: 'id', role: 'role' },
  userNotificationPreferences: { userId: 'userId' },
  userNotifications: { type: 'type', isRead: 'isRead', createdAt: 'createdAt' },
  whatsappOutbox: {},
}));

vi.mock('drizzle-orm', () => ({
  eq: (a: any, b: any) => ({ op: 'eq', a, b }),
  inArray: (a: any, b: any) => ({ op: 'in', a, b }),
  or: (...args: any[]) => ({ op: 'or', args }),
  and: (...args: any[]) => ({ op: 'and', args }),
  desc: (x: any) => x,
  gte: (a: any, b: any) => ({ op: 'gte', a, b }),
  isNotNull: (x: any) => x,
  sql: () => ({}),
}));

vi.mock('../../artifacts/api-server/src/services/notification-service', () => ({
  notificationService: {
    createForUser: vi.fn(async (userId: string, payload: any) => {
      createdNotifications.push({ userId, ...payload });
      return { id: `n_${createdNotifications.length}` };
    }),
  },
}));

vi.mock('../../artifacts/api-server/src/services/openclaw', () => ({
  sendToTrustee: sendToTrusteeMock,
}));

vi.mock('../../artifacts/api-server/src/services/whatsapp-notifier', () => ({
  sendWhatsAppToTrustee: sendWhatsAppMock,
}));

vi.mock('../../artifacts/api-server/src/services/sentinel-alert-dedupe', () => ({
  shouldSendAlert: vi.fn(async () => ({ send: dedupeBehavior.send, reason: dedupeBehavior.reason })),
}));

const { notifyTrusteeAction } = await import('../../artifacts/api-server/src/services/trustee-alerts');

beforeEach(() => {
  usersRows.length = 0;
  prefsRows.length = 0;
  createdNotifications.length = 0;
  dedupeBehavior.send = true;
  dedupeBehavior.reason = 'fresh';
  sendToTrusteeMock.mockClear();
  sendWhatsAppMock.mockClear();
});

describe('notifyTrusteeAction', () => {
  it('fans out to dashboard + telegram (primary) and skips whatsapp when telegram succeeds', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' }, { id: 'u2', role: 'admin' });
    prefsRows.push(
      { userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true, telegramEnabled: true, whatsappEnabled: true,
        muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false },
      { userId: 'u2', trusteeActionRequired: true, dashboardEnabled: true, telegramEnabled: true, whatsappEnabled: true,
        muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false },
    );

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift',
      title: 'Drift detected',
      message: 'two handoffs missed pickup',
      severity: 'high',
      fromAgent: 'SENTINEL',
      entity: 'h:42',
    });

    expect(result.dashboard.recipients).toBe(2);
    expect(result.dashboard.created).toBe(2);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    // Primary/fallback: Telegram succeeded so WhatsApp does NOT fire on non-urgent severity.
    expect(sendWhatsAppMock).not.toHaveBeenCalled();
    expect(result.dedupe.send).toBe(true);
  });

  it('honours severity mute on dashboard fan-out', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1',
      trusteeActionRequired: true,
      dashboardEnabled: true,
      telegramEnabled: false,
      whatsappEnabled: false,
      muteLow: true,
      muteNormal: false,
      muteHigh: false,
      muteUrgent: false,
    });

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift',
      title: 'Low-severity poke',
      message: 'fyi',
      severity: 'low',
      fromAgent: 'SENTINEL',
      entity: 'h:43',
    });

    expect(result.dashboard.created).toBe(0);
  });

  it('fires telegram only and skips whatsapp when telegram succeeds (normal severity)', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: true,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });
    sendToTrusteeMock.mockResolvedValueOnce(true);

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'OK',
      message: 'all good', severity: 'normal', fromAgent: 'SENTINEL', entity: 'h:1',
    });

    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMock).not.toHaveBeenCalled();
    expect(result.telegram).toEqual({ attempted: true, ok: true });
    expect(result.whatsapp.attempted).toBe(false);
  });

  it('falls back to whatsapp when telegram fails (returns falsy)', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: true,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });
    sendToTrusteeMock.mockResolvedValueOnce(false);

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'TG down',
      message: 'fallback', severity: 'high', fromAgent: 'SENTINEL', entity: 'h:2',
    });

    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMock).toHaveBeenCalledTimes(1);
    expect(result.telegram).toEqual({ attempted: true, ok: false });
    expect(result.whatsapp.attempted).toBe(true);
    expect(result.whatsapp.ok).toBe(true);
  });

  it('falls back to whatsapp when telegram throws', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: true,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });
    sendToTrusteeMock.mockRejectedValueOnce(new Error('bot unreachable'));

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'TG throw',
      message: 'fallback', severity: 'high', fromAgent: 'SENTINEL', entity: 'h:3',
    });

    expect(result.telegram).toEqual({ attempted: true, ok: false });
    expect(sendWhatsAppMock).toHaveBeenCalledTimes(1);
  });

  it('fires both channels in parallel for urgent severity', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: true,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });
    sendToTrusteeMock.mockResolvedValueOnce(true);

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'EMERGENCY',
      message: 'urgent', severity: 'urgent', fromAgent: 'SENTINEL', entity: 'h:4',
    });

    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMock).toHaveBeenCalledTimes(1);
    expect(result.telegram.ok).toBe(true);
    expect(result.whatsapp.attempted).toBe(true);
  });

  it('falls back to whatsapp when trustee has no prefs row and telegram fails', async () => {
    // Missing prefs row should apply schema defaults (both channels on),
    // so a Telegram failure must still trigger the WhatsApp fallback.
    usersRows.push({ id: 'u1', role: 'trustee' });
    // No prefs row pushed.
    sendToTrusteeMock.mockResolvedValueOnce(false);

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'No prefs',
      message: 'fallback', severity: 'high', fromAgent: 'SENTINEL', entity: 'h:6',
    });

    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMock).toHaveBeenCalledTimes(1);
    expect(result.whatsapp.attempted).toBe(true);
  });

  it('urgent fires both channels in parallel without waiting on telegram', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: true,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });

    let telegramResolve!: (v: boolean) => void;
    sendToTrusteeMock.mockImplementationOnce(
      () => new Promise<boolean>((res) => { telegramResolve = res; }),
    );

    const promise = notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'EMERGENCY-PARALLEL',
      message: 'urgent', severity: 'urgent', fromAgent: 'SENTINEL', entity: 'h:7',
    });

    // Yield so the parallel sends get kicked off.
    await new Promise((r) => setImmediate(r));

    // WhatsApp must already have fired even though Telegram is still hung.
    expect(sendWhatsAppMock).toHaveBeenCalledTimes(1);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);

    telegramResolve(true);
    const result = await promise;
    expect(result.telegram).toEqual({ attempted: true, ok: true });
    expect(result.whatsapp.attempted).toBe(true);
  });

  it('does NOT fall back to whatsapp when whatsapp is muted by user', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: false,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });
    sendToTrusteeMock.mockResolvedValueOnce(false);

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift', title: 'TG down + WA muted',
      message: 'no fallback', severity: 'high', fromAgent: 'SENTINEL', entity: 'h:5',
    });

    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMock).not.toHaveBeenCalled();
    expect(result.whatsapp.attempted).toBe(false);
  });

  it('skips outbound channels when dedupe says skip', async () => {
    usersRows.push({ id: 'u1', role: 'trustee' });
    prefsRows.push({
      userId: 'u1', trusteeActionRequired: true, dashboardEnabled: true,
      telegramEnabled: true, whatsappEnabled: true,
      muteLow: false, muteNormal: false, muteHigh: false, muteUrgent: false,
    });
    dedupeBehavior.send = false;
    dedupeBehavior.reason = 'cooldown';

    const result = await notifyTrusteeAction({
      alertType: 'handoff_drift',
      title: 'Repeat',
      message: 'same as before',
      severity: 'high',
      fromAgent: 'SENTINEL',
      entity: 'h:42',
    });

    expect(sendToTrusteeMock).not.toHaveBeenCalled();
    expect(sendWhatsAppMock).not.toHaveBeenCalled();
    // Dashboard rows are still created so each trustee sees the row,
    // even though we suppress the noisy outbound fan-out.
    expect(result.dashboard.created).toBe(1);
    expect(result.dedupe.send).toBe(false);
  });
});
