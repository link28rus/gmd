'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  Check,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatDaysMask,
  HARDCODED_ALLOWED_PACKAGES,
  isScheduleActiveAt,
  rewriteIconUrl,
  type AppBlockScheduleDto,
  type AppCategory,
  type AppRuleMode,
  type BlockSessionDto,
  type InstalledAppDto,
  type UsageRangeDto,
} from '@/lib/api/app-control';
import {
  useActiveBlock,
  useAppControlStatus,
  useAppRules,
  useDeleteSchedule,
  useInstalledApps,
  useSchedules,
  useStopBlock,
  useUpdateSchedule,
  useUpsertAppRule,
  useUsage,
} from '@/lib/hooks/use-app-control';
import { ApiError } from '@/lib/api/client';
import { BlockDialog } from '@/components/children/block-dialog';
import { ScheduleDialog } from '@/components/children/schedule-dialog';
import { ChildAvatar } from '@/components/avatar/child-avatar';
import { useChildren } from '@/lib/hooks/use-children';

type RangeTab = 'today' | 'yesterday' | 'week';

const RANGE_LABELS: Record<RangeTab, string> = {
  yesterday: 'Вчера',
  today: 'Сегодня',
  week: '7 дней',
};

const CATEGORY_LABELS: Record<AppCategory, string> = {
  social: 'Соцсети',
  messengers: 'Мессенджеры',
  video: 'Видео',
  games: 'Игры',
  browsers: 'Браузеры',
  education: 'Образование',
  music: 'Музыка',
  navigation: 'Навигация',
  shopping: 'Покупки',
  system: 'Системные',
  other: 'Другое',
};

function fmtMinutes(seconds: number): string {
  if (seconds < 60) return `${seconds} сек`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} мин`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
}

function supportedTimeZone(timeZone: string): string | null {
  try {
    new Intl.DateTimeFormat('ru-RU', { timeZone });
    return timeZone;
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export default function ParentalControlClient({
  childId,
  onBack,
}: {
  childId: string;
  /**
   * Если задан — кнопка «Назад» становится `<button>` и вызывает onBack()
   * вместо ссылки на /cabinet. Используется в embed-режиме (WebView mobile-
   * parent) — там Link на /cabinet нежелателен (история back уезжает на
   * страницу авторизации, а нам нужно закрыть всю WebView).
   */
  onBack?: () => void;
}): ReactElement {
  const [tab, setTab] = useState<RangeTab>('today');
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);

  const statusQ = useAppControlStatus(childId);
  // Даты определяет сервер по часовому поясу ребёнка.
  const queryParams = {
    range: tab === 'week' ? ('week' as const) : ('day' as const),
    date: tab === 'yesterday' ? 'yesterday' : undefined,
  };
  const usageQ = useUsage(childId, queryParams.range, queryParams.date);
  const appsQ = useInstalledApps(childId);
  const activeBlockQ = useActiveBlock(childId);
  const rulesQ = useAppRules(childId);

  const range = usageQ.data?.result;
  const apps = appsQ.data?.apps ?? [];
  const activeBlock = activeBlockQ.data ?? null;
  const rules = rulesQ.data?.rules ?? [];
  const lastReport = statusQ.data?.usageReportedAt;
  const deviceTimeZone = statusQ.data?.timezone;
  const timeZone = useMemo(() => supportedTimeZone(deviceTimeZone ?? 'UTC'), [deviceTimeZone]);

  const childrenQ = useChildren();
  const child = childrenQ.data?.children.find((item) => item.id === childId);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-6 pt-2 sm:px-6">
      <header
        className={
          onBack
            ? 'mb-3 flex items-center gap-3 py-3'
            : 'sticky top-0 z-10 -mx-4 mb-3 flex items-center gap-3 border-b border-border bg-background px-4 py-3 sm:-mx-6 sm:px-6'
        }
      >
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted"
            title="Закрыть"
            aria-label="Закрыть"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        ) : (
          <Link
            href="/cabinet"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted"
            title="Назад"
            aria-label="Назад"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
        )}
        {!onBack && child && (
          <div aria-hidden>
            <ChildAvatar
              name={child.name}
              avatarKey={child.avatarKey}
              childId={child.id}
              size={40}
            />
          </div>
        )}
        <h1 className="min-w-0 font-semibold text-foreground">
          <span className={onBack ? 'text-xl' : 'block text-sm font-medium text-muted-foreground'}>
            Родительский контроль
          </span>
          {/* В WebView имя закреплено в нативной шапке приложения. */}
          {!onBack && child && <span className="block break-words text-xl">{child.name}</span>}
        </h1>
      </header>

      {/* v0.39: активная блокировка показывается всегда (не зависит от таб'а) */}
      {statusQ.isPending && (
        <p className="mb-4 text-sm text-muted-foreground">Проверяем состояние защиты…</p>
      )}
      {statusQ.isError && (
        <p role="alert" className="mb-4 text-sm text-amber-700">
          Не удалось проверить защиту. Состояние блокировки неизвестно.
        </p>
      )}
      {statusQ.data && (
        <div className="mb-4 rounded-xl border border-border p-4 text-sm" role="status">
          <p>
            {statusQ.data.reportedAt === null
              ? 'Откройте обновлённый Перископ на телефоне ребёнка и включите блокировку и статистику в настройках.'
              : statusQ.data.accessibility === false
                ? 'Блокировка на телефоне выключена. Включите «Блокировка приложений» в настройках Перископа ребёнка.'
                : statusQ.data.applied
                  ? 'Правила применены на телефоне ребёнка'
                  : 'Ожидаем подтверждение правил с телефона ребёнка'}
          </p>
        </div>
      )}
      {activeBlock && (
        <ActiveBlockCard
          childId={childId}
          session={activeBlock}
          applied={statusQ.data?.applied === true}
        />
      )}

      {!activeBlock && (
        <BlockButton
          disabled={
            appsQ.isPending || !statusQ.data?.reportedAt || statusQ.data.accessibility !== true
          }
          onClick={() => setBlockDialogOpen(true)}
        />
      )}

      <section
        aria-labelledby="screen-time-title"
        className="mt-5 rounded-2xl border border-border bg-card p-4 sm:p-5"
      >
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="screen-time-title" className="text-lg font-semibold text-foreground">
            Экранное время
          </h2>
          {lastReport && (
            <p className="text-xs text-muted-foreground">
              Последний отчёт ·{' '}
              <time dateTime={lastReport}>
                {new Date(lastReport).toLocaleString('ru-RU', {
                  timeZone: timeZone ?? 'UTC',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZoneName: 'short',
                })}
              </time>
            </p>
          )}
        </div>
        <Tabs tab={tab} onChange={setTab} />
        {statusQ.data?.usageStats === false && (
          <p className="mt-4 text-sm text-muted-foreground">
            Доступ к статистике выключен. Новые данные не собираются.
          </p>
        )}
        {(usageQ.isPending || (statusQ.isPending && range?.totalSeconds === 0)) && (
          <p className="mt-4 text-sm text-muted-foreground">Загрузка статистики…</p>
        )}
        {usageQ.isError && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            Не удалось загрузить статистику
          </p>
        )}
        {range && range.totalSeconds > 0 && (
          <>
            <p className="mt-4 text-sm text-muted-foreground">Время в приложениях</p>
            <p className="text-3xl font-semibold tabular-nums text-foreground">
              {fmtMinutes(range.totalSeconds)}
            </p>
            <Chart
              key={`${childId}-${tab}`}
              seconds={range.byHour}
              isWeek={tab === 'week'}
              timeZone={timeZone}
              fetchedAt={usageQ.dataUpdatedAt}
            />
            <CategoryChips byCategory={range.byCategory} />
          </>
        )}
        {range?.totalSeconds === 0 && !statusQ.isPending && statusQ.data?.usageStats !== false && (
          <p className="mt-4 text-sm text-muted-foreground">
            {lastReport === null
              ? 'Статистика с телефона ещё не получена'
              : 'За этот период нет записей'}
          </p>
        )}
      </section>

      {/* v0.48: расписания автоблокировки (по дням и времени). */}
      <SchedulesSection childId={childId} timezone={deviceTimeZone == null ? null : timeZone} />

      {/* v0.39.2: убрали отдельный AppsList — статистика и список приложений
          теперь в AppRulesSection (одна секция). */}
      <AppRulesSection
        childId={childId}
        apps={apps}
        rules={rules}
        usage={range?.byPackage}
        tab={tab}
        loading={appsQ.isPending || rulesQ.isPending}
      />

      <BlockDialog
        childId={childId}
        childName={child?.name ?? 'ребёнка'}
        open={blockDialogOpen}
        onOpenChange={setBlockDialogOpen}
      />
    </div>
  );
}

// ─── Tabs ───────────────────────────────────────────────────────────────

function Tabs({ tab, onChange }: { tab: RangeTab; onChange: (t: RangeTab) => void }): ReactElement {
  const items: RangeTab[] = ['today', 'yesterday', 'week'];
  return (
    <div className="inline-flex rounded-lg border border-border bg-card p-1">
      {items.map((it) => (
        <button
          key={it}
          type="button"
          aria-pressed={tab === it}
          onClick={() => onChange(it)}
          className={
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors sm:px-4 ' +
            (tab === it
              ? 'bg-foreground text-background'
              : 'text-muted-foreground hover:text-foreground')
          }
        >
          {RANGE_LABELS[it]}
        </button>
      ))}
    </div>
  );
}

// ─── Chart ──────────────────────────────────────────────────────────────

function weekDateLabels(fetchedAt: number, timeZone: string): string[] {
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(fetchedAt);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  const formatter = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
  });
  // Недельный ответ заканчивается днём запроса в часовом поясе ребёнка.
  return Array.from({ length: 7 }, (_, index) =>
    formatter.format(Date.UTC(part('year'), part('month') - 1, part('day') - 6 + index)),
  );
}

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function Chart({
  seconds,
  isWeek,
  timeZone,
  fetchedAt,
}: {
  seconds: number[];
  isWeek: boolean;
  timeZone: string | null;
  fetchedAt: number;
}): ReactElement {
  const [selected, setSelected] = useState<number | null>(null);
  const max = Math.max(...seconds);
  const active = selected !== null && seconds[selected] > 0 ? selected : seconds.indexOf(max);
  const weekLabels = isWeek && timeZone ? weekDateLabels(fetchedAt, timeZone) : null;
  const labelFor = (index: number) =>
    isWeek
      ? (weekLabels?.[index] ?? `День ${index + 1}`)
      : `${hourLabel(index)}–${hourLabel(index + 1)}`;
  const valueFor = (index: number) => {
    const value = seconds[index];
    const remainder = value % 60;
    const duration =
      value >= 60 && remainder > 0
        ? `${fmtMinutes(value - remainder)} ${remainder} сек`
        : fmtMinutes(value);
    return `${labelFor(index)} · ${duration}`;
  };

  return (
    <figure className="mt-4 border-t border-border pt-3">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <span className="text-muted-foreground">
          {isWeek ? 'Использование по дням' : 'Использование по часам'}
        </span>
        <span className="font-medium tabular-nums text-foreground">{valueFor(active)}</span>
      </figcaption>
      <div
        className={`flex h-28 items-end border-b border-border ${isWeek ? 'gap-2' : 'gap-0.5 sm:gap-1'}`}
      >
        {seconds.map((sec, idx) => (
          <div key={idx} className="flex h-full min-w-0 flex-1 items-end">
            {sec === 0 ? (
              <span className="h-px w-full bg-muted-foreground/30" aria-hidden />
            ) : (
              <button
                type="button"
                aria-label={valueFor(idx)}
                aria-pressed={idx === active}
                onClick={() => setSelected(idx)}
                onFocus={() => setSelected(idx)}
                className="group flex h-full w-full items-end rounded-t focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span
                  aria-hidden
                  className={`w-full rounded-t ${idx === active ? 'bg-blue-500' : 'bg-blue-500/60 group-hover:bg-blue-500'}`}
                  style={{ height: `${Math.max(6, (sec / max) * 100)}%` }}
                />
              </button>
            )}
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className={`mt-1 flex text-[10px] tabular-nums text-muted-foreground ${isWeek ? 'gap-2' : 'justify-between'}`}
      >
        {isWeek
          ? (weekLabels ?? seconds.map((_, index) => String(index + 1))).map((label) => (
              <span key={label} className="min-w-0 flex-1 text-center">
                {label}
              </span>
            ))
          : [0, 6, 12, 18, 24].map((hour) => <span key={hour}>{hourLabel(hour)}</span>)}
      </div>
    </figure>
  );
}

// ─── Category chips ─────────────────────────────────────────────────────

function CategoryChips({ byCategory }: { byCategory: Record<AppCategory, number> }): ReactElement {
  const items = (Object.keys(CATEGORY_LABELS) as AppCategory[])
    .filter((category) => byCategory[category] > 0)
    .sort((a, b) => byCategory[b] - byCategory[a]);
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {items.map((category) => (
        <span
          key={category}
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm"
        >
          <span className="font-medium text-foreground">{CATEGORY_LABELS[category]}</span>
          <span className="text-xs text-muted-foreground">{fmtMinutes(byCategory[category])}</span>
        </span>
      ))}
    </div>
  );
}

// ─── Block button (v0.39) ───────────────────────────────────────────────

function BlockButton({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"
    >
      <Lock className="h-4 w-4" />
      Заблокировать приложения
    </button>
  );
}

// ─── ActiveBlockCard (v0.39) ────────────────────────────────────────────

/**
 * Показывается сверху страницы, если есть ACTIVE сессия. Содержит:
 *   - countdown «осталось X ч Y мин» (обновляется каждую секунду на клиенте)
 *   - кнопку «Снять блок» (DELETE block-sessions)
 *   - локальное время окончания (для прозрачности)
 *
 * Когда счётчик доходит до 00:00 — показываем «Истекает…» 1-2 секунды,
 * затем useActiveBlock через poll/onSuccess получит null и компонент
 * исчезнет.
 */
function ActiveBlockCard({
  childId,
  session,
  applied,
}: {
  childId: string;
  session: BlockSessionDto;
  applied: boolean;
}): ReactElement {
  const [remainingMs, setRemainingMs] = useState<number>(
    Math.max(0, new Date(session.endsAt).getTime() - Date.now()),
  );
  const stopBlock = useStopBlock(childId);

  useEffect(() => {
    const endsAtMs = new Date(session.endsAt).getTime();
    const tick = (): void => {
      setRemainingMs(Math.max(0, endsAtMs - Date.now()));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [session.endsAt]);

  const remainingMin = Math.floor(remainingMs / 60_000);
  const remainingSec = Math.floor((remainingMs % 60_000) / 1000);
  const countdown =
    remainingMin >= 60
      ? `${Math.floor(remainingMin / 60)} ч ${remainingMin % 60} мин`
      : remainingMin > 0
        ? `${remainingMin} мин ${remainingSec.toString().padStart(2, '0')} сек`
        : `${remainingSec} сек`;

  const endsAtLocal = new Date(session.endsAt).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const status = applied ? 'Приложения заблокированы' : 'Блокировка ожидает подтверждения';

  function onStop(): void {
    if (stopBlock.isPending) return;
    stopBlock.mutate(session.sessionId, {
      onSuccess: () => {
        toast.success('Команда снять блокировку отправлена на телефон');
      },
      onError: (err: unknown) => {
        if (err instanceof ApiError && err.code === 'session_not_found') {
          // Уже истекла или была снята с другого устройства — UI обновится
          // через 30-сек poll, ничего не делаем.
          toast.info('Блокировка уже неактивна');
        } else {
          toast.error(err instanceof Error ? err.message : 'Не удалось снять блокировку');
        }
      },
    });
  }

  return (
    <div className="mb-6 overflow-hidden rounded-2xl border border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30">
      <div className="flex flex-wrap items-start gap-3 p-4">
        <div className="flex min-w-0 flex-1 basis-52 items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
            <Lock className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="break-words font-semibold text-amber-900 dark:text-amber-200">
              {session.reason || status}
            </p>
            {session.reason && (
              <p className="text-sm text-amber-800 dark:text-amber-300">{status}</p>
            )}
            <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-300">
              Осталось {remainingMs > 0 ? countdown : 'почти 0'} · до {endsAtLocal}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onStop}
          disabled={stopBlock.isPending}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-amber-500 bg-amber-100 px-3 py-1.5 text-sm font-medium text-amber-950 transition-colors hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 disabled:cursor-wait disabled:opacity-60 dark:bg-amber-900 dark:text-amber-50 dark:hover:bg-amber-800 dark:focus-visible:outline-amber-300"
        >
          <Unlock className="h-3.5 w-3.5" aria-hidden />
          {stopBlock.isPending ? 'Снимаем…' : 'Снять блок'}
        </button>
      </div>
    </div>
  );
}

// ─── Apps list ──────────────────────────────────────────────────────────

function EmptyAppsHint(): ReactElement {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/50 p-5 text-sm text-muted-foreground">
      <p>Список установленных приложений ещё не получен с устройства ребёнка.</p>
      <p className="mt-2">Возможные причины:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        <li>
          На устройстве не предоставлен доступ к статистике использования (Настройки → Особые
          разрешения → «Доступ к данным об использовании»).
        </li>
        <li>Прошло меньше 15 минут с момента включения — фоновая отправка ещё не сработала.</li>
        <li>У устройства нет интернет-соединения.</li>
      </ul>
    </div>
  );
}

// ─── App rules section (v0.39.1: search + 3-state allow/default/block) ──

type RuleFilter = 'all' | 'allowed' | 'default' | 'blocked';

interface RuleViewModel {
  packageName: string;
  appLabel: string;
  category: AppCategory | null;
  iconUrl: string | null;
  isSystem: boolean;
  /** Эффективный mode для UI: учитывает HARDCODED-приоритет. */
  mode: AppRuleMode;
  /** HARDCODED — нельзя менять (radio disabled, всегда ALWAYS_ALLOWED). */
  hardcoded: boolean;
  /** SYSTEM_DEFAULT — auto-разрешено системой, родитель может переопределить. */
  systemDefault: boolean;
  /** Активность за выбранный диапазон (today/yesterday/week). Используется
   *  как для сортировки, так и для отображения времени в карточке app. */
  seconds: number;
}

/**
 * Раздел «Правила приложений» (v0.39.1).
 *
 * Заменил старый бинарный whitelist (v0.39.0). Теперь для каждого приложения
 * родитель выбирает один из трёх режимов:
 *   - **Разрешено всегда** (ALWAYS_ALLOWED): не блокируется даже при активной
 *     BlockSession (whitelist — например, школьный мессенджер).
 *   - **По умолчанию** (DEFAULT): блокируется, только когда родитель явно
 *     запустил блок-сессию (Калькулятор, обычные приложения).
 *   - **Заблокировано всегда** (ALWAYS_BLOCKED): всегда заблокировано даже
 *     без активной сессии (например, TikTok, не для ребёнка). Эту опцию
 *     поддерживают backend и mobile-child с v0.39.0, но в UI родителя она
 *     появилась только сейчас.
 *
 * UX:
 *   - Поиск по названию app или package name (case-insensitive).
 *   - Фильтр-табы: Все / Разрешённые / По умолчанию / Заблокированные.
 *   - 3-state segmented control справа от каждого app: ✓ — ⛔
 *   - HARDCODED — segmented disabled (только ✓), pill «системное».
 */
function AppRulesSection({
  childId,
  apps,
  rules,
  usage,
  tab,
  loading,
}: {
  childId: string;
  apps: InstalledAppDto[];
  rules: { packageName: string; mode: string; source: string }[];
  usage: UsageRangeDto['byPackage'] | undefined;
  tab: RangeTab;
  loading: boolean;
}): ReactElement {
  const upsert = useUpsertAppRule(childId);
  const [search, setSearch] = useState<string>('');
  const [filter, setFilter] = useState<RuleFilter>('all');

  const appByPkg = useMemo(() => {
    const map = new Map<string, InstalledAppDto>();
    for (const a of apps) map.set(a.packageName, a);
    return map;
  }, [apps]);

  const ruleByPkg = useMemo(() => {
    const map = new Map<string, { mode: string; source: string }>();
    for (const r of rules) map.set(r.packageName, { mode: r.mode, source: r.source });
    return map;
  }, [rules]);

  const secondsByPkg = useMemo(
    () => new Map(usage?.map(({ packageName, seconds }) => [packageName, seconds])),
    [usage],
  );
  const useTodayFallback = tab === 'today' && !usage;

  // Собираем единый список: HARDCODED + все apps + любые rules без installed-app
  // (на случай если правило сохранено для удалённого app — пусть родитель
  // увидит и сможет почистить).
  const items = useMemo<RuleViewModel[]>(() => {
    const seen = new Set<string>();
    const out: RuleViewModel[] = [];

    const hardcodedSet = new Set<string>(HARDCODED_ALLOWED_PACKAGES);

    const push = (pkg: string): void => {
      if (seen.has(pkg)) return;
      seen.add(pkg);
      const a = appByPkg.get(pkg);
      const r = ruleByPkg.get(pkg);
      const isHardcoded = hardcodedSet.has(pkg);
      const isSystemDefault = r?.source === 'SYSTEM_DEFAULT';

      let mode: AppRuleMode;
      if (isHardcoded) {
        mode = 'ALWAYS_ALLOWED';
      } else if (r) {
        const m = r.mode;
        mode = m === 'ALWAYS_ALLOWED' || m === 'ALWAYS_BLOCKED' || m === 'DEFAULT' ? m : 'DEFAULT';
      } else {
        mode = 'DEFAULT';
      }

      const seconds = secondsByPkg.get(pkg) ?? (useTodayFallback ? (a?.todaySeconds ?? 0) : 0);

      out.push({
        packageName: pkg,
        appLabel: a?.appLabel ?? pkg,
        category: a?.category ?? null,
        iconUrl: a?.iconUrl ?? null,
        isSystem: a?.isSystem ?? false,
        seconds,
        mode,
        hardcoded: isHardcoded,
        systemDefault: isSystemDefault,
      });
    };

    // Порядок добавления — fallback при равенстве сортировки:
    // hardcoded сверху, затем installed apps, затем «orphan» rules.
    for (const pkg of HARDCODED_ALLOWED_PACKAGES) push(pkg);
    for (const a of apps) push(a.packageName);
    for (const r of rules) push(r.packageName);

    return out;
  }, [apps, appByPkg, rules, ruleByPkg, secondsByPkg, useTodayFallback]);

  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      if (b.seconds !== a.seconds) return b.seconds - a.seconds;
      if (a.hardcoded !== b.hardcoded) return a.hardcoded ? -1 : 1;
      return a.appLabel.localeCompare(b.appLabel, 'ru');
    });
  }, [items]);
  const maxSeconds = sortedItems[0]?.seconds ?? 0;

  // Применяем фильтры (search + tab)
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedItems.filter((it) => {
      if (q) {
        const hay = `${it.appLabel} ${it.packageName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filter === 'allowed') return it.mode === 'ALWAYS_ALLOWED';
      if (filter === 'blocked') return it.mode === 'ALWAYS_BLOCKED';
      if (filter === 'default') return it.mode === 'DEFAULT';
      return true;
    });
  }, [sortedItems, search, filter]);

  const counts = useMemo(() => {
    let allowed = 0,
      blocked = 0,
      def = 0;
    for (const it of items) {
      if (it.mode === 'ALWAYS_ALLOWED') allowed++;
      else if (it.mode === 'ALWAYS_BLOCKED') blocked++;
      else def++;
    }
    return { all: items.length, allowed, blocked, default: def };
  }, [items]);

  function onChangeMode(item: RuleViewModel, nextMode: AppRuleMode): void {
    if (item.hardcoded || upsert.isPending) return;
    if (item.mode === nextMode) return;
    upsert.mutate(
      { packageName: item.packageName, mode: nextMode },
      {
        onError: (err: unknown) => {
          toast.error(err instanceof Error ? err.message : 'Не удалось сохранить правило');
        },
      },
    );
  }

  // v0.39.2: один объединённый раздел вместо двух (раньше «Все приложения»
  // + «Не блокируется»). Если устройство ещё не прислало installed-apps —
  // показываем EmptyAppsHint баннер сверху, но сам список (хотя бы HARDCODED)
  // продолжаем рендерить, чтобы родитель видел уже доступные правила.
  const noAppsFromDevice = !loading && apps.length === 0;

  return (
    <div className="mt-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Приложения <span className="text-muted-foreground">({counts.all})</span>
        </h2>
        <span
          className="inline-flex items-center gap-1 text-xs text-muted-foreground"
          title="Применяется через FCM high-priority push (≈5 сек). Если устройство офлайн — догонит через ≤15 мин при следующем поллинге."
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Применяется на устройстве за несколько секунд
        </span>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Для каждого приложения выбери: <b>Разрешено всегда</b> — работает даже при активной
        блокировке (whitelist), <b>По умолчанию</b> — блокируется только во время блок-сессии,{' '}
        <b>Заблокировано всегда</b> — заблокировано постоянно (даже без сессии). Звонки, SMS и
        камера всегда разрешены.
      </p>

      {/* Если apps пустой — показываем подсказку «почему» сверху, но не скрываем
          список (HARDCODED уже доступен). */}
      {noAppsFromDevice && (
        <div className="mb-3">
          <EmptyAppsHint />
        </div>
      )}

      {/* Search */}
      <div className="relative mb-3">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск приложений…"
          className="w-full rounded-md border border-border bg-card py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none"
          aria-label="Поиск приложений"
        />
      </div>

      {/* Filter tabs */}
      <RulesFilterTabs current={filter} onChange={setFilter} counts={counts} />

      {loading ? (
        <p className="mt-4 text-sm text-muted-foreground">Загрузка списка…</p>
      ) : filteredItems.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {search ? 'Нет приложений по запросу.' : 'Список приложений пуст.'}
        </p>
      ) : (
        <div className="mt-3">
          {maxSeconds > 0 && (
            <p className="mb-2 text-xs text-muted-foreground">
              Время использования · {RANGE_LABELS[tab]}
            </p>
          )}
          <ul className="space-y-2">
            {filteredItems.map((it) => (
              <AppRuleRow
                key={it.packageName}
                item={it}
                maxSeconds={maxSeconds}
                onChangeMode={(m) => onChangeMode(it, m)}
                busy={upsert.isPending}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RulesFilterTabs({
  current,
  onChange,
  counts,
}: {
  current: RuleFilter;
  onChange: (f: RuleFilter) => void;
  counts: { all: number; allowed: number; blocked: number; default: number };
}): ReactElement {
  const items: Array<{ key: RuleFilter; label: string; count: number }> = [
    { key: 'all', label: 'Все', count: counts.all },
    { key: 'allowed', label: 'Разрешённые', count: counts.allowed },
    { key: 'default', label: 'По умолчанию', count: counts.default },
    { key: 'blocked', label: 'Заблокированные', count: counts.blocked },
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          onClick={() => onChange(it.key)}
          className={
            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ' +
            (current === it.key
              ? 'border-foreground bg-foreground text-background'
              : 'border-border bg-card text-foreground hover:bg-muted')
          }
        >
          {it.label}
          <span
            className={
              'rounded-full px-1.5 text-[10px] ' +
              (current === it.key
                ? 'bg-background/20 text-background'
                : 'bg-muted text-muted-foreground')
            }
          >
            {it.count}
          </span>
        </button>
      ))}
    </div>
  );
}

function AppRuleRow({
  item,
  maxSeconds,
  onChangeMode,
  busy,
}: {
  item: RuleViewModel;
  maxSeconds: number;
  onChangeMode: (mode: AppRuleMode) => void;
  busy: boolean;
}): ReactElement {
  const proxiedIcon = rewriteIconUrl(item.iconUrl);
  const duration = item.seconds > 0 ? fmtMinutes(item.seconds) : null;
  const subtitle = item.hardcoded
    ? 'Системное · нельзя заблокировать'
    : item.systemDefault
      ? 'По умолчанию разрешено системой'
      : item.category !== null
        ? CATEGORY_LABELS[item.category] + (item.isSystem ? ' · системное' : '')
        : item.packageName;

  return (
    <li className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
        {proxiedIcon ? (
          <Image
            src={proxiedIcon}
            alt=""
            width={40}
            height={40}
            className="h-10 w-10"
            unoptimized
          />
        ) : item.hardcoded ? (
          <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden />
        ) : (
          <Smartphone className="h-5 w-5 text-muted-foreground" aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.appLabel}</p>
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          {duration && (
            <span aria-hidden className="shrink-0 text-xs tabular-nums text-foreground">
              {duration}
            </span>
          )}
        </div>
        {duration && (
          <div
            role="meter"
            aria-label={`Время использования — ${item.appLabel}`}
            aria-valuemin={0}
            aria-valuemax={maxSeconds}
            aria-valuenow={item.seconds}
            aria-valuetext={duration}
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-blue-500"
              style={{ width: `${(item.seconds / maxSeconds) * 100}%` }}
            />
          </div>
        )}
      </div>
      <ModeSegmented
        value={item.mode}
        disabled={item.hardcoded}
        busy={busy}
        onChange={onChangeMode}
        appLabel={item.appLabel}
      />
    </li>
  );
}

/**
 * 3-state segmented control: ✓ (allow) | — (default) | ⛔ (block).
 *
 * Disabled (для HARDCODED) — кнопки серые, ✓ visually-active.
 *
 * Размер: компактный, 3×28px = ~84px ширины. Не помещаемся на ультрамалых
 * экранах (<360px), но эта страница в первую очередь для desktop.
 */
function ModeSegmented({
  value,
  disabled,
  busy,
  onChange,
  appLabel,
}: {
  value: AppRuleMode;
  disabled: boolean;
  busy: boolean;
  onChange: (mode: AppRuleMode) => void;
  appLabel: string;
}): ReactElement {
  const options: Array<{
    mode: AppRuleMode;
    icon: ReactElement;
    label: string;
    activeBg: string;
    activeText: string;
  }> = [
    {
      mode: 'ALWAYS_ALLOWED',
      icon: <Check className="h-3.5 w-3.5" aria-hidden />,
      label: 'Разрешено всегда',
      activeBg: 'bg-emerald-600',
      activeText: 'text-white',
    },
    {
      mode: 'DEFAULT',
      icon: (
        <span aria-hidden className="text-base leading-none">
          —
        </span>
      ),
      label: 'По умолчанию',
      activeBg: 'bg-muted-foreground/30',
      activeText: 'text-foreground',
    },
    {
      mode: 'ALWAYS_BLOCKED',
      icon: <Ban className="h-3.5 w-3.5" aria-hidden />,
      label: 'Заблокировано всегда',
      activeBg: 'bg-red-600',
      activeText: 'text-white',
    },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={`Режим блокировки для ${appLabel}`}
      className={
        'inline-flex shrink-0 overflow-hidden rounded-md border border-border ' +
        (disabled ? 'opacity-60' : '')
      }
    >
      {options.map((opt) => {
        const active = value === opt.mode;
        return (
          <button
            key={opt.mode}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${opt.label} — ${appLabel}`}
            title={opt.label}
            onClick={() => onChange(opt.mode)}
            disabled={disabled || busy}
            className={
              'flex h-7 w-7 items-center justify-center text-xs transition-colors ' +
              'border-r border-border last:border-r-0 ' +
              (active
                ? `${opt.activeBg} ${opt.activeText}`
                : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground') +
              (disabled
                ? ' cursor-not-allowed'
                : busy
                  ? ' disabled:cursor-wait'
                  : ' cursor-pointer')
            }
          >
            {opt.icon}
          </button>
        );
      })}
    </div>
  );
}

// ─── Schedules section (v0.48) ─────────────────────────────────────────

/**
 * Секция «Расписание блокировки» — список карточек расписаний + кнопка добавить.
 *
 * TZ ребёнка пока не пробрасывается на web (хранится в ChildDevice.timezone, не
 * в ChildDto). Для бейджа «Сейчас активно» используем TZ браузера родителя как
 * приближение — в типичном случае РФ-семьи родитель и ребёнок в одной TZ.
 * Реальное определение «попало ли в окно» делает устройство ребёнка локально
 * со своей TZ. Если родитель в другом TZ, бейдж может «опаздывать», но фактическая
 * блокировка корректна.
 */
function SchedulesSection({
  childId,
  timezone,
}: {
  childId: string;
  timezone: string | null;
}): ReactElement {
  const q = useSchedules(childId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AppBlockScheduleDto | undefined>(undefined);

  const schedules = q.data?.schedules ?? [];

  function openCreate(): void {
    setEditing(undefined);
    setDialogOpen(true);
  }
  function openEdit(s: AppBlockScheduleDto): void {
    setEditing(s);
    setDialogOpen(true);
  }

  return (
    <div className="mt-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <CalendarClock className="h-4 w-4" />
            Расписание блокировки
            {schedules.length > 0 && (
              <span className="text-muted-foreground">({schedules.length})</span>
            )}
          </span>
        </h2>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Plus className="h-3.5 w-3.5" /> Добавить
        </button>
      </div>

      <p className="mb-3 text-xs text-muted-foreground">
        Автоматическая блокировка приложений в указанные дни и часы. Whitelist (всегда разрешённые)
        и системные приложения работают; звонки и SMS — тоже.
      </p>

      {q.isPending && <p className="text-sm text-muted-foreground">Загрузка…</p>}
      {q.isError && (
        <p className="text-sm text-red-600">
          Не удалось загрузить расписания: {q.error instanceof Error ? q.error.message : 'ошибка'}
        </p>
      )}
      {!q.isPending && schedules.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-5 text-sm text-muted-foreground">
          Расписаний ещё нет. Например, можно добавить «Сон — каждый день с 22:00 до 08:00».
        </div>
      )}

      {schedules.length > 0 && (
        <ul className="space-y-2">
          {schedules.map((s) => (
            <ScheduleRow
              key={s.id}
              childId={childId}
              timezone={timezone}
              schedule={s}
              onEdit={() => openEdit(s)}
            />
          ))}
        </ul>
      )}

      <ScheduleDialog
        childId={childId}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        schedule={editing}
      />
    </div>
  );
}

function ScheduleRow({
  childId,
  schedule,
  onEdit,
  timezone,
}: {
  timezone: string | null;
  childId: string;
  schedule: AppBlockScheduleDto;
  onEdit: () => void;
}): ReactElement {
  const update = useUpdateSchedule(childId);
  const del = useDeleteSchedule(childId);

  // Локальное «сейчас активно» — пересчитываем каждые 30 сек, плюс при mount.
  // Часовой пояс получен от телефона ребёнка; при неизвестном TZ активность не угадываем.
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const activeNow = timezone !== null && isScheduleActiveAt(schedule, now, timezone);

  function toggle(): void {
    if (update.isPending) return;
    update.mutate(
      { scheduleId: schedule.id, body: { enabled: !schedule.enabled } },
      {
        onError: (err: unknown) =>
          toast.error(err instanceof Error ? err.message : 'Не удалось изменить'),
      },
    );
  }

  function onDelete(): void {
    if (del.isPending) return;
    if (!window.confirm(`Удалить расписание «${schedule.name}»?`)) return;
    del.mutate(schedule.id, {
      onSuccess: () => toast.success('Расписание удалено'),
      onError: (err: unknown) =>
        toast.error(err instanceof Error ? err.message : 'Не удалось удалить'),
    });
  }

  return (
    <li
      className={
        'flex items-start gap-3 rounded-xl border bg-card p-3 ' +
        (schedule.enabled ? 'border-border' : 'border-dashed border-border/60 opacity-60')
      }
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-medium text-foreground">{schedule.name}</p>
          {activeNow && schedule.enabled && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
              <Lock className="h-2.5 w-2.5" /> Сейчас активно
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatDaysMask(schedule.daysMask)} · {schedule.startTime}—{schedule.endTime}
          {schedule.crossesMidnight && ' (через полночь)'}
        </p>
      </div>
      <label
        className={
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ' +
          (schedule.enabled ? 'bg-blue-600' : 'bg-muted-foreground/30') +
          (update.isPending ? ' cursor-wait opacity-60' : '')
        }
        title={schedule.enabled ? 'Выключить расписание' : 'Включить расписание'}
      >
        <input
          type="checkbox"
          checked={schedule.enabled}
          onChange={toggle}
          disabled={update.isPending}
          className="peer sr-only"
          aria-label={schedule.enabled ? 'Выключить расписание' : 'Включить расписание'}
        />
        <span
          className={
            'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ' +
            (schedule.enabled ? 'translate-x-[18px]' : 'translate-x-0.5')
          }
          aria-hidden
        />
      </label>
      <button
        type="button"
        onClick={onEdit}
        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        title="Изменить"
        aria-label="Изменить расписание"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={del.isPending}
        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-wait dark:hover:bg-red-950/40"
        title="Удалить"
        aria-label="Удалить расписание"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}
