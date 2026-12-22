import { trackPortal } from './portalAnalytics';
import type { CollectionLevel, CollectionStage } from '../api/client';

/** MUT-2324 (contract 2.228.0, epic MUT-2321): the portal's Collections events. Closed lists only (docs/analytics/events.json). */
export function trackTodoRowOpened(stage: CollectionStage): void {
  void trackPortal('collection_todo_row_opened', { stage });
}

export function trackChaseCardOpened(from: 'todo' | 'to_collect' | 'customer_page'): void {
  void trackPortal('collection_chase_card_opened', { from });
}

export function trackStartTapped(from: 'late_row' | 'to_collect' | 'card', stepDue: boolean): void {
  void trackPortal('collection_start_tapped', { from, step_due: stepDue });
}

export function trackLevelTapped(level: CollectionLevel): void {
  void trackPortal('collection_level_tapped', { level: level.toLowerCase() });
}
