import { Injectable, Logger } from '@nestjs/common';
import { computePartUsage, PartUsage } from './parts.util';

export interface InventoryPart {
  partId: number;
  partNumber: string;
  description: string;
  unit: string | null;
  currentStock: number;
}

export interface InventoryPartStock {
  partId: number;
  found: boolean;
  currentStock?: number;
  unit?: string | null;
  locations?: { locationName: string | null; storageDetail: string | null; quantity: number }[];
}

// `available: false` means Inventory could not be reached or is not configured; callers keep working without it.
export interface InventoryResult<T> {
  available: boolean;
  parts: T[];
}

// Read-only client for the Inventory system (X-API-Key, server-to-server).
@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  private async get(path: string, params: Record<string, string>): Promise<any | null> {
    const baseUrl = (process.env.INVENTORY_BASE_URL ?? '').trim().replace(/\/+$/, '');
    const apiKey = (process.env.INVENTORY_API_KEY ?? '').trim();
    if (!baseUrl || !apiKey) {
      this.logger.warn('INVENTORY_BASE_URL or INVENTORY_API_KEY is not set; Inventory is unavailable');
      return null;
    }
    const timeoutMs = Number(process.env.INVENTORY_TIMEOUT_MS) || 5000;
    try {
      const url = new URL(`${baseUrl}${path}`);
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
      const res = await fetch(url, {
        headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        this.logger.warn(`Inventory ${path} responded ${res.status}`);
        return null;
      }
      return await res.json();
    } catch (err) {
      this.logger.warn(`Inventory ${path} failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  async searchParts(query: string, limit: number): Promise<InventoryResult<InventoryPart>> {
    const body = await this.get('/parts', { search: query, limit: String(limit) });
    if (!body || !Array.isArray(body.parts)) return { available: false, parts: [] };
    return {
      available: true,
      parts: body.parts.map((p: any) => ({
        partId: p.part_id,
        partNumber: String(p.part_number ?? '').trim(),
        description: String(p.description ?? '').trim(),
        unit: p.unit ?? null,
        currentStock: p.current_stock ?? 0,
      })),
    };
  }

  // Parts issued (minus returned) in Inventory against one PM task id, matched on the transaction reference_number.
  async getPartUsage(taskId: string): Promise<InventoryResult<PartUsage>> {
    const body = await this.get('/transactions', { reference_number: taskId, limit: '500' });
    if (!Array.isArray(body)) return { available: false, parts: [] };
    return { available: true, parts: computePartUsage(body) };
  }

  async getStock(ids: number[]): Promise<InventoryResult<InventoryPartStock>> {
    const body = await this.get('/parts/stock', { ids: ids.join(',') });
    if (!body || !Array.isArray(body.parts)) return { available: false, parts: [] };
    return {
      available: true,
      parts: body.parts.map((p: any): InventoryPartStock => {
        if (!p.found) return { partId: p.part_id, found: false };
        return {
          partId: p.part_id,
          found: true,
          currentStock: p.current_stock ?? 0,
          unit: p.unit ?? null,
          locations: (p.locations ?? []).map((l: any) => ({
            locationName: l.location_name ?? null,
            storageDetail: l.storage_detail ?? null,
            quantity: l.quantity ?? 0,
          })),
        };
      }),
    };
  }
}
