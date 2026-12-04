import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { Product } from '../../core/models/pm.model';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-customer-config',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './customer-config.component.html',
  styleUrl: './customer-config.component.scss'
})
export class CustomerConfigComponent {
  private api = inject(ApiService);
  private authService = inject(AuthService);
  private toast = inject(ToastService);

  customers = signal<Product[]>([]);
  searchQuery = signal('');
  saving = signal(false);
  modalOpen = signal(false);
  editingId = signal<string | null>(null);
  isEditing = computed(() => this.editingId() !== null);
  deleteTarget = signal<Product | null>(null);

  filteredCustomers = computed(() => {
    const q = this.searchQuery().toLowerCase();
    if (!q) return this.customers();
    return this.customers().filter(c =>
      c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    );
  });

  formId = '';
  formName = '';

  constructor() {
    this.loadCustomers();
  }

  private loadCustomers() {
    this.api.getProducts()
      .then(list => this.customers.set(list))
      .catch(() => this.toast.error('Failed to load customers. Please refresh the page.'));
  }

  updateSearch(event: Event) {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  openCreateModal() {
    this.editingId.set(null);
    this.formId = '';
    this.formName = '';
    this.modalOpen.set(true);
  }

  openEditModal(c: Product) {
    this.editingId.set(c.id);
    this.formId = c.id;
    this.formName = c.name;
    this.modalOpen.set(true);
  }

  closeModal() {
    this.modalOpen.set(false);
  }

  async submit() {
    const id = this.formId.trim();
    const name = this.formName.trim();
    if (!this.isEditing() && !id) {
      this.toast.error('Customer ID is required.');
      return;
    }
    if (!name) {
      this.toast.error('Customer name is required.');
      return;
    }

    this.saving.set(true);
    try {
      if (this.isEditing()) {
        await this.api.updateProduct(this.editingId()!, { name });
        this.toast.success('Customer updated successfully.');
      } else {
        await this.api.createProduct({ id, name });
        this.toast.success('Customer created successfully.');
      }
      this.loadCustomers();
      void this.authService.refreshProducts();
      this.modalOpen.set(false);
    } catch (err: any) {
      this.toast.error(err?.error?.message || 'Failed to save customer. Please try again.');
    } finally {
      this.saving.set(false);
    }
  }

  askDelete(c: Product) {
    this.deleteTarget.set(c);
  }

  cancelDelete() {
    this.deleteTarget.set(null);
  }

  async confirmDelete() {
    const target = this.deleteTarget();
    if (!target) return;
    this.saving.set(true);
    try {
      await this.api.deleteProduct(target.id);
      this.toast.success('Customer deleted.');
      this.loadCustomers();
      void this.authService.refreshProducts();
    } catch (err: any) {
      this.toast.error(err?.error?.message || 'Failed to delete customer. Please try again.');
    } finally {
      this.deleteTarget.set(null);
      this.saving.set(false);
    }
  }
}
