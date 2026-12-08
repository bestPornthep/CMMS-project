import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { PartsController } from './parts.controller';

describe('InventoryService', () => {
  const env = { ...process.env };
  const fetchMock = jest.fn();

  beforeEach(() => {
    process.env.INVENTORY_BASE_URL = 'http://inventory.test/api/';
    process.env.INVENTORY_API_KEY = 'secret-key';
    fetchMock.mockReset();
    (global as any).fetch = fetchMock;
  });
  afterAll(() => {
    process.env = env;
  });

  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

  it('searches with the API key header and maps the response', async () => {
    fetchMock.mockResolvedValue(
      ok({ parts: [{ part_id: 7, part_number: 'BRG-6204', description: 'Bearing\n', unit: 'pcs', current_stock: 12 }], total: 1 }),
    );
    const result = await new InventoryService().searchParts('brg', 20);
    expect(result).toEqual({
      available: true,
      parts: [{ partId: 7, partNumber: 'BRG-6204', description: 'Bearing', unit: 'pcs', currentStock: 12 }],
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://inventory.test/api/parts?search=brg&limit=20');
    expect(init.headers['X-API-Key']).toBe('secret-key');
  });

  it('maps found and not-found stock items', async () => {
    fetchMock.mockResolvedValue(
      ok({
        parts: [
          { part_id: 7, found: true, current_stock: 12, unit: 'pcs', locations: [{ location_name: 'WH-A', storage_detail: 'Shelf 3', quantity: 8 }] },
          { part_id: 99, found: false },
        ],
      }),
    );
    const result = await new InventoryService().getStock([7, 99]);
    expect(String(fetchMock.mock.calls[0][0])).toBe('http://inventory.test/api/parts/stock?ids=7%2C99');
    expect(result.parts).toEqual([
      { partId: 7, found: true, currentStock: 12, unit: 'pcs', locations: [{ locationName: 'WH-A', storageDetail: 'Shelf 3', quantity: 8 }] },
      { partId: 99, found: false },
    ]);
  });

  it.each([
    ['a non-2xx response', () => fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) })],
    ['a network error', () => fetchMock.mockRejectedValue(new Error('timeout'))],
  ])('reports unavailable on %s', async (_name, arrange) => {
    arrange();
    expect(await new InventoryService().searchParts('x', 20)).toEqual({ available: false, parts: [] });
    expect(await new InventoryService().getStock([1])).toEqual({ available: false, parts: [] });
  });

  it('reports unavailable without calling Inventory when the key is not configured', async () => {
    delete process.env.INVENTORY_API_KEY;
    expect(await new InventoryService().searchParts('x', 20)).toEqual({ available: false, parts: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('PartsController', () => {
  const build = () => {
    const inventory: any = {
      searchParts: jest.fn().mockResolvedValue({ available: true, parts: [] }),
      getStock: jest.fn().mockResolvedValue({ available: true, parts: [] }),
    };
    return { controller: new PartsController(inventory), inventory };
  };

  it.each(['admin', 'manager', 'engineer'])('lets %s search', async (baseRole) => {
    const { controller, inventory } = build();
    await controller.search(' brg ', '5', { baseRole });
    expect(inventory.searchParts).toHaveBeenCalledWith('brg', 5);
  });

  it('forbids technician search', async () => {
    const { controller, inventory } = build();
    await expect(controller.search('brg', '5', { baseRole: 'technician' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(inventory.searchParts).not.toHaveBeenCalled();
  });

  it('clamps the search limit and skips Inventory for a blank query', async () => {
    const { controller, inventory } = build();
    await controller.search('brg', '9999', { baseRole: 'engineer' });
    expect(inventory.searchParts).toHaveBeenLastCalledWith('brg', 50);
    expect(await controller.search('  ', '5', { baseRole: 'engineer' })).toEqual({ available: true, parts: [] });
    expect(inventory.searchParts).toHaveBeenCalledTimes(1);
  });

  it('lets any role read stock and de-duplicates ids', async () => {
    const { controller, inventory } = build();
    await controller.stock('3, 5,3');
    expect(inventory.getStock).toHaveBeenCalledWith([3, 5]);
  });

  it.each([undefined, '', 'a,b', '1,-2', '99999999999', Array.from({ length: 101 }, (_, i) => i + 1).join(',')])(
    'rejects invalid ids %s',
    async (ids) => {
      const { controller } = build();
      await expect(controller.stock(ids as any)).rejects.toBeInstanceOf(BadRequestException);
    },
  );
});
