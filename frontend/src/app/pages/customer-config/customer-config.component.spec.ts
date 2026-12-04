import { TestBed } from '@angular/core/testing';
import { ComponentFixture } from '@angular/core/testing';
import { vi } from 'vitest';
import { CustomerConfigComponent } from './customer-config.component';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { Product } from '../../core/models/pm.model';

async function render(initial: Product[] = [{ id: 'CUST-001', name: 'Acme' }, { id: 'CUST-002', name: 'Globex' }]) {
  let rows = initial.map(p => ({ ...p }));
  const api = {
    getProducts: vi.fn(async () => rows.map(p => ({ ...p }))),
    createProduct: vi.fn(async (p: Product) => { rows.push({ ...p }); }),
    updateProduct: vi.fn(async (id: string, patch: { name: string }) => {
      rows = rows.map(r => (r.id === id ? { ...r, ...patch } : r));
    }),
    deleteProduct: vi.fn(async (id: string) => { rows = rows.filter(r => r.id !== id); }),
  };
  const auth = { refreshProducts: vi.fn(async () => undefined) };
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }, { provide: AuthService, useValue: auth }] });
  const toast = TestBed.inject(ToastService);
  vi.spyOn(toast, 'success');
  vi.spyOn(toast, 'error');

  const fixture: ComponentFixture<CustomerConfigComponent> = TestBed.createComponent(CustomerConfigComponent);
  const host = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
  };
  await settle();
  const ids = () => Array.from(host.querySelectorAll('tbody td.mono')).map(td => td.textContent!.trim());
  const button = (el: ParentNode, text: string) =>
    Array.from(el.querySelectorAll<HTMLElement>('button')).find(b => b.textContent?.includes(text))!;
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  return { fixture, component: fixture.componentInstance, host, api, auth, toast, settle, ids, button, type };
}

describe('CustomerConfigComponent', () => {
  it('lists customers from the API', async () => {
    const { ids, api } = await render();
    expect(api.getProducts).toHaveBeenCalled();
    expect(ids()).toEqual(['CUST-001', 'CUST-002']);
  });

  it('filters by id or name and shows the empty state', async () => {
    const { host, ids, settle, type } = await render();
    const search = host.querySelector<HTMLInputElement>('.topbar-search input')!;
    type(search, 'globex');
    await settle();
    expect(ids()).toEqual(['CUST-002']);
    type(search, 'zzz');
    await settle();
    expect(ids()).toEqual([]);
    expect(host.textContent).toContain('No customers found.');
  });

  it('creates a customer and refreshes the list', async () => {
    const { host, component, api, auth, toast, settle, ids, button } = await render();
    button(host, 'Add Customer').click();
    await settle();
    const inputs = host.querySelectorAll<HTMLInputElement>('.template-modal.open input');
    expect(inputs[0].disabled).toBe(false);
    component.formId = ' CUST-009 ';
    component.formName = 'Initech';
    await component.submit();
    await settle();

    expect(api.createProduct).toHaveBeenCalledWith({ id: 'CUST-009', name: 'Initech' });
    expect(auth.refreshProducts).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalled();
    expect(ids()).toContain('CUST-009');
    expect(component.modalOpen()).toBe(false);
  });

  it('requires an id and a name before saving', async () => {
    const { component, api, toast } = await render();
    component.openCreateModal();
    await component.submit();
    expect(toast.error).toHaveBeenCalledWith('Customer ID is required.');
    component.formId = 'X';
    await component.submit();
    expect(toast.error).toHaveBeenCalledWith('Customer name is required.');
    expect(api.createProduct).not.toHaveBeenCalled();
  });

  it('edits only the name and locks the id', async () => {
    const { host, component, api, settle, button } = await render();
    button(host.querySelectorAll('tbody tr')[0], 'Edit').click();
    await settle();
    expect(host.querySelector<HTMLInputElement>('.template-modal.open input')!.disabled).toBe(true);
    component.formName = 'Acme Renamed';
    await component.submit();
    await settle();

    expect(api.updateProduct).toHaveBeenCalledWith('CUST-001', { name: 'Acme Renamed' });
    expect(host.textContent).toContain('Acme Renamed');
  });

  it('asks for confirmation before deleting, then removes the row', async () => {
    const { host, api, auth, settle, ids, button } = await render();
    button(host.querySelectorAll('tbody tr')[1], 'Delete').click();
    await settle();
    expect(api.deleteProduct).not.toHaveBeenCalled();
    expect(host.querySelector('.template-modal.open')!.textContent).toContain('CUST-002');

    button(host.querySelector('.template-modal.open')!, 'Delete').click();
    await settle();
    expect(api.deleteProduct).toHaveBeenCalledWith('CUST-002');
    expect(auth.refreshProducts).toHaveBeenCalled();
    expect(ids()).toEqual(['CUST-001']);
  });

  it('shows the server message when delete is refused', async () => {
    const { host, api, toast, settle, ids, button } = await render();
    api.deleteProduct.mockRejectedValueOnce({ error: { message: 'Customer CUST-001 is in use' } });
    button(host.querySelectorAll('tbody tr')[0], 'Delete').click();
    await settle();
    button(host.querySelector('.template-modal.open')!, 'Delete').click();
    await settle();

    expect(toast.error).toHaveBeenCalledWith('Customer CUST-001 is in use');
    expect(ids()).toContain('CUST-001');
    expect(host.querySelector('.template-modal.open')).toBeNull();
  });
});
