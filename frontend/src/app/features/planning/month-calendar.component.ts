import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideUsers } from '@ng-icons/lucide';
import type { Employee } from '../employees/employees.model';
import type { ScheduleEntry } from './schedule-entry.model';
import { timeFromDateTime } from './schedule-entry-time';

const VISIBLE_SHIFTS = 2;
const DAYS_PER_WEEK = 7;
const fullDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

interface CalendarShift {
  entry: ScheduleEntry;
  name: string;
  shortName: string;
  time: string;
  shortTime: string;
  color?: string | null;
}

interface CalendarDay {
  date: string;
  number: number;
  label: string;
  inMonth: boolean;
  employeesScheduled: number;
  shifts: CalendarShift[];
  remainingShifts: number;
}

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function shortTime(time: string): string {
  return time.endsWith(':00') ? time.slice(0, 2) : time;
}

@Component({
  selector: 'app-month-calendar',
  imports: [NgIcon],
  providers: [provideIcons({ lucideUsers })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './month-calendar.component.html',
  styleUrl: './month-calendar.component.css',
})
export class MonthCalendarComponent {
  readonly date = input.required<string>();
  readonly timeZone = input.required<string>();
  readonly employees = input.required<readonly Employee[]>();
  readonly entries = input<readonly ScheduleEntry[]>([]);

  readonly openDay = output<string>();
  readonly editShift = output<ScheduleEntry>();

  protected readonly weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  protected readonly monthName = computed(() => monthLabel.format(utcDate(this.date())));
  protected readonly today = computed(() => new Intl.DateTimeFormat('sv-SE', {
    timeZone: this.timeZone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()));
  private readonly clockFormatter = computed(() => new Intl.DateTimeFormat('en-GB', {
    timeZone: this.timeZone(),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }));
  private readonly shiftsByDay = computed(() => {
    const month = this.date().slice(0, 7);
    const employees = new Map(this.employees().map((employee) => [employee.id, employee]));
    const shiftsByDay = new Map<string, CalendarShift[]>();

    for (const entry of this.entries()) {
      const employee = employees.get(entry.employee);
      const date = entry.date.slice(0, 10);
      if (!employee || date.slice(0, 7) !== month) continue;

      const start = this.entryTime(entry.starts_at);
      const end = this.entryTime(entry.ends_at);
      const lastInitial = employee.last_name.trim().charAt(0);
      const shifts = shiftsByDay.get(date) ?? [];
      shifts.push({
        entry,
        name: `${employee.first_name} ${employee.last_name}`.trim(),
        shortName: lastInitial ? `${employee.first_name} ${lastInitial}.` : employee.first_name,
        time: `${start}–${end}`,
        shortTime: `${shortTime(start)}–${shortTime(end)}`,
        color: employee.color,
      });
      shiftsByDay.set(date, shifts);
    }

    for (const shifts of shiftsByDay.values()) {
      shifts.sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name));
    }
    return shiftsByDay;
  });

  protected readonly weeks = computed(() => {
    const month = this.date().slice(0, 7);
    const shiftsByDay = this.shiftsByDay();
    const first = utcDate(`${month}-01`);
    const nextMonth = new Date(first);
    nextMonth.setUTCMonth(first.getUTCMonth() + 1);
    const daysInMonth = (nextMonth.getTime() - first.getTime()) / 86_400_000;
    const leadingDays = (first.getUTCDay() + 6) % DAYS_PER_WEEK;
    const weekCount = Math.ceil((leadingDays + daysInMonth) / DAYS_PER_WEEK);
    const cursor = new Date(first);
    cursor.setUTCDate(first.getUTCDate() - leadingDays);

    return Array.from({ length: weekCount }, () =>
      Array.from({ length: DAYS_PER_WEEK }, (): CalendarDay => {
        const date = cursor.toISOString().slice(0, 10);
        const shifts = shiftsByDay.get(date) ?? [];
        const day = {
          date,
          number: cursor.getUTCDate(),
          label: fullDate.format(cursor),
          inMonth: date.startsWith(month),
          shifts: shifts.slice(0, VISIBLE_SHIFTS),
          employeesScheduled: new Set(shifts.map((shift) => shift.entry.employee)).size,
          remainingShifts: Math.max(0, shifts.length - VISIBLE_SHIFTS),
        };
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        return day;
      }),
    );
  });

  private entryTime(value: string): string {
    const instant = /(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? new Date(value) : null;
    return instant && Number.isFinite(instant.getTime())
      ? this.clockFormatter().format(instant)
      : timeFromDateTime(value);
  }
}
