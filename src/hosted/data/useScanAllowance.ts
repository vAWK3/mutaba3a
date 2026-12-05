import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { limitFromUsage, type PlanLimit } from './planUsage';
import { useStarterUsage } from './useStarterUsage';
import { giftBeforeTyping, useAcceptGift, usePlanUsage } from './usePlanUsage';

/**
 * The month's scans, wherever files are read (MUT-731, MUT-733): the receipts library (MUT-260) and the invoice inbox
 * (MUT-509). Before any request, Starter at its cap is refused with the plan notice and a paid plan's open gift holds the
 * files until Continue; a refusal the server answers shows the same notice. `T` is what the gift holds: files for the
 * receipts, files or finished uploads for the inbox. Extracted from useReceiptFiles, whose rules it keeps.
 */
export function useScanAllowance<T>(profileId: string) {
  const starter = useStarterUsage();
  const paid = usePlanUsage();
  const acceptGift = useAcceptGift(profileId);
  const navigate = useNavigate();
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);
  const [held, setHeld] = useState<T[]>([]);

  /**
   * Whether these may go up now. False (and the notice shown) on Starter at its cap, or with the gift open: then the
   * gift holds them. `giftTaken`: Continue was just recorded and the usage this render holds still says it is open.
   */
  const admit = (items: T[], giftTaken = false): boolean => {
    if (starter.usage && starter.billing && starter.usage.scans.level === 'at_cap') {
      setPlanLimit(limitFromUsage(starter.usage, 'scans', starter.billing));
      return false;
    }
    const gift = giftTaken ? null : giftBeforeTyping(paid.usage, 'scans');
    if (gift) {
      setHeld(items);
      setPlanLimit(gift);
      return false;
    }
    return true;
  };

  /** The server refused for the plan: show its notice; with the gift, hold what it refused until Continue. */
  const refuse = (limit: PlanLimit, refused: T[]) => {
    setPlanLimit(limit);
    if (limit.gift) setHeld(refused);
  };

  /** Continue on the gift: record it, then hand the held items back to go up again. */
  const continueWithGift = (again: (items: T[]) => void) =>
    acceptGift.mutate('scans', {
      onSuccess: () => {
        const items = held;
        setHeld([]);
        setPlanLimit(null);
        if (items.length > 0) again(items);
      },
    });

  /** A scan's refusal offers a new expense by hand, so nothing is lost. */
  const byHand = () => {
    setPlanLimit(null);
    void navigate({ to: `/p/${profileId}/expenses`, search: { newExpense: '1' } } as never);
  };

  return { planLimit, admit, refuse, continueWithGift, byHand, dismiss: () => setPlanLimit(null), acceptingGift: acceptGift.isPending };
}
