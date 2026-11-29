import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { firstValueFrom, forkJoin, interval, map } from 'rxjs';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCalendarOff, lucideChevronLeft, lucideChevronRight, lucideDownload, lucidePlus, lucideRefreshCw } from '@ng-icons/lucide';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmComboboxImports } from '@spartan-ng/helm/combobox';
import { HlmDatePickerImports } from '@spartan-ng/helm/date-picker';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { AuthService } from '../../core/auth/auth.service';
import { InstallationsService } from '../../core/company/installations.service';
import { CompanyService } from '../../core/company/company.service';
import { Employee } from '../employees/employees.model';
import { EmployeesService } from '../employees/employees.service';
import { JobRolesService } from '../job-roles/job-roles.service';
import { WorkArea } from '../zones/zones.model';
import { WorkAreasService } from '../zones/zones.service';
import { localDate, localScheduleDatetimes, timeInZone, zonedDateTime } from './schedule-entry-time';
import { DayTimelineChange, DayTimelineComponent } from './day-timeline.component';
import { MonthCalendarComponent } from './month-calendar.component';
import {
  MoveScheduleEntryDialogComponent,
  MoveScheduleEntryDialogContext,
} from './move-schedule-entry-dialog.component';
import { ScheduleEntryDialogComponent } from './schedule-entry-dialog.component';
import { buildScheduleEntriesCsv } from './schedule-entry-export';
import { ScheduleEntriesService } from './schedule-entries.service';
import { ScheduleEntry } from './schedule-entry.model';
import { ShiftEntryComponent } from './shift-entry.component';
import { ShiftTemplatesService } from './shift-templates.service';
import { AlertService } from '../../core/alerts/alert.service';
import { AbsencesService, EmployeeAbsence } from './absences.service';

interface PlanningDay {
  date: string;
  weekday: string;
  displayDate: string;
}

interface ScheduleCell {
  employeeId: string;
  date: string;
}

type PlanningDragData = Employee | ScheduleEntry;

@Component({
  selector: 'app-planning',
  imports: [
    NgIcon,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmComboboxImports,
    HlmDatePickerImports,
    HlmInputImports,
    HlmTableImports,
    HlmToggleGroupImports,
    CdkDrag,
    CdkDropList,
    ShiftEntryComponent,
    DayTimelineComponent,
    MonthCalendarComponent,
  ],
  providers: [
    provideIcons({ lucideCalendarOff, lucideChevronLeft, lucideChevronRight, lucideDownload, lucidePlus, lucideRefreshCw }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './planning.component.html',
})
export class PlanningComponent {
  private readonly authService = inject(AuthService);
  private readonly installationsService = inject(InstallationsService);
  private readonly companyService = inject(CompanyService);
  private readonly employeesService = inject(EmployeesService);
  private readonly jobRolesService = inject(JobRolesService);
  private readonly workAreasService = inject(WorkAreasService);
  private readonly scheduleEntriesService = inject(ScheduleEntriesService);
  private readonly absencesService = inject(AbsencesService);
  private readonly shiftTemplatesService = inject(ShiftTemplatesService);
  private readonly dialog = inject(HlmDialogService);
  private readonly alerts = inject(AlertService);
  private readonly document = inject(DOCUMENT);

  protected readonly selectedDate = signal(localDate(new Date()));
  protected readonly view = signal<'day' | 'week' | 'month'>('week');
  protected readonly activeInstallationId = this.authService.activeInstallationId;
  protected readonly employeeSearch = signal('');
  private readonly localChanges = signal<ScheduleEntry[] | null>(null);
  protected readonly absenceChanges = signal<EmployeeAbsence[] | null>(null);
  private readonly movingEntryIds = signal<ReadonlySet<string>>(new Set());

  constructor() {
    effect(() => {
      this.activeInstallationId();
      this.localChanges.set(null);
      this.absenceChanges.set(null);
    });
  }

  protected readonly catalogResource = resource({
    params: () => ({ installationId: this.activeInstallationId() }),
    loader: async ({ params }) => {
      if (!params.installationId) return null;

      return firstValueFrom(
        forkJoin({
          employees: this.employeesService.list(),
          jobRoles: this.jobRolesService.list(),
          workAreas: this.workAreasService.list(),
          shiftTemplates: this.shiftTemplatesService.list(),
          absenceTypes: this.absencesService.types(),
          installation: this.installationsService.get(params.installationId),
          company: this.companyService.get(this.companyService.getRequiredCompanyId()),
        }),
      );
    },
  });
  protected readonly entriesResource = resource({
    params: () => ({
      installationId: this.activeInstallationId(),
      weekStart: this.weekStartIso(),
    }),
    loader: async ({ params }) => {
      if (!params.installationId) return [];
      return firstValueFrom(this.scheduleEntriesService.list());
    },
  });
  protected readonly absencesResource = resource({
    params: () => ({
      installationId: this.activeInstallationId(),
      start: this.weekStartIso(),
      end: this.days()[6].date,
    }),
    loader: async ({ params }) => {
      if (!params.installationId) return [];
      return firstValueFrom(this.absencesService.list(params.start, params.end));
    },
  });

  protected readonly weekStart = computed(() => this.startOfWeek(new Date(`${this.selectedDate()}T12:00:00`)));
  protected readonly selectedDay = computed(() => new Date(`${this.selectedDate()}T12:00:00`));
  protected readonly monthLabel = computed(() => this.selectedDay().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
  protected readonly weekStartIso = computed(() => localDate(this.weekStart()));
  protected readonly weekRangeLabel = computed(() => {
    const start = this.weekStart();
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return `${this.formatDay(start)} – ${this.formatDay(end)}`;
  });
  protected readonly days = computed<PlanningDay[]>(() =>
    Array.from({ length: 7 }, (_, index) => {
      const date = new Date(this.weekStart());
      date.setDate(date.getDate() + index);
      return {
        date: localDate(date),
        weekday: date.toLocaleDateString('en-GB', { weekday: 'short' }),
        displayDate: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
      };
    }),
  );
  protected readonly catalog = computed(() => this.catalogResource.value());
  protected readonly timeZone = computed(() => this.catalog()?.installation.timezone || this.catalog()?.company.timezone || 'UTC');
  private readonly now = toSignal(interval(60_000).pipe(map(() => new Date())), { initialValue: new Date() });
  protected readonly today = computed(() =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: this.timeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(this.now()),
  );
  protected readonly absenceNames = computed(() => new Map((this.catalog()?.absenceTypes ?? []).map((type) => [type.code, type.name])));
  protected readonly allEntries = computed(() => this.localChanges() ?? this.entriesResource.value() ?? []);
  protected readonly allAbsences = computed(() => this.absenceChanges() ?? this.absencesResource.value() ?? []);
  protected readonly employees = computed(() => {
    const search = this.employeeSearch().trim().toLocaleLowerCase();
    return (this.catalog()?.employees ?? []).filter(
      (employee) =>
        employee.active &&
        `${employee.first_name} ${employee.last_name}`.toLocaleLowerCase().includes(search),
    );
  });
  protected readonly dropListIds = computed(() =>
    this.employees().flatMap((employee) =>
      this.days().map((day) => this.dropListId(employee.id, day.date)),
    ),
  );
  protected readonly entries = computed(() => {
    const allEntries = this.localChanges() ?? this.entriesResource.value() ?? [];
    const dates = new Set(this.days().map((day) => day.date));
    return allEntries.filter((entry) => dates.has(entry.date.slice(0, 10)));
  });
  protected readonly entriesByCell = computed(() => {
    const grouped = new Map<string, ScheduleEntry[]>();
    for (const entry of this.entries()) {
      const key = this.cellKey(entry.employee, entry.date);
      grouped.set(key, [...(grouped.get(key) ?? []), entry].sort((a, b) => a.starts_at.localeCompare(b.starts_at)));
    }
    return grouped;
  });
  protected readonly roleNames = computed(
    () => new Map((this.catalog()?.jobRoles ?? []).map((role) => [role.id, role.name])),
  );
  protected readonly roleColors = computed(
    () => new Map((this.catalog()?.jobRoles ?? []).map((role) => [role.id, role.color])),
  );
  private readonly employeeNames = computed(
    () =>
      new Map(
        (this.catalog()?.employees ?? []).map((employee) => [
          employee.id,
          `${employee.first_name} ${employee.last_name}`.trim(),
        ]),
      ),
  );

  protected previousWeek(): void {
    this.movePeriod(-1);
  }

  protected nextWeek(): void {
    this.movePeriod(1);
  }

  protected setView(value: unknown): void {
    if (value === 'day' || value === 'week' || value === 'month') this.view.set(value);
  }

  protected openMonthDay(date: string): void {
    this.updateDate(new Date(`${date}T12:00:00`));
    this.view.set('day');
  }

  protected createDayShift(change: DayTimelineChange): void {
    this.openDialog(change.employeeId, this.selectedDate(), undefined, undefined, {
      startsAt: change.startsAt.slice(11, 16),
      endsAt: change.endsAt.slice(11, 16),
    });
  }

  protected async changeDayShift(change: DayTimelineChange & { entry: ScheduleEntry }): Promise<void> {
    const entry = change.entry;
    if (this.movingEntryIds().has(entry.id)) return;
    this.movingEntryIds.update((ids) => new Set([...ids, entry.id]));
    try {
      const saved = await firstValueFrom(this.scheduleEntriesService.update(entry.id, {
        employee: change.employeeId,
        date: change.startsAt.slice(0, 10),
        starts_at: zonedDateTime(change.startsAt, this.timeZone()),
        ends_at: zonedDateTime(change.endsAt, this.timeZone()),
        job_role: entry.job_role,
        work_area: entry.work_area ?? null,
        notes: entry.notes ?? '',
      }));
      this.upsertEntry(saved);
    } catch (error: unknown) {
      this.alerts.error('Could not change schedule entry', { description: error instanceof Error ? error.message : apiErrorMessage(error) });
    } finally {
      this.movingEntryIds.update((ids) => {
        const next = new Set(ids);
        next.delete(entry.id);
        return next;
      });
    }
  }

  protected updateDate(date: Date | null | undefined): void {
    if (date) {
      if (localDate(this.startOfWeek(date)) !== this.weekStartIso()) {
        this.localChanges.set(null);
        this.absenceChanges.set(null);
      }
      this.selectedDate.set(localDate(date));
    }
  }

  protected reload(): void {
    this.localChanges.set(null);
    this.absenceChanges.set(null);
    void this.catalogResource.reload();
    void this.entriesResource.reload();
    void this.absencesResource.reload();
  }

  protected entriesFor(employeeId: string, date: string): ScheduleEntry[] {
    return this.entriesByCell().get(this.cellKey(employeeId, date)) ?? [];
  }

  protected cell(employeeId: string, date: string): ScheduleCell {
    return { employeeId, date };
  }

  protected isEntryMoving(entryId: string): boolean {
    return this.movingEntryIds().has(entryId);
  }

  protected openCreate(employeeId: string, date: string): void {
    this.openDialog(employeeId, date);
  }

  protected handleDrop(event: CdkDragDrop<ScheduleCell, unknown, PlanningDragData>): void {
    event.item.reset();
    const destination = event.container.data;
    const dragged = event.item.data;

    if (isEmployee(dragged)) {
      this.openDialog(destination.employeeId, destination.date);
      return;
    }
    if (isScheduleEntry(dragged)) {
      void this.moveScheduleEntry(dragged, destination);
    }
  }

  protected openEdit(entry: ScheduleEntry): void {
    this.openDialog(entry.employee, entry.date, entry);
  }

  protected absencesFor(employeeId: string, date: string): EmployeeAbsence[] {
    return (this.absenceChanges() ?? this.absencesResource.value() ?? [])
      .filter((absence) => absence.employee === employeeId && absence.start_date <= date && absence.end_date >= date);
  }

  protected absenceName(code: string): string {
    return this.catalog()?.absenceTypes.find((type) => type.code === code)?.name ?? code;
  }

  protected openAbsence(absence: EmployeeAbsence, date: string): void {
    this.openDialog(absence.employee, date, undefined, absence);
  }

  protected openMove(entry: ScheduleEntry): void {
    const catalog = this.catalog();
    if (!catalog) return;

    const eligibleEmployees = catalog.employees.filter(
      (employee) =>
        employee.id === entry.employee ||
        (employee.active && employee.job_roles.some((role) => role.job_role === entry.job_role)),
    );
    this.dialog.open<unknown, MoveScheduleEntryDialogContext>(MoveScheduleEntryDialogComponent, {
      contentClass: 'w-[calc(100vw-2rem)] sm:max-w-lg',
      context: {
        entry,
        employees: eligibleEmployees,
        days: this.days().map((day) => ({
          date: day.date,
          label: `${day.weekday}, ${day.displayDate}`,
        })),
        onMove: async (destination) => {
          const moved = await this.moveScheduleEntry(entry, destination);
          if (moved) this.alerts.success('Schedule entry moved.');
          return moved;
        },
      },
    });
  }

  protected roleName(id: string): string {
    return this.roleNames().get(id) ?? 'Job role';
  }

  protected roleColor(id: string): string {
    return this.roleColors().get(id) ?? 'var(--primary)';
  }

  protected timeRange(entry: ScheduleEntry): string {
    return `${timeInZone(entry.starts_at, this.timeZone())}–${timeInZone(entry.ends_at, this.timeZone())}`;
  }

  protected updateEmployeeSearch(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) this.employeeSearch.set(target.value);
  }

  protected exportCsv(): void {
    const csv = buildScheduleEntriesCsv(this.entries(), this.employeeNames(), this.roleNames(),
      (this.absenceChanges() ?? this.absencesResource.value() ?? []).flatMap((absence) =>
        this.days().filter((day) => absence.start_date <= day.date && absence.end_date >= day.date)
          .map((day) => ({ employee: absence.employee, date: day.date, type: this.absenceName(absence.absence_type), notes: absence.notes ?? '' })),
      ));
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = `schedule-${this.weekStartIso()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  private openDialog(employeeId: string, date: string, entry?: ScheduleEntry, absence?: EmployeeAbsence, initialTimes?: { startsAt: string; endsAt: string }): void {
    const catalog = this.catalog();
    if (!catalog) return;
    this.dialog.open(ScheduleEntryDialogComponent, {
      contentClass: 'flex h-[min(700px,calc(100dvh-2rem))] w-[calc(100vw-2rem)] flex-col overflow-hidden sm:max-w-xl',
      context: {
        entry,
        absence,
        employeeId,
        date: date.slice(0, 10),
        timeZone: this.timeZone(),
        initialTimes,
        employees: catalog.employees,
        jobRoles: catalog.jobRoles,
        workAreas: catalog.workAreas,
        shiftTemplates: catalog.shiftTemplates,
        absenceTypes: catalog.absenceTypes,
        onAbsenceSaved: (saved: EmployeeAbsence) => {
          const items = this.absenceChanges() ?? this.absencesResource.value() ?? [];
          this.absenceChanges.set([...items.filter((item) => item.id !== saved.id), saved]);
        },
        onAbsenceDeleted: (id: string) => {
          const items = this.absenceChanges() ?? this.absencesResource.value() ?? [];
          this.absenceChanges.set(items.filter((item) => item.id !== id));
        },
        onSaved: (saved: ScheduleEntry) => this.upsertEntry(saved),
        onDeleted: (id: string) => this.removeEntry(id),
      },
    });
  }

  private upsertEntry(entry: ScheduleEntry): void {
    const entries = this.localChanges() ?? this.entriesResource.value() ?? [];
    const previous = entries.filter((item) => item.id !== entry.id);
    this.localChanges.set([...previous, entry]);
  }

  private removeEntry(id: string): void {
    const entries = this.localChanges() ?? this.entriesResource.value() ?? [];
    this.localChanges.set(entries.filter((entry) => entry.id !== id));
  }

  private async moveScheduleEntry(entry: ScheduleEntry, destination: ScheduleCell): Promise<boolean> {
    if (entry.employee === destination.employeeId && entry.date.slice(0, 10) === destination.date) return true;
    if (this.movingEntryIds().has(entry.id)) return false;

    const destinationEmployee = this.catalog()?.employees.find(
      (employee) => employee.id === destination.employeeId,
    );
    if (!destinationEmployee?.job_roles.some((role) => role.job_role === entry.job_role)) {
      this.alerts.error('Cannot move schedule entry', {
        description: 'The destination employee does not have the required job role.',
      });
      return false;
    }

    const datetimes = localScheduleDatetimes(
      destination.date,
      timeInZone(entry.starts_at, this.timeZone()),
      timeInZone(entry.ends_at, this.timeZone()),
    );
    this.movingEntryIds.update((ids) => new Set([...ids, entry.id]));
    try {
      const saved = await firstValueFrom(
        this.scheduleEntriesService.update(entry.id, {
          employee: destination.employeeId,
          date: destination.date,
          starts_at: zonedDateTime(datetimes.startsAt, this.timeZone()),
          ends_at: zonedDateTime(datetimes.endsAt, this.timeZone()),
          job_role: entry.job_role,
          work_area: entry.work_area ?? null,
          notes: entry.notes ?? '',
        }),
      );
      this.upsertEntry(saved);
      return true;
    } catch (error: unknown) {
      this.alerts.error('Could not move schedule entry', { description: apiErrorMessage(error) });
      return false;
    } finally {
      this.movingEntryIds.update((ids) => {
        const next = new Set(ids);
        next.delete(entry.id);
        return next;
      });
    }
  }

  private movePeriod(direction: number): void {
    const date = new Date(`${this.selectedDate()}T12:00:00`);
    if (this.view() === 'month') {
      const day = date.getDate();
      date.setDate(1);
      date.setMonth(date.getMonth() + direction);
      const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      date.setDate(Math.min(day, lastDay));
    } else {
      date.setDate(date.getDate() + direction * (this.view() === 'day' ? 1 : 7));
    }
    const weekChanged = localDate(this.startOfWeek(date)) !== this.weekStartIso();
    this.selectedDate.set(localDate(date));
    if (weekChanged) {
      this.localChanges.set(null);
      this.absenceChanges.set(null);
    }
  }

  private cellKey(employee: string, date: string): string {
    return `${employee}:${date.slice(0, 10)}`;
  }

  protected dropListId(employeeId: string, date: string): string {
    return `schedule-cell-${employeeId}-${date}`;
  }

  private startOfWeek(date: Date): Date {
    const result = new Date(date);
    const day = result.getDay();
    result.setDate(result.getDate() + (day === 0 ? -6 : 1 - day));
    result.setHours(0, 0, 0, 0);
    return result;
  }

  private formatDay(date: Date): string {
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
}

function isScheduleEntry(value: PlanningDragData): value is ScheduleEntry {
  return 'starts_at' in value && 'ends_at' in value && 'job_role' in value && 'date' in value;
}

function isEmployee(value: PlanningDragData): value is Employee {
  return 'first_name' in value && 'last_name' in value && 'job_roles' in value;
}

function apiErrorMessage(error: unknown): string {
  if (!isErrorResponse(error)) return 'The server could not move this schedule entry.';
  if (typeof error.error === 'string') return error.error;
  if (error.error && typeof error.error === 'object') {
    const message = Object.values(error.error)
      .flatMap((value) => (Array.isArray(value) ? value : [value]))
      .filter((value): value is string => typeof value === 'string')
      .join(' ');
    if (message) return message;
  }
  return 'The server could not move this schedule entry.';
}

function isErrorResponse(value: unknown): value is { error: unknown } {
  return typeof value === 'object' && value !== null && 'error' in value;
}
