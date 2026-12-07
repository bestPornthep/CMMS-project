import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { Asset, CycleCounter, CycleEventRow, CycleResetRow, User } from '../../core/models/pm.model';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { environment } from '../../../environments/environment';

type ModalKind = 'form' | 'reset' | 'add' | 'log' | 'key' | 'history' | 'delete';

@Component({
  selector: 'app-cycle-alerts',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './cycle-alerts.component.html',
  styleUrl: './cycle-alerts.component.scss'
})
export class CycleAlertsComponent {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  counters = signal<CycleCounter[]>([]);
  assets = signal<Asset[]>([]);
  searchQuery = signal('');
  saving = signal(false);

  modal = signal<ModalKind | null>(null);
  target = signal<CycleCounter | null>(null);
  apiKey = signal('');
  history = signal<{ events: CycleEventRow[]; resets: CycleResetRow[] }>({ events: [], resets: [] });
  logPreview = signal<{ matches: number; cycles: number; alreadyImported: boolean } | null>(null);

  user = this.auth.currentUser;
  isTechnician = computed(() => this.user()?.baseRole === 'technician');
  canAssignOwner = computed(() => ['admin', 'manager'].includes(this.user()?.baseRole ?? ''));
  ownerChoices = computed<User[]>(() => this.auth.getAllUsers().filter(u => u.baseRole !== 'technician' && u.isActive !== false));
  manageableAssets = computed(() => this.assets().filter(a => this.canManageAsset(a.id)));

  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase();
    if (!q) return this.counters();
    return this.counters().filter(c =>
      c.assetId.toLowerCase().includes(q) || c.partName.toLowerCase().includes(q) || c.ownerId.toLowerCase().includes(q));
  });

  formAssetId = '';
  formPartName = '';
  formUnit = 'cycles';
  formLimit: number | null = null;
  formPercent = 90;
  formOwnerId = '';
  formKeyword = '';
  formPerMatch = 1;
  addCyclesValue: number | null = null;
  note = '';
  logFileName = '';
  private logContent = '';

  constructor() {
    this.load();
    this.api.getAssets().then(a => this.assets.set(a)).catch(() => undefined);
  }

  private load() {
    this.api.getCycleCounters()
      .then(list => this.counters.set(list))
      .catch(() => this.toast.error('Failed to load cycle alerts. Please refresh the page.'));
  }

  private canManageAsset(assetId: string): boolean {
    const u = this.user();
    if (!u) return false;
    if (u.baseRole === 'admin' || u.baseRole === 'manager') return true;
    if (u.baseRole !== 'engineer') return false;
    const asset = this.assets().find(a => a.id === assetId);
    const owned = u.ownedProducts ?? [];
    return !!asset && (owned.includes('*') || owned.includes(asset.location));
  }

  canManage(c: CycleCounter) {
    return this.canManageAsset(c.assetId);
  }

  barClass(c: CycleCounter) {
    if (c.percent >= 100) return 'bar-error';
    if (c.percent >= c.alertPercent) return 'bar-warn';
    return 'bar-ok';
  }

  daysLeftLabel(c: CycleCounter) {
    if (c.estimatedDaysLeft === null) return '—';
    if (c.estimatedDaysLeft === 0) return '0';
    return `~${c.estimatedDaysLeft}`;
  }

  apiUrl(c: CycleCounter) {
    return `${environment.apiUrl}/api/v1/cycle-counters/${c.id}/events`;
  }

  curlExample(c: CycleCounter) {
    return `curl -X POST ${this.apiUrl(c)} -H "X-Api-Key: ${this.apiKey()}" -H "Content-Type: application/json" -d "{\\"cycles\\": 1}"`;
  }

  updateSearch(event: Event) {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  open(kind: ModalKind, c: CycleCounter | null = null) {
    this.target.set(c);
    this.note = '';
    this.addCyclesValue = null;
    this.logPreview.set(null);
    this.logFileName = '';
    this.logContent = '';
    this.modal.set(kind);
  }

  close() {
    this.modal.set(null);
  }

  openForm(c: CycleCounter | null) {
    this.open('form', c);
    this.formAssetId = c?.assetId ?? '';
    this.formPartName = c?.partName ?? '';
    this.formUnit = c?.unit ?? 'cycles';
    this.formLimit = c?.limitCycles ?? null;
    this.formPercent = c?.alertPercent ?? 90;
    this.formOwnerId = c?.ownerId ?? this.user()?.employeeId ?? '';
    this.formKeyword = c?.logKeyword ?? '';
    this.formPerMatch = c?.logCyclesPerMatch ?? 1;
  }

  async openHistory(c: CycleCounter) {
    this.open('history', c);
    this.history.set({ events: [], resets: [] });
    try {
      this.history.set(await this.api.getCycleHistory(c.id));
    } catch {
      this.toast.error('Failed to load history.');
    }
  }

  private fail(err: any, fallback: string) {
    this.toast.error(err?.error?.message || fallback);
  }

  async submitForm() {
    const existing = this.target();
    if (!existing && !this.formAssetId) return this.toast.error('Please select a machine.');
    if (!this.formPartName.trim()) return this.toast.error('Part name is required.');
    if (!this.formLimit || this.formLimit <= 0) return this.toast.error('Cycle limit must be greater than 0.');

    const body = {
      partName: this.formPartName.trim(),
      unit: this.formUnit.trim() || 'cycles',
      limitCycles: this.formLimit,
      alertPercent: this.formPercent,
      logKeyword: this.formKeyword.trim(),
      logCyclesPerMatch: this.formPerMatch,
      ...(this.canAssignOwner() && this.formOwnerId ? { ownerId: this.formOwnerId } : {}),
    };
    this.saving.set(true);
    try {
      if (existing) {
        await this.api.updateCycleCounter(existing.id, body);
        this.toast.success('Cycle alert updated.');
        this.close();
      } else {
        const created = await this.api.createCycleCounter({ ...body, assetId: this.formAssetId });
        this.toast.success('Cycle alert created.');
        this.target.set(created);
        this.apiKey.set(created.apiKey);
        this.modal.set('key');
      }
      this.load();
    } catch (err) {
      this.fail(err, 'Failed to save cycle alert.');
    } finally {
      this.saving.set(false);
    }
  }

  async confirmReset() {
    const c = this.target();
    if (!c) return;
    await this.run(() => this.api.resetCycleCounter(c.id, this.note.trim() || undefined), 'Counter reset.', 'Failed to reset counter.');
  }

  async confirmAdd() {
    const c = this.target();
    if (!c) return;
    const n = Number(this.addCyclesValue);
    if (!Number.isInteger(n) || n === 0) return this.toast.error('Enter a whole number of cycles (not 0).');
    await this.run(() => this.api.addCycles(c.id, n, this.note.trim() || undefined), 'Cycles added.', 'Failed to add cycles.');
  }

  async confirmDelete() {
    const c = this.target();
    if (!c) return;
    await this.run(() => this.api.deleteCycleCounter(c.id), 'Cycle alert deleted.', 'Failed to delete cycle alert.');
  }

  async regenerateKey(c: CycleCounter) {
    this.saving.set(true);
    try {
      const res = await this.api.regenerateCycleKey(c.id);
      this.target.set(c);
      this.apiKey.set(res.apiKey);
      this.modal.set('key');
    } catch (err) {
      this.fail(err, 'Failed to regenerate key.');
    } finally {
      this.saving.set(false);
    }
  }

  async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast.success('Copied.');
    } catch {
      this.toast.error('Copy failed. Select the text and copy it manually.');
    }
  }

  async onLogFile(event: Event) {
    const c = this.target();
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!c || !file) return;
    this.logFileName = file.name;
    this.logContent = await file.text();
    this.logPreview.set(null);
    try {
      this.logPreview.set(await this.api.previewCycleLog(c.id, file.name, this.logContent));
    } catch (err) {
      this.fail(err, 'Could not read this log file.');
    }
  }

  async confirmLog() {
    const c = this.target();
    if (!c) return;
    await this.run(() => this.api.confirmCycleLog(c.id, this.logFileName, this.logContent), 'Log imported.', 'Failed to import log.');
  }

  private async run(action: () => Promise<unknown>, ok: string, fallback: string) {
    this.saving.set(true);
    try {
      await action();
      this.toast.success(ok);
      this.close();
      this.load();
    } catch (err) {
      this.fail(err, fallback);
    } finally {
      this.saving.set(false);
    }
  }
}
