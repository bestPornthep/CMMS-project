import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { signal } from '@angular/core';
import { CycleAlertsComponent } from './cycle-alerts.component';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { CycleCounter } from '../../core/models/pm.model';

const counter = (over: Partial<CycleCounter>): CycleCounter => ({
  id: 1, assetId: 'M1', partName: 'O-ring', unit: 'cycles', limitCycles: 100, alertPercent: 90, currentCount: 50,
  ownerId: 'E1', logKeyword: null, logCyclesPerMatch: 1, warnedAt: null, limitReachedAt: null, isActive: true,
  updatedAt: '2025-01-01T00:00:00Z', percent: 50, cyclesLast7Days: 7, estimatedDaysLeft: 50, ...over,
});

async function render(user: any, list: CycleCounter[]) {
  const api = {
    getCycleCounters: vi.fn(async () => list),
    getAssets: vi.fn(async () => [{ id: 'M1', location: 'P1' }, { id: 'M2', location: 'P2' }]),
  };
  const auth = { currentUser: signal(user), getAllUsers: () => [] };
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }, { provide: AuthService, useValue: auth }] });
  const fixture = TestBed.createComponent(CycleAlertsComponent);
  await new Promise(r => setTimeout(r));
  fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
  return { host: fixture.nativeElement as HTMLElement, component: fixture.componentInstance };
}

describe('CycleAlertsComponent', () => {
  const rows = [counter({ id: 1, assetId: 'M1' }), counter({ id: 2, assetId: 'M2', percent: 95, currentCount: 95 })];

  it('engineer can manage only machines of owned customers', async () => {
    const { component, host } = await render({ baseRole: 'engineer', employeeId: 'E1', ownedProducts: ['P1'] }, rows);
    expect(component.canManage(rows[0])).toBe(true);
    expect(component.canManage(rows[1])).toBe(false);
    expect(host.querySelectorAll('tbody tr').length).toBe(2);
  });

  it('technician is view only', async () => {
    const { component, host } = await render({ baseRole: 'technician', employeeId: 'T1', ownedProducts: [] }, rows);
    expect(component.canManage(rows[0])).toBe(false);
    expect(host.querySelector('.header-actions .btn-primary')).toBeNull();
    expect(host.querySelectorAll('tbody .icon-action').length).toBe(2); // History only
  });

  it('colours the bar by threshold', async () => {
    const { component } = await render({ baseRole: 'manager', employeeId: 'M9', ownedProducts: [] }, rows);
    expect(component.barClass(counter({ percent: 50 }))).toBe('bar-ok');
    expect(component.barClass(counter({ percent: 95 }))).toBe('bar-warn');
    expect(component.barClass(counter({ percent: 100 }))).toBe('bar-error');
  });
});
