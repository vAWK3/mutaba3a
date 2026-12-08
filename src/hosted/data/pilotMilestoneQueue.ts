import { create } from 'zustand';
import type { PilotFirst } from './pilot';

/**
 * Pilot milestones (plan S5): the firsts reached and not yet celebrated. Ephemeral, like the saved flash: a reload never
 * replays a celebration (the memory in pilot.ts says it happened). Its own file so the moments arbiter (MUT-1226) can ask
 * "is one waiting?" without importing the card.
 */
interface MilestoneQueue {
  queue: PilotFirst[];
  reach: (firsts: PilotFirst[]) => void;
  dismiss: () => void;
}

export const usePilotMilestones = create<MilestoneQueue>((set) => ({
  queue: [],
  reach: (firsts) => set((s) => ({ queue: [...s.queue, ...firsts.filter((f) => !s.queue.includes(f))] })),
  dismiss: () => set((s) => ({ queue: s.queue.slice(1) })),
}));
