import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProductsController } from './products.controller';

describe('ProductsController.create role gate', () => {
  const build = () => {
    const tx = {
      product: { create: jest.fn().mockResolvedValue({ id: 'P1', name: 'N' }) },
      userOwnedProduct: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      product: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const cmms: any = { logAction: jest.fn().mockResolvedValue(undefined) };
    return { controller: new ProductsController(prisma, cmms), tx, cmms };
  };

  it.each(['admin', 'manager', 'engineer'])('allows %s and grants ownership', async (baseRole) => {
    const { controller, tx, cmms } = build();
    await controller.create({ id: 'P1', name: 'N' }, { baseRole, employeeId: 'E1', name: 'Eve' });
    expect(tx.userOwnedProduct.create).toHaveBeenCalledWith({
      data: { employeeId: 'E1', productId: 'P1' },
    });
    expect(cmms.logAction).toHaveBeenCalledWith(
      'Created customer P1', { id: 'E1', name: 'Eve' }, { id: 'P1', name: 'N', isUser: false }, 'P1', 'data', 'All', [],
    );
  });

  it('rejects technician', async () => {
    const { controller } = build();
    await expect(
      controller.create({ id: 'P1', name: 'N' }, { baseRole: 'technician', employeeId: 'T1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ProductsController update/remove (admin only)', () => {
  const admin = { baseRole: 'admin', employeeId: 'A1', name: 'Ada' };
  const build = (usage = { asset: 0, pmTask: 0, pmSchedule: 0, delegation: 0 }, exists = true) => {
    const prisma: any = {
      product: {
        findUnique: jest.fn().mockResolvedValue(exists ? { id: 'P1', name: 'Old' } : null),
        update: jest.fn().mockResolvedValue({ id: 'P1', name: 'New' }),
        delete: jest.fn().mockResolvedValue({}),
      },
      asset: { count: jest.fn().mockResolvedValue(usage.asset) },
      pmTask: { count: jest.fn().mockResolvedValue(usage.pmTask) },
      pmSchedule: { count: jest.fn().mockResolvedValue(usage.pmSchedule) },
      delegation: { count: jest.fn().mockResolvedValue(usage.delegation) },
      userOwnedProduct: { deleteMany: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
    };
    const cmms: any = { logAction: jest.fn().mockResolvedValue(undefined) };
    return { controller: new ProductsController(prisma, cmms), prisma, cmms };
  };

  it.each(['manager', 'engineer', 'technician'])('forbids %s on update and remove', async (baseRole) => {
    const { controller, prisma, cmms } = build();
    await expect(controller.update('P1', { name: 'X' }, { baseRole })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.remove('P1', { baseRole })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.product.delete).not.toHaveBeenCalled();
    expect(cmms.logAction).not.toHaveBeenCalled();
  });

  it('renames a customer with a trimmed name and audits the change', async () => {
    const { controller, prisma, cmms } = build();
    await controller.update('P1', { name: '  New  ' }, admin);
    expect(prisma.product.update).toHaveBeenCalledWith({ where: { id: 'P1' }, data: { name: 'New' } });
    expect(cmms.logAction).toHaveBeenCalledWith(
      'Renamed customer P1', { id: 'A1', name: 'Ada' }, { id: 'P1', name: 'New', isUser: false }, 'P1', 'data', 'All',
      ['Name: "Old" → "New"'],
    );
  });

  it('does not audit a rename that changes nothing', async () => {
    const { controller, cmms } = build();
    await controller.update('P1', { name: 'Old' }, admin);
    expect(cmms.logAction).not.toHaveBeenCalled();
  });

  it('rejects a blank name and an unknown customer on update', async () => {
    await expect(build().controller.update('P1', { name: '   ' }, admin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(build(undefined, false).controller.update('P1', { name: 'X' }, admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes an unused customer and its ownership rows, and audits it', async () => {
    const { controller, prisma, cmms } = build();
    await expect(controller.remove('P1', admin)).resolves.toEqual({ success: true });
    expect(prisma.userOwnedProduct.deleteMany).toHaveBeenCalledWith({ where: { productId: 'P1' } });
    expect(prisma.product.delete).toHaveBeenCalledWith({ where: { id: 'P1' } });
    expect(cmms.logAction).toHaveBeenCalledWith(
      'Deleted customer P1', { id: 'A1', name: 'Ada' }, { id: 'P1', name: 'Old', isUser: false }, 'P1', 'data', 'All', [],
    );
  });

  it.each(['asset', 'pmTask', 'pmSchedule', 'delegation'] as const)('refuses delete when used by %s', async (key) => {
    const { controller, prisma, cmms } = build({ asset: 0, pmTask: 0, pmSchedule: 0, delegation: 0, [key]: 1 });
    await expect(controller.remove('P1', admin)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.product.delete).not.toHaveBeenCalled();
    expect(cmms.logAction).not.toHaveBeenCalled();
  });

  it('returns 404 when deleting an unknown customer', async () => {
    await expect(build(undefined, false).controller.remove('P1', admin)).rejects.toBeInstanceOf(NotFoundException);
  });
});
