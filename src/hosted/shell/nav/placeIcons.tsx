import type { ComponentType } from 'react';
import {
  BooksCheckIcon, BriefcaseIcon, CalendarIcon, ChequeIcon, ClientBooksIcon, ConvertIcon, EmployeesIcon, ExpenseIcon, GoalIcon, HomeIcon, InboxIcon, IncomeIcon,
  InsightsIcon, MatterIcon, MessagesIcon, NeedsReviewIcon, PeopleIcon, StatementIcon, TripIcon,
} from '../../../components/icons/generated';
import type { IconProps } from '../../../components/icons/generated/types';
import { BudgetGlyph, FeesGlyph, GeneralLedgerGlyph, MissingGlyph, QuoteGlyph, TruckGlyph } from '../../components/DirectionalIcons';
import type { PlaceIcon } from '../places';

/** The generated icon of each place (`places.ts` names them, so it stays free of components). */
export const PLACE_ICONS: Record<PlaceIcon, ComponentType<IconProps>> = {
  home: HomeIcon,
  inbox: InboxIcon,
  missing: MissingGlyph,
  income: IncomeIcon,
  quote: QuoteGlyph,
  cheque: ChequeIcon,
  expense: ExpenseIcon,
  statement: StatementIcon,
  convert: ConvertIcon,
  people: PeopleIcon,
  truck: TruckGlyph,
  goal: GoalIcon,
  calendar: CalendarIcon,
  insights: InsightsIcon,
  ledger: GeneralLedgerGlyph,
  budget: BudgetGlyph,
  matter: MatterIcon,
  trip: TripIcon,
  briefcase: BriefcaseIcon,
  needsReview: NeedsReviewIcon,
  clientBooks: ClientBooksIcon,
  messages: MessagesIcon,
  fees: FeesGlyph,
  employees: EmployeesIcon,
  books: BooksCheckIcon,
};
