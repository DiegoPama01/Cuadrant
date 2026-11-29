import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MonthCalendarComponent } from './month-calendar.component';
import type { ScheduleEntry } from './schedule-entry.model';

describe('MonthCalendarComponent', () => {
  function setup(date: string, entries: ScheduleEntry[] = []) {
    const fixture = TestBed.createComponent(MonthCalendarComponent);
    fixture.componentRef.setInput('date', date);
    fixture.componentRef.setInput('timeZone', 'Europe/Madrid');
    fixture.componentRef.setInput('employees', [
      { id: 'ana', first_name: 'Ana', last_name: 'Ruiz', active: true, job_roles: [] },
      { id: 'pablo', first_name: 'Pablo', last_name: 'Herrera', active: true, job_roles: [] },
    ]);
    fixture.componentRef.setInput('entries', entries);
    fixture.detectChanges();
    return fixture;
  }

  it('starts on Monday and pads both ends of the leap-year month', () => {
    const fixture = setup('2028-02-10');
    const host: HTMLElement = fixture.nativeElement;
    const rows = host.querySelectorAll('tbody tr');
    const outsideDates = Array.from(host.querySelectorAll<HTMLTimeElement>('time'), (day) => day.dateTime);

    expect(rows).toHaveLength(5);
    expect(outsideDates).toEqual([
      '2028-01-31', '2028-03-01', '2028-03-02', '2028-03-03', '2028-03-04', '2028-03-05',
    ]);
    expect(host.querySelectorAll('button.day-number')).toHaveLength(29);
  });

  it('counts distinct employees, limits visible shifts, and emits the selected day or shift', () => {
    const date = '2026-11-02';
    const entries: ScheduleEntry[] = [
      { id: 'night', employee: 'pablo', date, job_role: 'security', starts_at: '2026-11-02T21:00:00Z', ends_at: '2026-11-03T05:00:00Z' },
      { id: 'morning', employee: 'ana', date, job_role: 'reception', starts_at: '2026-11-02T06:00:00Z', ends_at: '2026-11-02T10:00:00Z' },
      { id: 'evening', employee: 'ana', date, job_role: 'reception', starts_at: '2026-11-02T15:30:00Z', ends_at: '2026-11-02T19:00:00Z' },
    ];
    const fixture = setup(date, entries);
    const host: HTMLElement = fixture.nativeElement;
    const day = host.querySelector<HTMLButtonElement>('[aria-label="Open Monday, 2 November 2026"]')!.closest('td')!;
    const shifts = day.querySelectorAll<HTMLButtonElement>('.shift');
    const opened: string[] = [];
    const edited: ScheduleEntry[] = [];
    fixture.componentInstance.openDay.subscribe((value) => opened.push(value));
    fixture.componentInstance.editShift.subscribe((value) => edited.push(value));

    expect(shifts).toHaveLength(2);
    expect(shifts[0].textContent).toContain('07–11');
    expect(shifts[1].textContent).toContain('16:30–20');
    expect(day.querySelector('.count')?.textContent).toContain('2');
    const more = day.querySelector<HTMLButtonElement>('.more')!;
    expect(more.textContent).toContain('+1 more');

    more.click();
    shifts[0].click();
    expect(opened).toEqual([date]);
    expect(edited).toEqual([entries[1]]);
  });
});
