import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DayTimelineComponent } from './day-timeline.component';
import type { ScheduleEntry } from './schedule-entry.model';

describe('DayTimelineComponent', () => {
  function setup(entries: ScheduleEntry[] = []) {
    const fixture = TestBed.createComponent(DayTimelineComponent);
    fixture.componentRef.setInput('date', '2026-11-10');
    fixture.componentRef.setInput('timeZone', 'Europe/Madrid');
    fixture.componentRef.setInput('employees', [
      { id: 'employee', first_name: 'Elena', last_name: 'Vidal', active: true, job_roles: [] },
    ]);
    fixture.componentRef.setInput('entries', entries);
    fixture.detectChanges();
    return fixture;
  }

  it('clips an overnight shift to the selected day in the installation time zone', () => {
    const fixture = setup([{
      id: 'shift', employee: 'employee', job_role: 'security', date: '2026-11-09',
      starts_at: '2026-11-09T21:00:00Z', ends_at: '2026-11-10T05:00:00Z',
    }]);
    const host: HTMLElement = fixture.nativeElement;
    const shift = host.querySelector<HTMLElement>('.shift');

    expect(host.textContent).toContain('6h scheduled');
    expect(shift?.style.left).toBe('0%');
    expect(shift?.style.width).toBe('25%');
    expect(shift?.textContent).toContain('22:00–06:00');
    expect(shift?.querySelector('.start-edge')).toBeNull();
  });

  it('creates a proposed shift after the overnight entry using the Add button', () => {
    const fixture = setup([{
      id: 'shift', employee: 'employee', job_role: 'security', date: '2026-11-09',
      starts_at: '2026-11-09T22:00:00', ends_at: '2026-11-10T06:05:00',
    }]);
    const host: HTMLElement = fixture.nativeElement;
    const changes: unknown[] = [];
    fixture.componentInstance.createShift.subscribe((change) => changes.push(change));
    host.querySelector<HTMLButtonElement>('.add')?.click();

    expect(changes).toEqual([{
      employeeId: 'employee',
      startsAt: '2026-11-10T06:15:00',
      endsAt: '2026-11-10T06:30:00',
    }]);
  });

  it('snaps a dragged shift to a quarter hour and preserves its length', () => {
    const fixture = setup([{
      id: 'shift', employee: 'employee', job_role: 'security', date: '2026-11-10',
      starts_at: '2026-11-10T09:00:00', ends_at: '2026-11-10T17:00:00',
    }]);
    const host: HTMLElement = fixture.nativeElement;
    const lane = host.querySelector<HTMLElement>('.lane')!;
    const shift = host.querySelector<HTMLButtonElement>('.shift')!;
    const changes: unknown[] = [];
    fixture.componentInstance.changeShift.subscribe(({ startsAt, endsAt }) => {
      changes.push({ startsAt, endsAt });
    });
    vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1440, 56));
    Object.defineProperty(shift, 'setPointerCapture', { value: vi.fn() });

    for (const [type, clientX] of [
      ['pointerdown', 570], ['pointermove', 587], ['pointerup', 587],
    ] as const) {
      const event = new MouseEvent(type, { bubbles: true, clientX });
      Object.assign(event, { isPrimary: true, pointerId: 1 });
      shift.dispatchEvent(event);
    }

    expect(changes).toEqual([{
      startsAt: '2026-11-10T09:15:00',
      endsAt: '2026-11-10T17:15:00',
    }]);
  });
});
