import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
import { ApiService } from './api.service';
import { User } from '../models/pm.model';

const user = (over: Partial<User>): User => ({
  employeeId: 'U1', name: 'U1', initials: 'U1', baseRole: 'engineer', roleLabel: 'Engineer', department: 'Test',
  ownedProducts: [], delegatedProducts: [], permissions: [], ...over,
});

function setup(baseUser: User) {
  let products = [{ id: 'CUST-002', name: 'B' }, { id: 'CUST-001', name: 'A' }];
  const api = {
    getAllUsers: vi.fn(async () => []),
    getAuthMe: vi.fn(async () => baseUser),
    getProducts: vi.fn(async () => products),
    logout: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
  localStorage.setItem('assetintel_auth', 'token');
  const auth = TestBed.inject(AuthService);
  return { auth, api, setProducts: (p: typeof products) => { products = p; } };
}

describe('AuthService customer list', () => {
  afterEach(() => localStorage.removeItem('assetintel_auth'));

  it('gives admin and manager every customer from the backend, including new ones', async () => {
    const { auth, setProducts } = setup(user({ baseRole: 'admin' }));
    await auth.init();
    expect(auth.getAccessibleProducts('pm.create.submit')).toEqual(['CUST-001', 'CUST-002']);

    setProducts([{ id: 'CUST-001', name: 'A' }, { id: 'CUST-002', name: 'B' }, { id: 'CUST-007', name: 'New' }]);
    await auth.refreshProducts();
    expect(auth.getAccessibleProducts('pm.create.submit')).toContain('CUST-007');
    expect(auth.products()).toEqual(['CUST-001', 'CUST-002', 'CUST-007']);
  });

  it('limits an engineer to owned customers', async () => {
    const owned = setup(user({ ownedProducts: ['CUST-002'] }));
    await owned.auth.init();
    expect(owned.auth.getAccessibleProducts('pm.create.submit')).toEqual(['CUST-002']);
  });

  it('treats an engineer owning * as owning every customer', async () => {
    const star = setup(user({ ownedProducts: ['*'] }));
    await star.auth.init();
    expect(star.auth.getAccessibleProducts('pm.create.submit')).toEqual(['CUST-001', 'CUST-002']);
  });

  it('keeps the previous list when the refresh fails', async () => {
    const { auth, api } = setup(user({ baseRole: 'manager' }));
    await auth.init();
    api.getProducts.mockRejectedValueOnce(new Error('offline'));
    await auth.refreshProducts();
    expect(auth.products()).toEqual(['CUST-001', 'CUST-002']);
  });
});
