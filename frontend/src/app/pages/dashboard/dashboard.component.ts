import { Component, OnInit, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PmStore } from '../../core/services/pm-store.service';
import { PMTask } from '../../core/models/pm.model';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { TranslationService } from '../../core/services/translation.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslatePipe],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit {
  private pmStore = inject(PmStore);
  private authService = inject(AuthService);
  public translationService = inject(TranslationService);
  
  tasks = computed(() => {
    const user = this.authService.currentUser();
    const allTasks = this.pmStore.pmTasks();
    if (!user) return [];
    
    if (user.baseRole === 'admin' || user.baseRole === 'manager') {
      return this.dedupeSeriesActionable(allTasks);
    }
    
    if (user.baseRole === 'engineer') {
      return this.dedupeSeriesActionable(allTasks.filter(t => t.department === user.department));
    }
    
    if (user.baseRole === 'technician') {
      const myTasks = allTasks.filter(t => t.assignedTo === user.employeeId);
      return this.dedupeSeriesActionable(myTasks);
    }
    
    return [];
  });

  // Assigning a recurring series pre-assigns every not-yet-due occurrence too (see
  // pm-task.service.ts assignTaskToTechnician), so future months already carry an assignedTo/
  // exist in the list well before they're due. Collapse those down to one representative
  // per series — same rule as pm-record's actionable list — so KPIs (for every role, not
  // just technician) don't count months that haven't happened yet. Completed/history tasks
  // (Done, Pending Approval) are real distinct work orders and are left untouched.
  private dedupeSeriesActionable(tasks: PMTask[]): PMTask[] {
    const actionable = tasks.filter(t => t.status === 'Pending' || t.status === 'In Progress' || t.status === 'Overdue');
    const history = tasks.filter(t => t.status !== 'Pending' && t.status !== 'In Progress' && t.status !== 'Overdue');

    actionable.sort((a, b) => new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime());
    const seenSeries = new Set<string>();
    const dedupedActionable: PMTask[] = [];
    for (const task of actionable) {
      const seriesMatch = task.description?.match(/\[SeriesID:\s*([^\]]+)\]/);
      if (seriesMatch) {
        const seriesId = seriesMatch[1];
        if (seenSeries.has(seriesId)) continue;
        seenSeries.add(seriesId);
      }
      dedupedActionable.push(task);
    }

    return [...dedupedActionable, ...history];
  }
  
  // Computed KPI Metrics from actual live data
  totalWorkOrders = computed(() => this.tasks().length);
  
  pendingActions = computed(() => {
    return this.tasks().filter(t => t.status === 'Pending' || t.status === 'In Progress').length;
  });
  
  overdueActions = computed(() => {
    return this.tasks().filter(t => t.status === 'Overdue').length;
  });
  
  pmCompliance = computed(() => {
    const all = this.tasks().length;
    if (all === 0) return 0;
    const completed = this.tasks().filter(t => t.status === 'Done').length;
    return Math.round((completed / all) * 100);
  });
  
  assignedTasks = computed(() => {
    // M5 fix: only count In Progress, not all tasks that ever had assignedTo set
    return this.tasks().filter(t => t.status === 'In Progress').length;
  });

  // Recent activity stream (last 5 done or assigned)
  recentActivity = computed(() => {
    return [...this.tasks()]
      .filter(t => t.createdAt)
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())
      .slice(0, 5);
  });


  // Critical Work Orders (Top 4 most urgent/overdue)
  criticalWorkOrders = computed(() => {
    return [...this.tasks()]
      .filter(t => t.status === 'Overdue' || t.status === 'Pending')
      .sort((a, b) => new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime())
      .slice(0, 4);
  });

  // PM tasks completed per day over the last 7 days, from real completedAt timestamps
  chartData = computed(() => {
    const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const counts = new Map<string, number>();
    for (const t of this.tasks()) {
      if (t.status !== 'Done' || !t.completedAt) continue;
      const k = dayKey(new Date(t.completedAt));
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }

    const today = new Date();
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - i));
      return { label: d.toLocaleDateString('en-US', { weekday: 'short' }), count: counts.get(dayKey(d)) ?? 0 };
    });
    const max = Math.max(1, ...days.map(d => d.count));
    return days.map(d => ({ ...d, pct: `${(d.count / max) * 100}%` }));
  });

  chartTotal = computed(() => this.chartData().reduce((sum, d) => sum + d.count, 0));

  ngOnInit() {
    setTimeout(() => {
      document.querySelectorAll('[data-enter]').forEach((el: any, i) => {
        el.style.animationDelay = `${i * 60}ms`;
        el.classList.add('anim-enter');
      });
    }, 50);
  }

  getRelativeTime(dateInput: Date | undefined): string {
    if (!dateInput) return '';
    const date = new Date(dateInput);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const hours = Math.floor(diffMins / 60);
    if (hours < 24) return hours === 1 ? '1 hr ago' : `${hours} hrs ago`;
    return `${Math.floor(hours/24)} days ago`;
  }
}
