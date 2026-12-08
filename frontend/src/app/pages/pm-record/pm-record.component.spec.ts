import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { PmRecordComponent } from './pm-record.component';
import { PmStore } from '../../core/services/pm-store.service';
import { PmTaskService } from '../../core/services/pm-task.service';
import { AuthService } from '../../core/services/auth.service';
import { ApiService } from '../../core/services/api.service';
import { InventoryResult, PartStock, PMTask } from '../../core/models/pm.model';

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
  const api = { getPartsStock: vi.fn(async (): Promise<InventoryResult<PartStock>> => ({ available: true, parts: [BEARING_STOCK] })) };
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
