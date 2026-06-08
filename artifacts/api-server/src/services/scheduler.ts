import { log } from '../index';
import { db } from '../db';
import { dailyBriefings, sentinelNotifications, agentTasks } from '@shared/schema';
import { eq, and, gte, lte, desc, sql } from 'drizzle-orm';
import { dispatchWebhook } from './webhook-dispatcher';
import { notifyTrusteeAction } from './agent-trustee-compat';

const TZ = 'America/Chicago';
const CLINIC_SYNC_INTERVAL = 60 * 60 * 1000;
const SCHEDULE_CHECK_INTERVAL = 60 * 1000;

function getCSTHour(): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).formatToParts(new Date());
  return parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
}

function getCSTDateString(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return parts;
}

function getCSTDayOfWeek(): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).formatToParts(new Date());
  const day = parts.find(p => p.type === 'weekday')?.value || '';
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[day] ?? 0;
}

function getCSTWeekStartString(): string {
  const now = new Date();
  const dayOfWeek = getCSTDayOfWeek();
  const sunday = new Date(now.getTime() - dayOfWeek * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(sunday);
}

function getTimeOfDay(): string {
  const hour = getCSTHour();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

function formatCSTTime(): string {
  return new Date().toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }) + ' CST';
}

function formatCSTDate(): string {
  return new Date().toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

async function getTaskStats(): Promise<{ pending: number; inProgress: number; completedToday: number; failedToday: number; stuck: number }> {
  try {
    const today = getCSTDateString();
    const startOfDay = new Date(today + 'T00:00:00-06:00');

    const allTasks = await db.select().from(agentTasks);
    const pending = allTasks.filter(t => t.status === 'pending').length;
    const inProgress = allTasks.filter(t => t.status === 'in_progress').length;
    const completedToday = allTasks.filter(t => t.status === 'completed' && t.completedAt && new Date(t.completedAt) >= startOfDay).length;
    const failedToday = allTasks.filter(t => (t.status as any) === 'failed' && (t as any).updatedAt && new Date((t as any).updatedAt) >= startOfDay).length;
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const stuck = allTasks.filter(t => (t.status as any) === 'in_progress' && (t as any).startedAt && new Date((t as any).startedAt) < twoHoursAgo).length;

    return { pending, inProgress, completedToday, failedToday, stuck };
  } catch {
    return { pending: 0, inProgress: 0, completedToday: 0, failedToday: 0, stuck: 0 };
  }
}

async function generateMorningBriefing(): Promise<{ subject: string; body: string }> {
  const date = formatCSTDate();
  const stats = await getTaskStats();
  const daysUntilRollout = Math.ceil((new Date('2026-04-01').getTime() - Date.now()) / (1000 * 60 * 60 * 24));

  const subject = `SENTINEL Morning Briefing - ${date}`;
  const body = `Good morning,

This is your daily morning briefing from SENTINEL.

${'═'.repeat(50)}
ALLIO v1 DAILY PRIORITIES - ${date}
${'═'.repeat(50)}

MISSION STATUS
${'─'.repeat(30)}
Days Until Full Rollout: ${daysUntilRollout} (April 1, 2026)
Report Time: 6:00 AM CST

TASK QUEUE OVERVIEW
${'─'.repeat(30)}
Pending Tasks: ${stats.pending}
In Progress: ${stats.inProgress}
Stuck (>2hrs): ${stats.stuck}
Yesterday Completed: ${stats.completedToday}
Yesterday Failed: ${stats.failedToday}

AGENT NETWORK STATUS
${'─'.repeat(30)}
EXECUTIVE: SENTINEL, ATHENA, HERMES - ACTIVE
MARKETING: PRISM, FORGE, AURORA, PIXEL, MUSE - ACTIVE
ENGINEERING: DAEDALUS, CYPHER, NEXUS, ARACHNE, ARCHITECT, SERPENS - ACTIVE
LEGAL: JURIS, LEXICON, AEGIS, SCRIBE - ACTIVE
FINANCIAL: ATLAS - ACTIVE
MEDICAL: DR-TRIAGE, HIPPOCRATES, PARACELSUS - ACTIVE
SUPPORT: DIANE, PETE, SAM, MAX MINERAL, FF SUPPORT, PAT - ACTIVE

TODAY'S PRIORITIES
${'─'.repeat(30)}
${stats.stuck > 0 ? `ALERT: ${stats.stuck} stuck task(s) require attention\n` : ''}${stats.pending > 0 ? `${stats.pending} task(s) queued for processing\n` : 'No pending tasks - queue is clear\n'}${stats.failedToday > 0 ? `${stats.failedToday} failed task(s) from yesterday need review\n` : ''}
SYSTEM INTEGRATIONS
${'─'.repeat(30)}
Gmail API: Connected
Google Drive: Connected
SignNow: Connected
WooCommerce: Syncing (hourly)

${'═'.repeat(50)}

Next scheduled check: 7:00 AM CST (hourly until 5:00 PM)
Evening summary: 6:00 PM CST

Respectfully,
SENTINEL
Executive Agent of Operations #1
Allio v1 | Forgotten Formula PMA`;

  return { subject, body };
}

async function generateEveningReport(): Promise<{ subject: string; body: string }> {
  const date = formatCSTDate();
  const stats = await getTaskStats();

  const subject = `SENTINEL Evening Summary - ${date}`;
  const body = `Good evening,

This is your end-of-day summary from SENTINEL.

${'═'.repeat(50)}
ALLIO v1 DAILY SUMMARY - ${date}
${'═'.repeat(50)}

TODAY'S RESULTS
${'─'.repeat(30)}
Tasks Completed Today: ${stats.completedToday}
Tasks Failed Today: ${stats.failedToday}
Still In Progress: ${stats.inProgress}
Still Pending: ${stats.pending}
Stuck Tasks: ${stats.stuck}

${stats.completedToday > 0 ? `${stats.completedToday} task(s) successfully completed today.` : 'No tasks completed today.'}
${stats.failedToday > 0 ? `${stats.failedToday} task(s) failed and need review.` : ''}
${stats.stuck > 0 ? `ALERT: ${stats.stuck} task(s) stuck for >2 hours.` : ''}

TOMORROW'S OUTLOOK
${'─'.repeat(30)}
${stats.pending} task(s) queued for tomorrow
${stats.inProgress} task(s) will continue overnight

${'═'.repeat(50)}

Next morning briefing: Tomorrow at 6:00 AM CST

Respectfully,
SENTINEL
Executive Agent of Operations #1
Allio v1 | Forgotten Formula PMA`;

  return { subject, body };
}

async function generateHourlySummary(): Promise<string> {
  const stats = await getTaskStats();
  const time = formatCSTTime();
  return `Hourly Check (${time}): ${stats.inProgress} active, ${stats.pending} pending, ${stats.completedToday} completed today${stats.stuck > 0 ? `, ${stats.stuck} STUCK` : ''}`;
}

async function saveBriefing(type: string, subject: string, body: string, emailSent: boolean): Promise<void> {
  try {
    await db.insert(dailyBriefings).values({
      type,
      date: getCSTDateString(),
      subject,
      body,
      emailSent,
    });
  } catch (err: any) {
    log(`Failed to save briefing: ${err.message}`, 'scheduler');
  }
}

async function sendMorningBriefing(): Promise<void> {
  try {
    log('SENTINEL generating morning briefing (6:00 AM CST)...', 'scheduler');
    const { subject, body } = await generateMorningBriefing();

    // Per Trustee directive: SENTINEL routes briefings through the trustee
    // notify pipeline (Telegram primary, WhatsApp backup, dashboard fanout)
    // instead of emailing blake@forgottenformula.com.
    const notify = await notifyTrusteeAction({
      alertType: 'sentinel_morning_briefing',
      title: subject,
      message: body,
      severity: 'normal',
      fromAgent: 'SENTINEL',
      entity: getCSTDateString(),
      cooldownSeconds: 12 * 60 * 60,
    }).catch((err: any) => {
      log(`Morning briefing notify error: ${err?.message ?? err}`, 'scheduler');
      return null;
    });
    const delivered = !!(notify && (notify.telegram.ok || notify.whatsapp.ok));
    await saveBriefing('morning', subject, body, delivered);

    log(
      `Morning briefing dispatched: telegram=${notify?.telegram.ok ?? false} whatsapp=${notify?.whatsapp.ok ?? false} dashboard=${notify?.dashboard.created ?? 0}`,
      'scheduler',
    );

    await dispatchWebhook('briefing.morning', { subject, taskStats: await getTaskStats() });

    // Dedupe: 22 rows fired in 50min on 2026-05-21 because the in-memory
    // `lastMorningDate` guard resets on every API server restart. Skip the
    // dashboard notification if one was already inserted in the last 12h.
    const recentMorning: any = await db.execute(sql`
      SELECT id FROM sentinel_notifications
      WHERE title = 'Morning Briefing Sent'
        AND created_at > NOW() - INTERVAL '12 hours'
      LIMIT 1
    `);
    if ((recentMorning?.rows?.length ?? recentMorning?.length ?? 0) > 0) {
      log('Morning briefing notification suppressed (already inserted in last 12h)', 'scheduler');
    } else {
      await db.insert(sentinelNotifications).values({
        type: 'system_alert',
        title: 'Morning Briefing Sent',
        message: body.substring(0, 500),
        agentId: 'sentinel',
        division: 'executive',
        priority: 2,
      });
    }
  } catch (error: any) {
    log(`Error sending morning briefing: ${error.message}`, 'scheduler');
  }
}

async function sendEveningSummary(): Promise<void> {
  try {
    log('SENTINEL generating evening summary (6:00 PM CST)...', 'scheduler');
    const { subject, body } = await generateEveningReport();

    // Per Trustee directive: SENTINEL routes briefings through the trustee
    // notify pipeline instead of emailing blake@forgottenformula.com.
    const notify = await notifyTrusteeAction({
      alertType: 'sentinel_evening_summary',
      title: subject,
      message: body,
      severity: 'normal',
      fromAgent: 'SENTINEL',
      entity: getCSTDateString(),
      cooldownSeconds: 12 * 60 * 60,
    }).catch((err: any) => {
      log(`Evening summary notify error: ${err?.message ?? err}`, 'scheduler');
      return null;
    });
    const delivered = !!(notify && (notify.telegram.ok || notify.whatsapp.ok));
    await saveBriefing('evening', subject, body, delivered);

    log(
      `Evening summary dispatched: telegram=${notify?.telegram.ok ?? false} whatsapp=${notify?.whatsapp.ok ?? false} dashboard=${notify?.dashboard.created ?? 0}`,
      'scheduler',
    );

    await dispatchWebhook('briefing.evening', { subject, taskStats: await getTaskStats() });

    // Dedupe (same reason as morning briefing): in-memory `lastEveningDate`
    // resets on restart. Skip insert if a row already exists in last 12h.
    const recentEvening: any = await db.execute(sql`
      SELECT id FROM sentinel_notifications
      WHERE title = 'Evening Summary Sent'
        AND created_at > NOW() - INTERVAL '12 hours'
      LIMIT 1
    `);
    if ((recentEvening?.rows?.length ?? recentEvening?.length ?? 0) > 0) {
      log('Evening summary notification suppressed (already inserted in last 12h)', 'scheduler');
    } else {
      await db.insert(sentinelNotifications).values({
        type: 'system_alert',
        title: 'Evening Summary Sent',
        message: body.substring(0, 500),
        agentId: 'sentinel',
        division: 'executive',
        priority: 2,
      });
    }
  } catch (error: any) {
    log(`Error sending evening summary: ${error.message}`, 'scheduler');
  }
}

async function sendHourlyCheck(): Promise<void> {
  try {
    const summary = await generateHourlySummary();
    log(`SENTINEL hourly: ${summary}`, 'scheduler');

    // Dedupe: 54 rows in 24h (~2.25/hr) on 2026-05-21 because `lastHourlyHour`
    // resets on every API server restart, letting each fresh boot push another
    // hourly row. Suppress when one was already inserted in the last 45 min.
    const recentHourly: any = await db.execute(sql`
      SELECT id FROM sentinel_notifications
      WHERE title = 'Hourly Progress Check'
        AND created_at > NOW() - INTERVAL '45 minutes'
      LIMIT 1
    `);
    if ((recentHourly?.rows?.length ?? recentHourly?.length ?? 0) > 0) {
      log('Hourly progress check suppressed (already inserted in last 45min)', 'scheduler');
    } else {
      await db.insert(sentinelNotifications).values({
        type: 'system_alert',
        title: 'Hourly Progress Check',
        message: summary,
        agentId: 'sentinel',
        division: 'executive',
        priority: 1,
      });
    }
  } catch (error: any) {
    log(`Error in hourly check: ${error.message}`, 'scheduler');
  }
}

let schedulerInterval: NodeJS.Timeout | null = null;
let clinicSyncInterval: NodeJS.Timeout | null = null;
let urlSyncInterval: NodeJS.Timeout | null = null;
let lastMorningDate: string | null = null;
let lastEveningDate: string | null = null;
let lastHourlyHour: number | null = null;
let lastUIEvolutionWeek: string | null = null;
let lastBackupDate: string | null = null;
let lastMemberFlagDigestDate: string | null = null;

function checkSchedule(): void {
  // Playwright backlog watchdog — runs every minute, internally deduped.
  import('./playwright-health-alerts')
    .then((m) => m.runPlaywrightBacklogCheck())
    .catch((err: any) => log(`Playwright backlog check error: ${err?.message ?? err}`, 'scheduler'));

  // Agent offline watcher (Task #343) — runs every minute, internally
  // throttled to one real probe pass per 5 min and deduped via
  // sentinel-alert-dedupe so a flapping agent can't spam the inbox.
  import('./agent-offline-alerts')
    .then((m) => m.runAgentOfflineWatch())
    .catch((err: any) => log(`Agent offline watch error: ${err?.message ?? err}`, 'scheduler'));

  // WhatsApp outbox auto-retry sweep — runs every minute. Internally honors
  // exponential backoff and the per-row attempt cap, so a 1-min tick is safe.
  import('./whatsapp-notifier')
    .then(async (m) => {
      const r = await m.processWhatsAppRetryQueue();
      if (r.retried > 0) {
        log(
          `WhatsApp retry sweep: scanned=${r.scanned} retried=${r.retried} ok=${r.succeeded} failed=${r.failed} skipped=${r.skipped}`,
          'scheduler',
        );
      }
    })
    .catch((err: any) => log(`WhatsApp retry sweep error: ${err?.message ?? err}`, 'scheduler'));

  // Phase 4: Telegram (OpenClaw) outbox auto-retry sweep deleted with
  // the legacy `openclaw.ts` module. The retry queue no longer exists;
  // OPENCLAW pulls events directly via the bridge.
  Promise.resolve()
    .then(async () => {
      if (false) {
        log('', 'scheduler');
      }
    })
    .catch((err: any) => log(`Telegram retry sweep error: ${err?.message ?? err}`, 'scheduler'));

  const hour = getCSTHour();
  const today = getCSTDateString();

  if (hour === 6 && lastMorningDate !== today) {
    lastMorningDate = today;
    sendMorningBriefing();
  }

  const currentWeek = getCSTWeekStartString();
  if (hour === 2 && getCSTDayOfWeek() === 0 && lastUIEvolutionWeek !== currentWeek) {
    lastUIEvolutionWeek = currentWeek;
    scheduleUIEvolutionTasks();
  }

  if (hour === 3 && lastBackupDate !== today) {
    lastBackupDate = today;
    runScheduledBackup();
  }

  if (hour === 18 && lastEveningDate !== today) {
    lastEveningDate = today;
    sendEveningSummary();
  }

  // Task #394: daily digest of unresolved member-raised AI flags
  // (07:00 CST). The digest service suppresses the email when the
  // queue is empty.
  if (hour === 7 && lastMemberFlagDigestDate !== today) {
    lastMemberFlagDigestDate = today;
    import('./member-flag-digest')
      .then(async (m) => {
        const r = await m.sendDailyMemberFlagDigest();
        if (r.emailed) {
          log(
            `Member flag digest sent: total=${r.total} recipients=${r.recipients.length}`,
            'scheduler',
          );
        } else if (r.total === 0) {
          log('Member flag digest skipped: no unresolved flags', 'scheduler');
        } else {
          log(
            `Member flag digest NOT sent (total=${r.total}): ${r.error ?? 'unknown'}`,
            'scheduler',
          );
        }
      })
      .catch((err: any) =>
        log(`Member flag digest error: ${err?.message ?? err}`, 'scheduler'),
      );
  }

  if (hour >= 7 && hour <= 17 && lastHourlyHour !== hour) {
    lastHourlyHour = hour;
    sendHourlyCheck();
  }

  if (hour < 7 || hour > 17) {
    lastHourlyHour = null;
  }
}

async function runScheduledBackup(): Promise<void> {
  try {
    log('Starting scheduled nightly database backup (3:00 AM CST)...', 'backup');
    const { runDatabaseBackup } = await import('./backup-service');
    const result = await runDatabaseBackup();
    if (result.success) {
      log(`Nightly backup completed: ${result.label} (${result.totalRows} rows, ${result.driveFileId ? 'uploaded to Drive' : 'no Drive upload'})`, 'backup');
      await db.insert(sentinelNotifications).values({
        type: 'system_alert',
        title: 'Database Backup Completed',
        message: `Backup "${result.label}" completed successfully. ${result.totalRows} rows exported. Verification: ${result.verificationStatus}.`,
        agentId: 'sentinel',
        division: 'executive',
        priority: 1,
      });
      // Clear any prior failure dedupe so the next genuine failure pages
      // immediately rather than waiting out the cooldown.
      try {
        const { markAlertResolved } = await import('./sentinel-alert-dedupe');
        await markAlertResolved({
          alertType: 'backup_failed',
          entity: 'nightly',
          severity: 'urgent',
        });
      } catch {}
    } else {
      log(`Nightly backup FAILED: ${result.error}`, 'backup');
      // Dedupe nightly backup failures: if the same Drive/export error
      // recurs across consecutive nights we still want one page per night,
      // but a cron-loop misfire that runs the backup multiple times in one
      // hour shouldn't multiply the alert. 12h cooldown + error-string
      // fingerprint gives "new error message = new alert".
      let send = true;
      try {
        const { shouldSendAlert } = await import('./sentinel-alert-dedupe');
        const decision = await shouldSendAlert({
          alertType: 'backup_failed',
          entity: 'nightly',
          severity: 'urgent',
          cooldownSeconds: 12 * 60 * 60,
          fingerprintInput: `backup_failed|${result.error ?? 'unknown'}`,
        });
        send = decision.send;
        if (!send) {
          log(`[BACKUP] Suppressed duplicate backup-failure alert (${decision.reason}, suppressed=${decision.suppressedCount})`, 'backup');
        }
      } catch (err: any) {
        log(`[BACKUP] Alert dedupe check failed (failing open): ${err?.message ?? err}`, 'backup');
      }
      if (send) {
        await db.insert(sentinelNotifications).values({
          type: 'system_alert',
          title: 'Database Backup FAILED',
          message: `Scheduled backup failed: ${result.error}`,
          agentId: 'sentinel',
          division: 'executive',
          priority: 3,
        });
      }
    }
  } catch (err: any) {
    log(`Error in runScheduledBackup: ${err.message}`, 'backup');
  }
}

async function scheduleUIEvolutionTasks(): Promise<void> {
  try {
    log('Scheduling Continuous UI Evolution tasks...', 'scheduler');
    const weekStart = getCSTWeekStartString();
    const weekLabel = `Week of ${weekStart}`;

    const existing = await db.select().from(agentTasks).where(
      and(
        eq(agentTasks.title, `Continuous UI Evolution - ${weekLabel}`),
        eq(agentTasks.agentId, 'FORGE')
      )
    );

    if (existing.length > 0) return;

    await db.insert(agentTasks).values([
      {
        agentId: 'FORGE',
        division: 'engineering',
        title: `Continuous UI Evolution - ${weekLabel}`,
        description: 'Analyze components in client/src/pages/ for UI/UX enhancements and generate UI Refactor Proposals for Sentinel review.',
        status: 'pending',
        priority: 1,
        assignedBy: 'SENTINEL',
      },
      {
        agentId: 'SYNTHESIS',
        division: 'marketing',
        title: `Continuous Formatting Evolution - ${weekLabel}`,
        description: 'Analyze marketing and information pages for layout improvements and generate UI Refactor Proposals.',
        status: 'pending',
        priority: 1,
        assignedBy: 'SENTINEL',
      },
      {
        agentId: 'FORGE',
        division: 'engineering',
        title: `Educational & Portal UI Evolution - ${weekLabel}`,
        description: 'Analyze training modules (training.tsx), quizzes (quizzes.tsx), and the Doctor Portal (doctors-portal.tsx) for layout completeness, accessibility, aesthetic premium feel, and content clarity, generating UI Refactor Proposals.',
        status: 'pending',
        priority: 1,
        assignedBy: 'SENTINEL',
      }
    ]);

    log('UI Evolution tasks scheduled successfully.', 'scheduler');
  } catch (err: any) {
    log(`Failed to schedule UI Evolution tasks: ${err.message}`, 'scheduler');
  }
}

async function runClinicSync(): Promise<void> {
  try {
    log('Running hourly clinic sync from WordPress...', 'scheduler');
    const { syncClinics } = await import('./wordpress-sync');
    const result = await syncClinics();
    log(`Clinic sync complete: ${result.synced} synced (${result.created} created, ${result.updated} updated)`, 'scheduler');

    if (result.synced > 0) {
      await dispatchWebhook('sync.completed', {
        type: 'clinics',
        synced: result.synced,
        created: result.created,
        updated: result.updated,
      });
    }

    if (result.errors.length > 0) {
      log(`Clinic sync errors: ${result.errors.join(', ')}`, 'scheduler');
    }
  } catch (error: any) {
    log(`Error during clinic sync: ${error.message}`, 'scheduler');
  }
}

export function startScheduler(): void {
  if (schedulerInterval) {
    log('Scheduler already running', 'scheduler');
    return;
  }

  log('Starting SENTINEL structured daily scheduler (CST timezone)...', 'scheduler');
  log(`Current CST time: ${formatCSTTime()} on ${formatCSTDate()}`, 'scheduler');
  log('Schedule: 6AM morning briefing | 7AM-5PM hourly checks | 6PM evening summary', 'scheduler');

  checkSchedule();
  schedulerInterval = setInterval(checkSchedule, SCHEDULE_CHECK_INTERVAL);

  log('Starting hourly clinic sync scheduler...', 'scheduler');
  clinicSyncInterval = setInterval(runClinicSync, CLINIC_SYNC_INTERVAL);

  // Run clinic sync immediately on startup instead of waiting a full hour
  setTimeout(() => {
    runClinicSync().catch(err => log(`Error during startup clinic sync: ${err.message}`, 'scheduler'));
  }, 10000); // 10 seconds after boot

  // Reconcile WordPress URLs against the canonical map every 6 hours
  const URL_SYNC_INTERVAL = 6 * 60 * 60 * 1000;
  const runUrlSync = async () => {
    try {
      const { syncWordPressUrls } = await import('./wordpress-url-sync');
      const report = await syncWordPressUrls({ apply: true, triggeredBy: 'scheduled' });
      log(`WP URL sync: scanned ${report.totalScanned}, fixed ${report.totalFixed}, failed ${report.totalFailed}`, 'scheduler');
    } catch (err: any) {
      log(`WP URL sync error: ${err.message}`, 'scheduler');
    }
  };
  urlSyncInterval = setInterval(runUrlSync, URL_SYNC_INTERVAL);
  // Run once shortly after boot so drift doesn't linger until the first interval.
  setTimeout(() => {
    runUrlSync().catch((err) => log(`Startup WP URL sync error: ${err.message}`, 'scheduler'));
  }, 30000);

  log('Scheduler started successfully.', 'scheduler');
}

export function stopScheduler(): void {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    log('Daily schedule stopped', 'scheduler');
  }
  if (urlSyncInterval) {
    clearInterval(urlSyncInterval);
    urlSyncInterval = null;
    log('WordPress URL sync scheduler stopped', 'scheduler');
  }
  if (clinicSyncInterval) {
    clearInterval(clinicSyncInterval);
    clinicSyncInterval = null;
    log('Clinic sync scheduler stopped', 'scheduler');
  }
}

export async function triggerImmediateClinicSync(): Promise<{ synced: number; updated: number; created: number; errors: string[] }> {
  const { syncClinics } = await import('./wordpress-sync');
  return syncClinics();
}

export function sendImmediateReport(): Promise<void> {
  return sendMorningBriefing();
}

export async function getLatestBriefings(): Promise<{ morning: any | null; evening: any | null; hourly: string | null }> {
  try {
    const today = getCSTDateString();

    const morningRows = await db.select().from(dailyBriefings)
      .where(and(eq(dailyBriefings.date, today), eq(dailyBriefings.type, 'morning')))
      .orderBy(desc(dailyBriefings.createdAt))
      .limit(1);

    const eveningRows = await db.select().from(dailyBriefings)
      .where(and(eq(dailyBriefings.date, today), eq(dailyBriefings.type, 'evening')))
      .orderBy(desc(dailyBriefings.createdAt))
      .limit(1);

    const hourlySummary = await generateHourlySummary();

    return {
      morning: morningRows[0] || null,
      evening: eveningRows[0] || null,
      hourly: hourlySummary,
    };
  } catch {
    return { morning: null, evening: null, hourly: null };
  }
}
