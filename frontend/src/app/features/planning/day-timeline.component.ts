import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { interval, map } from 'rxjs';
import type { Employee } from '../employees/employees.model';
import type { EmployeeAbsence } from './absences.service';
import type { ScheduleEntry } from './schedule-entry.model';

const DAY_MINUTES = 24 * 60;
const SNAP_MINUTES = 15;

interface TimeRange {
  start: number;
  end: number;
}

interface Shift extends TimeRange {
  entry: ScheduleEntry;
  name: string;
  color: string;
  label: string;
}

interface Row {
  employee: Employee;
  name: string;
  shifts: Shift[];
  absences: EmployeeAbsence[];
  summary: string;
  firstAvailableMinute: number | null;
}

export interface DayTimelineChange {
  employeeId: string;
  startsAt: string;
  endsAt: string;
}

interface Drag {
  row: Row;
  pointerId: number;
  x: number;
  width: number;
  origin: number;
  mode: 'create' | 'move' | 'start' | 'end';
  shift?: Shift;
}

function clock(minutes: number): string {
  const minuteOfDay = ((Math.floor(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(minuteOfDay / 60)).padStart(2, '0')}:${String(minuteOfDay % 60).padStart(2, '0')}`;
}

@Component({
  selector: 'app-day-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './day-timeline.component.html',
  styleUrl: './day-timeline.component.css',
})
export class DayTimelineComponent {
  readonly date = input.required<string>();
  readonly timeZone = input.required<string>();
  readonly employees = input.required<readonly Employee[]>();
  readonly entries = input<readonly ScheduleEntry[]>([]);
  readonly absences = input<readonly EmployeeAbsence[]>([]);
  readonly roleNames = input<ReadonlyMap<string, string>>(new Map());
  readonly roleColors = input<ReadonlyMap<string, string>>(new Map());
  readonly absenceNames = input<ReadonlyMap<string, string>>(new Map());

  readonly createShift = output<DayTimelineChange>();
  readonly changeShift = output<DayTimelineChange & { entry: ScheduleEntry }>();
  readonly editShift = output<ScheduleEntry>();
  readonly editAbsence = output<EmployeeAbsence>();

  protected readonly hours = Array.from({ length: 24 }, (_, hour) => clock(hour * 60));
  protected readonly drag = signal<Drag | null>(null);
  protected readonly draft = signal<TimeRange | null>(null);
  private suppressClick = false;
  private readonly now = toSignal(interval(60_000).pipe(map(() => new Date())), {
    initialValue: new Date(),
  });
  private readonly midnight = computed(() => Date.parse(`${this.date()}T00:00:00Z`));
  private readonly formatter = computed(
    () => new Intl.DateTimeFormat('sv-SE', {
      timeZone: this.timeZone(),
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }),
  );

  protected readonly rows = computed<Row[]>(() => {
    const shifts = new Map<string, Shift[]>();
    for (const entry of this.entries()) {
      const start = this.wallMinute(entry.starts_at);
      const end = this.wallMinute(entry.ends_at);
      if (!(start < DAY_MINUTES && end > 0 && end > start)) continue;

      const shift = {
        entry, start, end,
        label: `${clock(start)}–${clock(end)}`,
        name: this.roleNames().get(entry.job_role) ?? 'Shift',
        color: this.roleColors().get(entry.job_role) || 'var(--foreground)',
      };
      const employeeShifts = shifts.get(entry.employee) ?? [];
      employeeShifts.push(shift);
      shifts.set(entry.employee, employeeShifts);
    }

    const absences = new Map<string, EmployeeAbsence[]>();
    for (const absence of this.absences()) {
      if (absence.start_date > this.date() || absence.end_date < this.date()) continue;
      const employeeAbsences = absences.get(absence.employee) ?? [];
      employeeAbsences.push(absence);
      absences.set(absence.employee, employeeAbsences);
    }

    return this.employees().map((employee) => {
      const employeeShifts = (shifts.get(employee.id) ?? []).sort((a, b) => a.start - b.start);
      const employeeAbsences = absences.get(employee.id) ?? [];
      const minutes = Math.round(employeeShifts.reduce(
        (total, shift) => total + Math.min(DAY_MINUTES, shift.end) - Math.max(0, shift.start), 0,
      ));
      const duration = [Math.floor(minutes / 60), minutes % 60];
      const scheduled = duration.map((value, index) => value ? `${value}${index === 0 ? 'h' : 'm'}` : '')
        .filter(Boolean).join(' ');
      return {
        employee,
        name: `${employee.first_name} ${employee.last_name}`.trim(),
        shifts: employeeShifts,
        absences: employeeAbsences,
        summary: employeeAbsences.length ? 'Day off' : minutes ? `${scheduled} scheduled` : 'Not scheduled',
        firstAvailableMinute: employeeAbsences.length ? null : this.firstAvailableMinute(employeeShifts),
      };
    });
  });

  protected readonly scheduledCount = computed(() => this.rows().filter((row) => row.shifts.length).length);
  protected readonly nowPosition = computed(() => {
    const minute = this.wallMinute(this.now().toISOString());
    return minute >= 0 && minute < DAY_MINUTES ? this.position(minute) : null;
  });
  protected readonly validDraft = computed(() => {
    const drag = this.drag();
    const draft = this.draft();
    return !!drag && !!draft && this.isAvailable(drag.row, draft, drag.shift);
  });

  protected position(minute: number): number {
    return Math.max(0, Math.min(DAY_MINUTES, minute)) / DAY_MINUTES * 100;
  }

  protected rangeLabel(range: TimeRange): string {
    return `${clock(range.start)}–${clock(range.end)}`;
  }

  protected startDrag(event: PointerEvent, lane: HTMLElement, row: Row, shift?: Shift): void {
    if (event.button !== 0 || !event.isPrimary || this.drag()) return;
    this.suppressClick = false;
    if (row.absences.length || (!shift && event.target !== lane)) return;

    const { left, width } = lane.getBoundingClientRect();
    if (!width) return;
    const edge = (event.target as HTMLElement).dataset['edge'];
    const mode = edge === 'start' || edge === 'end' ? edge : shift ? 'move' : 'create';
    const origin = Math.max(0, Math.min(
      DAY_MINUTES - SNAP_MINUTES, this.snap((event.clientX - left) / width * DAY_MINUTES),
    ));
    this.drag.set({ row, mode, shift, origin, x: event.clientX, width, pointerId: event.pointerId });
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected moveDrag(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!this.draft() && Math.abs(dx) < 4) return;

    const delta = this.snap(dx / drag.width * DAY_MINUTES);
    const shift = drag.shift;
    this.suppressClick = true;
    if (!shift) {
      const point = Math.max(0, Math.min(DAY_MINUTES, drag.origin + delta));
      this.draft.set({ start: Math.min(drag.origin, point), end: Math.max(drag.origin, point) });
    } else if (drag.mode === 'move') {
      const earliest = Math.min(-shift.start, 0);
      const latest = Math.max(0, DAY_MINUTES - SNAP_MINUTES - shift.start);
      const offset = Math.max(earliest, Math.min(latest, delta));
      this.draft.set({ start: shift.start + offset, end: shift.end + offset });
    } else if (drag.mode === 'start') {
      this.draft.set({ start: Math.max(0, Math.min(shift.end - SNAP_MINUTES, shift.start + delta)), end: shift.end });
    } else {
      this.draft.set({ start: shift.start, end: Math.min(DAY_MINUTES, Math.max(shift.start + SNAP_MINUTES, shift.end + delta)) });
    }
  }

  protected finishDrag(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag || event.pointerId !== drag.pointerId) return;

    this.moveDrag(event);
    const draft = this.draft();
    if (draft && this.validDraft()) {
      if (!drag.shift) {
        this.createShift.emit(this.changeFor(drag.row, draft));
      } else if (draft.start !== drag.shift.start || draft.end !== drag.shift.end) {
        this.changeShift.emit({ ...this.changeFor(drag.row, draft), entry: drag.shift.entry });
      }
    }
    this.cancelDrag(event);
  }

  protected cancelDrag(event: PointerEvent): void {
    if (this.drag()?.pointerId !== event.pointerId) return;
    this.drag.set(null);
    this.draft.set(null);
  }

  protected openShift(event: MouseEvent, entry: ScheduleEntry): void {
    if (!this.suppressClick || event.detail === 0) this.editShift.emit(entry);
    this.suppressClick = false;
  }

  protected addShift(row: Row): void {
    const start = row.firstAvailableMinute;
    if (start !== null) {
      this.createShift.emit(this.changeFor(row, { start, end: start + SNAP_MINUTES }));
    }
  }

  private firstAvailableMinute(shifts: Shift[]): number | null {
    let start = 0;
    for (const shift of shifts) {
      if (shift.start - start >= SNAP_MINUTES) return start;
      start = Math.max(start, Math.ceil(shift.end / SNAP_MINUTES) * SNAP_MINUTES);
    }
    return DAY_MINUTES - start >= SNAP_MINUTES ? start : null;
  }

  private snap(minutes: number): number {
    return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
  }

  private isAvailable(row: Row, range: TimeRange, ignored?: Shift): boolean {
    return !row.absences.length && range.end - range.start >= SNAP_MINUTES &&
      row.shifts.every((shift) => shift === ignored || range.start >= shift.end || range.end <= shift.start);
  }

  private wallMinute(value: string): number {
    if (/(Z|[+-]\d\d:\d\d)$/i.test(value)) {
      const instant = new Date(value);
      if (!Number.isFinite(instant.getTime())) return NaN;
      value = this.formatter().format(instant).replace(' ', 'T');
    }
    return (Date.parse(`${value}Z`) - this.midnight()) / 60_000;
  }

  private changeFor(row: Row, range: TimeRange): DayTimelineChange {
    const localDateTime = (minute: number) =>
      new Date(this.midnight() + minute * 60_000).toISOString().slice(0, 19);
    return { employeeId: row.employee.id, startsAt: localDateTime(range.start), endsAt: localDateTime(range.end) };
  }
}
