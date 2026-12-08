import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { PmRecordComponent } from './pm-record.component';
import { PmStore } from '../../core/services/pm-store.service';
import { PmTaskService } from '../../core/services/pm-task.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { ApiService } from '../../core/services/api.service';
import { InventoryResult, PartStock, PartUsage, PMTask } from '../../core/models/pm.model';

const task = (over: Partial<PMTask> = {}): PMTask => ({
  id: 'T1', assetId: 'A', title: 'Monthly check', description: '', frequency: 'Monthly',
  nextDueDate: new Date(2026, 5, 1), estimatedHours: 1, status: 'Pending', ...over
});

const BEARING = { partId: 7, partNumber: 'BRG-6205', description: 'Bearing 6205', quantity: 2 };
const BEARING_STOCK: PartStock = {
  partId: 7, found: true, currentStock: 12, unit: 'pcs',
  locations: [{ locationName: 'Main store', storageDetail: 'Rack A', quantity: 12 }]
};

// Logic only: the component is created but never rendered, so no store or route wiring is needed.
function setup() {
  const api = {
    getPartsStock: vi.fn(async (): Promise<InventoryResult<PartStock>> => ({ available: true, parts: [BEARING_STOCK] })),
    getPartUsage: vi.fn(async (_taskId: string): Promise<InventoryResult<PartUsage>> => ({ available: true, parts: [] })),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiService, useValue: api },
      { provide: PmStore, useValue: { pmTasks: signal([]), viewedTaskGlobal: signal(null), loadHistoricalTasks: async () => undefined } },
      { provide: PmTaskService, useValue: {} },
      { provide: AuthService, useValue: { currentUser: () => null } },
    ]
  });
  const component = TestBed.createComponent(PmRecordComponent).componentInstance;
  return { component, api };
}

describe('PmRecordComponent — required parts stock', () => {
  it('loads live stock for the linked parts of the selected task', async () => {
    const { component, api } = setup();

    component.selectTask(task({ partsRequired: [BEARING, 'Grease'] }));
    await vi.waitFor(() => expect(component.partStockState()).toBe('ready'));

    expect(api.getPartsStock).toHaveBeenCalledWith([7]);
    expect(component.stockOf(BEARING)).toEqual(BEARING_STOCK);
  });

  it('does not call Inventory for a task with only free-text parts or none', () => {
    const { component, api } = setup();

    component.selectTask(task({ partsRequired: ['Grease'] }));
    component.selectTask(task({ partsRequired: undefined }));

    expect(api.getPartsStock).not.toHaveBeenCalled();
    expect(component.partStockState()).toBe('idle');
  });

  it('reports unavailable when Inventory is down or the request fails', async () => {
    const { component, api } = setup();
    api.getPartsStock.mockResolvedValueOnce({ available: false, parts: [] });
    component.selectTask(task({ partsRequired: [BEARING] }));
    await vi.waitFor(() => expect(component.partStockState()).toBe('unavailable'));

    api.getPartsStock.mockRejectedValueOnce(new Error('network'));
    component.selectTask(task({ partsRequired: [BEARING] }));
    await vi.waitFor(() => expect(component.partStockState()).toBe('unavailable'));
    expect(component.stockOf(BEARING)).toBeUndefined();
  });

  it('ignores a slow answer for a task that is no longer selected', async () => {
    const { component, api } = setup();
    let release!: (r: InventoryResult<PartStock>) => void;
    api.getPartsStock.mockImplementationOnce(() => new Promise(res => { release = res; }));

    component.selectTask(task({ partsRequired: [BEARING] }));
    component.selectTask(task({ id: 'T2', partsRequired: undefined }));
    release({ available: true, parts: [BEARING_STOCK] });
    await Promise.resolve();

    expect(component.partStockState()).toBe('idle');
    expect(component.stockOf(BEARING)).toBeUndefined();
  });
});

describe('PmRecordComponent — parts used in Inventory', () => {
  const usage = (partId: number, issued: number, returned: number): PartUsage => ({
    partId, partNumber: `P-${partId}`, issued, returned, net: issued - returned
  });

  it('reads usage by task id and splits planned from unplanned parts', async () => {
    const { component, api } = setup();
    api.getPartUsage.mockResolvedValueOnce({ available: true, parts: [usage(7, 3, 1), usage(9, 2, 0)] });

    component.selectTask(task({ id: 'PM-THC-1', partsRequired: [BEARING] }));
    await vi.waitFor(() => expect(component.partUsageState()).toBe('ready'));

    expect(api.getPartUsage).toHaveBeenCalledWith('PM-THC-1');
    expect(component.usageOf(BEARING)?.net).toBe(2);
    expect(component.unplannedUsage().map(u => u.partId)).toEqual([9]);
  });

  it('does not list a part that was only returned as unplanned', async () => {
    const { component, api } = setup();
    api.getPartUsage.mockResolvedValueOnce({ available: true, parts: [usage(9, 0, 1)] });

    component.selectTask(task({ partsRequired: [BEARING] }));
    await vi.waitFor(() => expect(component.partUsageState()).toBe('ready'));

    expect(component.unplannedUsage()).toEqual([]);
  });

  it('does not call Inventory for a task without parts', () => {
    const { component, api } = setup();

    component.selectTask(task({ partsRequired: undefined }));

    expect(api.getPartUsage).not.toHaveBeenCalled();
    expect(component.partUsageState()).toBe('idle');
  });

  it('reports unavailable when Inventory is down or the request fails', async () => {
    const { component, api } = setup();
    api.getPartUsage.mockResolvedValueOnce({ available: false, parts: [] });
    component.selectTask(task({ partsRequired: [BEARING] }));
    await vi.waitFor(() => expect(component.partUsageState()).toBe('unavailable'));

    api.getPartUsage.mockRejectedValueOnce(new Error('network'));
    component.selectTask(task({ partsRequired: [BEARING] }));
    await vi.waitFor(() => expect(component.partUsageState()).toBe('unavailable'));
    expect(component.usageOf(BEARING)).toBeUndefined();
  });

  it('ignores a slow answer for a task that is no longer selected', async () => {
    const { component, api } = setup();
    let release!: (r: InventoryResult<PartUsage>) => void;
    api.getPartUsage.mockImplementationOnce(() => new Promise(res => { release = res; }));

    component.selectTask(task({ partsRequired: [BEARING] }));
    component.selectTask(task({ id: 'T2', partsRequired: undefined }));
    release({ available: true, parts: [usage(7, 2, 0)] });
    await Promise.resolve();

    expect(component.partUsageState()).toBe('idle');
    expect(component.usageOf(BEARING)).toBeUndefined();
  });
});

describe('PmRecordComponent — photo for steps that use a spare part', () => {
  function setupTechnician() {
    const pmTaskService = { updateTask: vi.fn() };
    const toast = { warning: vi.fn(), success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { getPartsStock: vi.fn(async () => ({ available: true, parts: [] })), getPartUsage: vi.fn(async () => ({ available: true, parts: [] })) } },
        { provide: PmStore, useValue: { pmTasks: signal([]), viewedTaskGlobal: signal(null), loadHistoricalTasks: async () => undefined } },
        { provide: PmTaskService, useValue: pmTaskService },
        { provide: AuthService, useValue: { currentUser: () => ({ employeeId: 'E1', baseRole: 'technician' }) } },
        { provide: ToastService, useValue: toast },
      ]
    });
    const component = TestBed.createComponent(PmRecordComponent).componentInstance;
    return { component, pmTaskService, toast };
  }

  it('blocks submit when a step with a linked part has no photo, even if its own flag is off', () => {
    const { component, pmTaskService, toast } = setupTechnician();
    component.selectTask(task({
      partsRequired: [BEARING],
      checklist: [{ text: 'Replace bearing', done: true, requiresPhoto: false, partIds: [7] }],
    }));

    component.submitRecord();

    expect(toast.warning).toHaveBeenCalledWith('Please upload photographic evidence for all required checklist items.');
    expect(pmTaskService.updateTask).not.toHaveBeenCalled();
  });

  it('submits once the linked step has a photo', () => {
    const { component, pmTaskService } = setupTechnician();
    component.selectTask(task({
      partsRequired: [BEARING],
      checklist: [{ text: 'Replace bearing', done: true, requiresPhoto: false, partIds: [7], photoUrl: 'data:image/jpeg;base64,x' }],
    }));

    component.submitRecord();

    expect(pmTaskService.updateTask).toHaveBeenCalledTimes(1);
  });
});
