/**
 * MUT-2043 (epic MUT-2041, ADR-630): the Home thresholds the portal's Home and the phone's business Home share. The
 * server is the authority (`server/src/home/rules.ts`, pure TS with no imports); the portal reads it from here.
 */
export { DUE_SOON_DAYS, OVERDUE_SHOWN, PERIOD_CLOSING_DAYS, PERIOD_CONFIRMED_SHOWN_DAYS, monthNotClosed, nextMonth, pickHomePeriod, type HomePeriodFacts } from '../../server/src/home/rules';
