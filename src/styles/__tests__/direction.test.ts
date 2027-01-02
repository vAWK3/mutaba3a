// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

/**
 * MUT-109 (TD-048, direction half; brief .claude/designs/mut-109-rtl-direction.md).
 * Direction comes from <html dir> (I18nProvider) and the dir attribute only. A
 * :lang() rule that sets `direction` matches every element and beats the dir
 * attribute, which is how every dir="ltr" came to be ignored in Arabic.
 *
 * jsdom runs no cascade, so how each site renders is proved in a browser
 * (qa/specs/web/direction.spec.ts, qa/specs/portal/direction.spec.ts); this file
 * holds the source to the classification those specs check.
 */

const SRC = join(process.cwd(), 'src');

function sourceFiles(extension: string): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .filter((file) => file.endsWith(extension) && !file.includes('__tests__') && !/\.test\.[tj]sx?$/.test(file))
    .map((file) => `src/${file.split('\\').join('/')}`);
}

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

type Kind = 'ltr' | 'rtl' | 'auto';

/**
 * Every dir attribute in the app, by file. A new one fails this test until it is
 * classified here; see the brief's §3.2 for each site's reason.
 */
const DIR_SITES: Record<string, Partial<Record<Kind, number>>> = {
  'src/hosted/components/asked/AskedDrawer.tsx': { ltr: 2 }, // MUT-2690: the masked email address and the emailed code (B)
  'src/hosted/components/asked/DocumentParts.tsx': { ltr: 1 }, // MUT-2690: the chosen files' names (B)
  'src/hosted/components/AlsoUseCurrencies.tsx': { ltr: 1 }, // MUT-2773: a currency's code (B)
  'src/hosted/components/BillingAddressFields.tsx': { auto: 2, ltr: 1 }, // MUT-2420: the typed name and address, and the account's name (D); the postal code and tax number (B)
  // MUT-2420: the portal outside Israel, classified in MUT-2740
  'src/hosted/components/OwnTaxFields.tsx': { auto: 1, ltr: 1 }, // the tax's typed name (D); its rate (B)
  'src/hosted/pages/invoicing/CoreDetailsStep.tsx': { auto: 3, ltr: 4 }, // legal name, address and city (D); tax number, phone, email and website (B)
  'src/hosted/pages/client-books/requests/AskDocumentsDrawer.tsx': { auto: 7, ltr: 1 }, // MUT-1850: names, document names and typed text (D); the email (B)
  'src/hosted/pages/client-books/requests/LinkAndCode.tsx': { ltr: 2 }, // MUT-1850: the link and the code (B)
  'src/hosted/pages/client-books/requests/RequestDrawer.tsx': { auto: 7 }, // MUT-1850: names, the client's note and typed reasons (D)
  'src/hosted/pages/client-books/requests/RequestsTab.tsx': { auto: 1 }, // MUT-1850: a document's name (D)
  // MUT-2445: the portal's new pages, each checked by eye 2026-12-24. B: numbers, codes and phones; D: names and typed text
  'src/hosted/pages/business/BusinessPage.tsx': { auto: 1, ltr: 1 }, // MUT-2617: the business's name (D); a card's address or tax number (B)
  'src/hosted/pages/cheques/ChequeDrawer.tsx': { ltr: 2, auto: 1 }, // MUT-2541: the other side's name (D); the bank code and the account's last digits (B)
  'src/hosted/pages/cheques/ChequeLink.tsx': { ltr: 1 }, // MUT-2541: a cheque's number (B)
  'src/hosted/pages/cheques/ChequesPage.tsx': { ltr: 1, auto: 1 }, // MUT-2541: the other side's name (D); the number (B)
  'src/hosted/pages/client-books/messages/NewConversationDrawer.tsx': { auto: 2 }, // MUT-2553: a client's and its owner's name (D)
  'src/hosted/pages/conversions/ConversionsPlacePage.tsx': { ltr: 1 }, // MUT-2550: a rate (B)
  // MUT-2622: who the money came from and typed text (D); amounts and dates (B)
  'src/hosted/components/moneyIn/MoneyInDrawer.tsx': { auto: 1, ltr: 1 },
  'src/hosted/components/moneyIn/MoneyKindSection.tsx': { auto: 2 },
  'src/hosted/components/moneyIn/Questions.tsx': { auto: 1, ltr: 1 },
  'src/hosted/components/moneyIn/RegularItemDrawer.tsx': { auto: 1, ltr: 1 },
  'src/hosted/pages/income/IncomeListRows.tsx': { auto: 2 },
  'src/hosted/pages/income/MoneyInPage.tsx': { auto: 2 }, // MUT-2539: a row's name and its customer (D)
  'src/hosted/pages/quotes/QuoteRounds.tsx': { auto: 1 }, // MUT-2545: what the customer asked to change (D)
  'src/hosted/pages/quotes/QuotesPage.tsx': { ltr: 1, auto: 2 }, // MUT-2545: the customer and the quote's title (D); its number (B)
  'src/hosted/pages/statements/StatementRows.tsx': { auto: 2 }, // MUT-2550: a row's text and its record's name (D)
  'src/hosted/pages/suppliers/SuppliersPage.tsx': { auto: 2 }, // MUT-2549: a supplier's name and category (D)
  'src/hosted/pages/suppliers/AddSupplierDrawer.tsx': { ltr: 1, auto: 1 }, // MUT-2549: the name (D); registration number, phone and email (B)
  'src/hosted/pages/unassigned/PartyPanes.tsx': { ltr: 1, auto: 2 }, // MUT-2547: a customer's or supplier's name, listed and typed (D); tax number and phone (B)
  'src/hosted/pages/unassigned/UnassignedDrawer.tsx': { ltr: 1, auto: 2 }, // MUT-2547: who a file goes to (D); a number read from it (B)
  'src/hosted/pages/unassigned/UnassignedPage.tsx': { auto: 1 }, // MUT-2547: a file's name (D)
  'src/hosted/shell/search/PortalSearch.tsx': { ltr: 1, auto: 5 }, // MUT-2546: the search box and the names found (D); a record's number (B)
  // MUT-2334: sites added since the last re-baseline. ltr: numbers, codes, phones, emails and currency codes (B); auto: names and file names the person typed (D)
  'src/hosted/conversations/ThreadBubble.tsx': { auto: 1 }, // MUT-1564: a message's body (D)
  'src/hosted/inquiries/InquiryDrawer.tsx': { auto: 1 }, // MUT-2439: the record's party (D)
  'src/hosted/inquiries/RecordQuestionSection.tsx': { auto: 3 }, // MUT-1564 / MUT-2439: typed lines and a file name (D)
  'src/hosted/pages/client-books/IncomeQuestionPane.tsx': { auto: 1 }, // MUT-1564: the entry's title (D)
  'src/hosted/components/AddEntriesDrawer.tsx': { auto: 1 }, // MUT-1457: an entry's title (D)
  'src/hosted/pages/views/ClientOfficeMatters.tsx': { auto: 1 }, // MUT-2612: a matter's name (D)
  'src/hosted/pages/views/MattersPage.tsx': { auto: 3 }, // MUT-2612: a matter's and a customer's name, an entry's title (D)
  'src/hosted/pages/views/ClientProjects.tsx': { auto: 1 }, // MUT-1457: a project's name (D)
  'src/hosted/pages/views/ProjectPage.tsx': { auto: 1 }, // MUT-1457: a project's name (D)
  'src/hosted/pages/views/ProjectsList.tsx': { auto: 1 }, // MUT-1457: a project's name (D)
  'src/hosted/components/collections/ChaseCard.tsx': { auto: 2 }, // MUT-2324: an attached paper's file name
  'src/hosted/components/collections/ChasePanes.tsx': { auto: 1, ltr: 1 }, // MUT-2324 / MUT-2389: the chosen file's name; a document's number
  'src/hosted/components/collections/CollectionsNeeds.tsx': { auto: 1 }, // MUT-2324: the customer's name
  'src/hosted/components/issuing/CurrencyPill.tsx': { ltr: 2 }, // the currency's code and symbol
  'src/hosted/components/payMethods/PayMethodsPane.tsx': { ltr: 4 }, // phone, account tail, link
  'src/hosted/pages/brand/PageLayoutDrawer.tsx': { ltr: 1 }, // MUT-2107: a margin or size typed as a number
  'src/hosted/pages/auth/EmailFirstSignIn.tsx': { ltr: 2 }, // email and password inputs
  'src/hosted/pages/auth/SignupMarketingStep.tsx': { ltr: 1 }, // the account's email
  'src/hosted/pages/review/AgentExpenses.tsx': { auto: 1 }, // an expense's title
  'src/hosted/pages/statement-link/PayMethods.tsx': { ltr: 1 }, // the phone to pay to
  'src/hosted/session/AuthGate.tsx': { auto: 1 }, // the business's name in "removed from team"
  // B: text that reads left to right in any language
  // MUT-1443 / MUT-1800 / MUT-1827 / MUT-1478: cheques and supplier credits: numbers, bank codes and account tails read left to right (B); a counterparty's or vendor's name is text the person typed (D)
  'src/components/ui/EntityTypeahead.tsx': { ltr: 1 },
  'src/hosted/components/bills/BillCreditPane.tsx': { auto: 1, ltr: 1 },
  'src/hosted/components/cheques/ChequeLine.tsx': { ltr: 2 },
  'src/hosted/components/cheques/ChequePays.tsx': { auto: 1 },
  'src/hosted/components/cheques/ToClearList.tsx': { auto: 1, ltr: 3 },
  'src/hosted/components/cheques/ToConfirmGroup.tsx': { auto: 1, ltr: 1 },
  'src/hosted/components/cheques/WhatPaysSheet.tsx': { auto: 1 },
  'src/hosted/components/credits/CreditLineRow.tsx': { auto: 2 },
  'src/hosted/components/expenseForm/VendorSuggestionChips.tsx': { ltr: 1 }, // the suggested amount (B)
  'src/hosted/pages/review/CreditNotePanel.tsx': { auto: 1, ltr: 2 },
  'src/hosted/components/ReceiptRefileMenu.tsx': { auto: 1 }, // MUT-1328: the expense filter, text the person types (D)
  'src/hosted/components/ReceiptsTable.tsx': { auto: 1 }, // MUT-1334: the vendor or file name in a row, text the person typed (D)
  'src/hosted/pages/client-books/messages/CheckStep.tsx': { auto: 3 }, // MUT-982/983/984: names and message text the accountant or client typed (D)
  'src/hosted/pages/client-books/messages/LangTextarea.tsx': { ltr: 1, rtl: 1 }, // MUT-982/983/984: names and message text the accountant typed (D); LangTextarea: the language tab's direction
  'src/hosted/pages/client-books/messages/MessagePreview.tsx': { auto: 1 }, // MUT-982/983/984: names and message text the accountant or client typed (D)
  'src/hosted/pages/client-books/messages/SendFlow.tsx': { auto: 2, ltr: 1 }, // MUT-982/983/984: names and message text the accountant or client typed (D); MUT-1408: the client number before a name stays left to right
  'src/hosted/pages/client-books/messages/SendLists.tsx': { auto: 2 }, // MUT-982/983/984: names and message text the accountant or client typed (D)
  'src/hosted/pages/client-books/messages/TemplateEditor.tsx': { auto: 1 }, // MUT-982/983/984: names and message text the accountant or client typed (D)
  'src/hosted/pages/client-books/messages/TemplatesPanel.tsx': { auto: 3 }, // MUT-982/983/984: names and message text the accountant or client typed (D)
  'src/hosted/pages/members/VatSummaryPage.tsx': { auto: 2 }, // MUT-313: a client's or vendor's name on a row (D)
  'src/hosted/pages/settings/SettingsPanes.tsx': { ltr: 2 }, // MUT-762: the person's own phone on the Phone row; MUT-1577: the app version (B)
  'src/hosted/pages/settings/SettingsPage.tsx': { ltr: 1, auto: 1 }, // MUT-425: the account's email; the person's name (D)
  'src/hosted/pages/home/HomeInOut.tsx': { auto: 1 }, // MUT-657: a category's name (D)
  'src/hosted/pages/home/OverdueGroup.tsx': { auto: 1 }, // MUT-657: a client's name (D)
  'src/hosted/pages/home/you/YouHome.tsx': { auto: 2 }, // MUT-2455: a goal's name, twice (D)
  'src/hosted/pages/budget/BudgetBuilderDrawer.tsx': { auto: 2, ltr: 1 }, // MUT-1518: a category's or customer's name; an amount
  'src/hosted/pages/budget/BudgetLineDrawer.tsx': { ltr: 2 }, // MUT-1518: amounts
  'src/hosted/pages/budget/BudgetMonthView.tsx': { auto: 2 }, // MUT-1519: a line's name
  'src/hosted/pages/expenses/ExpenseCategoriesPage.tsx': { auto: 1 }, // MUT-1519: a category's name
  'src/hosted/pages/check/BooksCheck.tsx': { auto: 1 }, // MUT-1062: a vendor's name on a row, a side or a dismissed row; a client's name in the breadcrumb (D)
  'src/hosted/pages/check/BooksCheckPage.tsx': { auto: 1 }, // MUT-1062: a vendor's name on a row, a side or a dismissed row; a client's name in the breadcrumb (D)
  'src/hosted/pages/check/BooksCheckParts.tsx': { auto: 3 }, // MUT-1062: a vendor's name on a row, a side or a dismissed row; a client's name in the breadcrumb (D)
  'src/hosted/pages/check/ComparePane.tsx': { auto: 3 }, // MUT-2819: a side's note and supplier, and the supplier after saving (D)
  'src/hosted/pages/check/PairCard.tsx': { auto: 3 }, // MUT-1365: the other profile's name and the vendor's name on a pair's sides
  'src/hosted/pages/check/ReviewMatch.tsx': { auto: 1 }, // MUT-1054: the vendor's name on the kept file's expense
  'src/hosted/pages/check/SamePaymentCard.tsx': { auto: 2, ltr: 1 }, // MUT-2560: the client's name on each side; a document's number
  // MUT-562: the Client books desk, the accept-invite page and a share link's page (names, emails, months, PINs)
  'src/hosted/components/EntriesTable.tsx': { auto: 2 }, // an entry's title and category (D)
  'src/hosted/components/PinBoxes.tsx': { ltr: 1 }, // a PIN's digits run left to right in both languages (B)
  'src/hosted/pages/accountant-invite/AcceptInvitePage.tsx': { ltr: 3, auto: 1 }, // the invite's address (both cards), the password; the name (B, D)
  // MUT-768 (accountant channel): the customer's and business's names (D), the email address (B).
  'src/hosted/pages/client-books/AddCustomerDrawer.tsx': { auto: 3, ltr: 1 }, // the two name inputs and "Link sent to <email>" (D); the email input (B)
  'src/hosted/pages/client-books/CustomerDrawer.tsx': { auto: 3, ltr: 2 }, // business, owner and "Link sent to <email>" (D); the email shown and the new-email input (B)
  'src/hosted/pages/client-books/DeskTrial.tsx': { ltr: 2 }, // MUT-1353: the two Days inputs (Add client, Change length): digits typed left to right (B)
  'src/hosted/pages/client-books/FeeDrawer.tsx': { auto: 4, ltr: 3 }, // MUT-1730: client, customer and office names (D); the fee, the one-off amount and the date (B)
  'src/hosted/pages/client-books/FeesTab.tsx': { auto: 1, ltr: 3 }, // MUT-1730: the client name (D); the fee, next billing and owed cells (B)
  'src/hosted/pages/client-books/ManagerPicker.tsx': { auto: 1 }, // MUT-1549: a member's name (D)
  'src/hosted/pages/client-books/OfficeSetupDrawer.tsx': { auto: 1 }, // MUT-1551: a business's name (D)
  'src/hosted/pages/client-books/TakeCardPane.tsx': { auto: 1, ltr: 1 }, // the street and city, one shared input (D); the postal code (B)
  'src/hosted/pages/client-books/ClientBookBand.tsx': { auto: 3 }, // MUT-1728: the acting-for band's client and office names (D)
  'src/hosted/pages/client-books/ClientBookCustomers.tsx': { auto: 2, ltr: 1 }, // MUT-1777: the customer's name and email (D); the phone (B)
  'src/hosted/pages/client-books/ClientHolds.tsx': { auto: 2, ltr: 1 }, // MUT-1952: the client's customer name and the Tax Authority's text (D); the total reads left to right
  'src/hosted/pages/client-books/ClientBookPage.tsx': { auto: 3 }, // owner and profile names (D); the month fields are DateField's (MUT-588)
  'src/hosted/pages/client-books/ClientBooksPage.tsx': { auto: 4, ltr: 7 }, // owner and profile names (D); MUT-1552: the desk's manager name (D); MUT-762: the contact column's email and phones (B). MUT-1412: + the No., ID / Company no. and withholding cells (B). MUT-1730: + the fee amount cell (B)
  'src/hosted/pages/client-books/ClientContactDrawer.tsx': { auto: 2, ltr: 2 }, // MUT-762: the client's and owner's names (D); email and phone (B)
  'src/hosted/pages/client-books/ClientInvoices.tsx': { auto: 3 }, // MUT-762: the customer's name (list and detail) and a line's description (D)
  'src/hosted/pages/client-books/DeskList.tsx': { auto: 3 }, // MUT-762: the client's name on the phone row and its link (D); MUT-1774: the manager's name on the phone row (D)
  'src/hosted/pages/client-books/DeskSearchResults.tsx': { ltr: 2, auto: 4 },
  'src/hosted/pages/client-books/ClientReceiptPane.tsx': { auto: 1 }, // the expense's title (D)
  'src/hosted/pages/share-link/ShareLinkView.tsx': { auto: 4 }, // owner, profile and entry names (D)
  'src/hosted/support/AskDrawer.tsx': { auto: 1, ltr: 3 }, // MUT-1384: the typed message (D); the attached values and the reply email (B)
  'src/hosted/support/ThreadDrawer.tsx': { auto: 1 }, // MUT-1384: a message's body (D); the reply box moved to ReplyComposer (MUT-1712)
  'src/hosted/support/ReplyComposer.tsx': { auto: 1 }, // MUT-1712: the reply box a thread and a conversation share (D)
  'src/hosted/conversations/ConversationListDrawer.tsx': { auto: 2 }, // MUT-1712: the other side's name and the last message (D)
  'src/hosted/conversations/ConversationsTab.tsx': { auto: 1 }, // MUT-1712: a client's name in the accountant's list (D)
  'src/hosted/pages/operator/OperatorSupportThread.tsx': { auto: 2 }, // MUT-1385: a message's body and the reply box, in the person's script (D)
  'src/hosted/pages/operator/OperatorSupportSettings.tsx': { ltr: 2, rtl: 2, auto: 1 }, // MUT-1385: holiday dates (B); a saved reply's English, Arabic and Hebrew text in its own direction; its title in any script (D)
  'src/hosted/pages/operator/OperatorYouPage.tsx': { auto: 1 }, // MUT-1385: the name on support replies, in any script (D)
  'src/hosted/support/YourQuestions.tsx': { auto: 1 }, // MUT-1384: a question's preview (D)
  'src/hosted/pages/profile/ProfilePage.tsx': { auto: 4, ltr: 1 }, // MUT-1657: the profile's name (D) in the heading, eyebrow, back link and facts; its currency code
  'src/hosted/shell/ProfileSheet.tsx': { auto: 4 }, // MUT-425: each profile's name (D); MUT-1130: an invited firm's name (moved from You › Profiles by MUT-1389); MUT-2553: the office's name (D)
  'src/hosted/shell/ProfileChip.tsx': { auto: 1 }, // MUT-1389: the open profile's name (D)
  'src/hosted/pages/settings/YouHelp.tsx': { auto: 1 }, // MUT-1389: a guide's title, in the page's or the guide's own script (D)
  'src/hosted/components/ReceiptEmailDrawer.tsx': { ltr: 2 }, // MUT-1075: the receipts address and the added email (always left to right)
  'src/hosted/components/MoveToProfileDrawer.tsx': { auto: 1 }, // MUT-503/589: each profile's name in the Move drawer (D)
  'src/hosted/components/MoveExpenseDrawer.tsx': { auto: 2 }, // MUT-589: the expense's title or vendor, and a change's value (D)
  'src/hosted/components/ProfileEditForm.tsx': { ltr: 2, auto: 1 }, // IANA timezone and the bill terms' day count (digits); the name input (D)
  'src/hosted/components/ClientBusinessDetails.tsx': { ltr: 3, auto: 3 }, // MUT-642: the VAT number (B); the address, often Hebrew in an en/ar page (D). MUT-1411: + the Details card's email and phone (B) and the name (D)
  // MUT-646: the invoicing setup. Numbers, phone and email (B); names, addresses, bank details and footer, in any script (D)
  'src/hosted/pages/invoicing/InvoicingSteps.tsx': { ltr: 9, auto: 4 }, // MUT-1964: the contacts step's phone, email and website
  'src/hosted/pages/brand/BrandPanels.tsx': { ltr: 5, auto: 5 }, // MUT-1883: phone, email, website, colour, reply-to, links ltr; names, addresses, taglines, footer, disclaimer auto
  // MUT-646: the letterhead reads in the document's language, not the portal's: English left to right, Hebrew and Arabic right to left
  'src/hosted/pages/invoicing/Letterhead.tsx': { ltr: 1, rtl: 1 },
  // MUT-1615: the signer name is typed in the language of the name
  'src/hosted/pages/invoicing/LetterheadDesign.tsx': { auto: 1 },
  // MUT-569: the file names (OPENFRMT…zip, INI.TXT, BKMVDATA.zip, report.html) read left to right.
  'src/hosted/pages/invoicing/UniformFileExport.tsx': { ltr: 1 },
  'src/hosted/pages/invoicing/UniformFileSend.tsx': { ltr: 1 }, // MUT-1321: the sent range's dates

  // MUT-570: the issue drawer. Numbers, dates and the reference (B); line descriptions and notes in any script (D)
  // MUT-643: + the refund reference. MUT-1967: + the picked client's number under the field.
  // MUT-1975: + a quote's difference amount and its share input (B); the outcome note (D)
  'src/hosted/components/IssueDocumentDrawer.tsx': { ltr: 14, auto: 3 }, // MUT-2420: + a line's own tax rate (B); MUT-2171: the delivery note's footer number (auto) and its First number field (ltr); MUT-2217: the customer's order number (B), and a line's description moved to LineDescription (D); MUT-2545: the number of the quote a round replaces (B)
  'src/hosted/components/issuing/DeliveryNoteFields.tsx': { auto: 3, ltr: 3 }, // MUT-2171: address, description and unit are typed in any script (D); quantity, price and the exit time are digits (B)
  'src/hosted/pages/views/issued/DeliveryNoteBlock.tsx': { auto: 3, ltr: 1 }, // MUT-2171: the address, the quantities with their typed units and the cancel reason (D); the exit time is digits (B)
  'src/hosted/pages/views/issued/DeliveryNoteMonthLine.tsx': { auto: 1 }, // MUT-2171: the month line mixes a count, digits and typed units (D)
  'src/hosted/pages/views/issued/QuoteBlock.tsx': { auto: 2 }, // MUT-1975: a conversion's note and the cancel reason, typed in any script (D)
  'src/hosted/components/issuing/IssueHelpPane.tsx': { auto: 3 }, // MUT-1952: the accountant's name and the person's own text (D)
  'src/hosted/components/issuing/IssueRefusalBanner.tsx': { auto: 1, ltr: 1 }, // MUT-1952: the Tax Authority's own text (D); the request id is a Latin token
  'src/hosted/components/issuing/RateOverridePopover.tsx': { ltr: 1 }, // MUT-1868: the rate is typed digits
  'src/hosted/components/issuing/ShekelEquivalent.tsx': { auto: 1 }, // MUT-1868: the rate row mixes a word, digits and a date
  // MUT-570: issued documents. The allocation number (B); client names, in any script (D)
  'src/hosted/components/SendDocumentDrawer.tsx': { ltr: 2 }, // MUT-1411: the address to send to (B)
  'src/hosted/pages/client-books/ClientDetailsPage.tsx': { ltr: 1, auto: 1 }, // MUT-1412: the client number input and the notes (the read view's rows are IdentityFacts since MUT-1948)
  'src/hosted/pages/client-books/ClientDrawer.tsx': { ltr: 1, auto: 1 }, // MUT-1412: the drawer's numbers (B) and names (D)
  'src/hosted/pages/client-books/ClientNumbers.tsx': { ltr: 2 }, // MUT-1412: the ranges' bounds (B)
  'src/hosted/pages/views/IssuedDocuments.tsx': { ltr: 3, auto: 4 }, // MUT-2799: + the number added after issuing (B). MUT-662: + the cancel reason (D). MUT-1589: the document page (layout B) repeats the client name (D), the cancel reason (D) and the allocation number (B) in its facts and rail
  'src/hosted/pages/statement-link/StatementLinkPage.tsx': { rtl: 1, ltr: 1 }, // MUT-665: the live statement reads in the link's language, whatever the portal's
  'src/hosted/pages/client-books/PartnerLinkBar.tsx': { ltr: 1 }, // MUT-583: the partner link reads left to right in any language
  'src/hosted/pages/client-books/PartnerTab.tsx': { auto: 1 }, // MUT-583: client names typed in any script
  'src/hosted/pages/operator/OperatorMomentsPage.tsx': { auto: 1 }, // MUT-1230: the search field takes an email or a name, in any script (D)
  'src/hosted/pages/operator/OperatorFeaturesSection.tsx': { auto: 1 }, // MUT-2621: the operator's typed reason (D)
  'src/hosted/pages/operator/OperatorProductNews.tsx': { ltr: 1, rtl: 1 }, // MUT-1233: InLocale, a language's own text (preview, subject and body fields): English left to right, Arabic and Hebrew right to left
  'src/hosted/pages/operator/OperatorPartnerDrawer.tsx': { ltr: 3 }, // MUT-1020: codes, links and amounts read left to right
  'src/hosted/pages/operator/OperatorPartnersPage.tsx': { ltr: 4 }, // MUT-1020: codes, links and amounts read left to right
  'src/hosted/pages/owner-invite/OwnerInvitePage.tsx': { auto: 1, ltr: 3 }, // MUT-1099: the inviter's name; the email (both cards) and code
  'src/hosted/pages/operator/partnerLabels.tsx': { ltr: 2 }, // MUT-1020: money and codes read left to right
  'src/pages/landing/help/HelpArticlePage.tsx': { rtl: 1 }, // MUT-692: the page offered in Arabic reads right to left
  'src/pages/landing/help/HelpLayout.tsx': { ltr: 1 }, // MUT-692: the language links read left to right
  'src/hosted/components/paymentAccounts/PaymentAccountLine.tsx': { ltr: 4, auto: 1 }, // MUT-1473: the last 4 digits and the bank code (ltr); the card's name, typed by the person (D)
  'src/hosted/components/ledger/StatementDrawer.tsx': { auto: 1 }, // MUT-665: the note to the client, typed in any script (D)
  'src/hosted/components/ActivatingStatus.tsx': { auto: 1 }, // MUT-770: the customer's name beside Activating
  'src/hosted/components/CodeReveal.tsx': { ltr: 1 }, // MUT-770: the claim code, LTR in both languages (codes are LTR)
  'src/hosted/components/AttachExternalInvoiceDrawer.tsx': { ltr: 2 }, // MUT-647: the invoice's number and total (B); the date is a DateField
  'src/hosted/components/ManualAllocationPanel.tsx': { ltr: 2 }, // MUT-711: the invoice facts to copy (number, date, amount, VAT id) and the 9-digit number field (B)
  'src/hosted/pages/operator/SignupHistory.tsx': { ltr: 1 }, // MUT-737: the sign-up's email address
  'src/hosted/components/ProfileOwnersSection.tsx': { ltr: 4, auto: 1 }, // MUT-373, MUT-1099: owners' and invited partners' emails and the support address; their name (D)
  'src/hosted/pages/sharing/AccountantsColumn.tsx': { ltr: 2, auto: 1 }, // MUT-561: an accountant's email, or the email as the label; their name (D)
  'src/hosted/pages/sharing/InviteAccountantDrawer.tsx': { ltr: 1 }, // MUT-561: the accountant's email field
  'src/hosted/pages/sharing/NewShareLinkDrawer.tsx': { ltr: 2 }, // MUT-561: the PIN field and the link's URL
  'src/hosted/components/ProfileCreateDrawer.tsx': { auto: 1 }, // the name input (D)
  'src/hosted/pages/client-books/DeskCells.tsx': { auto: 1 }, // MUT-1408: the matched value under a client's name (D)
  'src/hosted/components/TaxIdentityForm.tsx': { auto: 3, ltr: 2 }, // MUT-1409: the legal and trade name inputs (D); the number inputs and the masked ID stay left to right in any direction. MUT-1948: the street and city inputs (D)
  'src/hosted/components/IdentityFacts.tsx': { ltr: 1, auto: 1 }, // MUT-1948: numbers read left to right, names by their own script
  'src/hosted/components/BusinessTypePrompt.tsx': { auto: 1 }, // MUT-1409: the profile's name on the Home card (D)
  'src/hosted/components/TimezoneChoice.tsx': { ltr: 2 }, // timezone select and readout (MUT-368: shared by New profile and signup)
  'src/hosted/components/TransferDetailsFields.tsx': { ltr: 3, auto: 3 }, // MUT-2420: + the typed bank name outside Israel (D); MUT-1578: branch, account number and IBAN run left to right; the other bank's name and the holder follow the text
  'src/hosted/components/TransferLine.tsx': { ltr: 3 }, // MUT-1580: the printed account's digits and last 4 run left to right
  'src/hosted/components/TransferAccountForm.tsx': { ltr: 1, auto: 1 }, // MUT-2809: the last-4 field runs left to right; an other bank's name follows the text
  'src/hosted/pages/invoicing/BankDetailsSwitch.tsx': { ltr: 1 }, // MUT-2809: the account's digits run left to right
  'src/hosted/pages/views/DocumentsList.tsx': { ltr: 1 }, // invoice number
  'src/hosted/pages/views/DocumentsDuePage.tsx': { auto: 1, ltr: 1 }, // MUT-660: the client's name heading a group (D); the client's tax number input (B)
  // MUT-1650: document-first rows: the client's and supplier's names and what was bought, in any script (D)
  'src/hosted/pages/views/IncomeDocumentRow.tsx': { auto: 2 },
  'src/hosted/pages/views/ExpenseDocumentRow.tsx': { auto: 4 },
  // MUT-864 / MUT-2004: a held item's client name (D)
  'src/hosted/components/HeldItemsPanel.tsx': { auto: 1 },
  // MUT-574: the allocation number to check is a code (B)
  'src/hosted/components/AllocationCheckDrawer.tsx': { ltr: 1 },
  // MUT-1714: a file's caption, typed in any script (D)
  'src/hosted/conversations/FilePreviewStep.tsx': { auto: 1 },
  // MUT-2001 / MUT-2002: accountant client requests. The email address (B); names, the sent-to heading and the note in any script (D)
  'src/hosted/pages/client-books/InvitesTab.tsx': { auto: 2 },
  'src/hosted/pages/client-books/SendInviteDrawer.tsx': { auto: 2, ltr: 1 },
  'src/hosted/pages/home/AcceptRequestDrawer.tsx': { auto: 3 },
  'src/hosted/pages/home/AccountantRequestCards.tsx': { auto: 2 },
  'src/hosted/pages/home/PeriodCard.tsx': { auto: 1 }, // MUT-604: a profile's name
  // ReviewGroup.tsx sets dir: 'auto' through a conditional prop spread (MUT-2090), which DIR_ATTRIBUTE (JSX attributes only) does not count
  'src/hosted/pages/home/business/RecentLists.tsx': { ltr: 1 }, // MUT-2131: a document number
  'src/hosted/pages/views/issued/LinkedDocuments.tsx': { ltr: 1 }, // MUT-2142: a linked document's number
  'src/hosted/components/linked/PaperTitle.tsx': { ltr: 2 }, // MUT-2178: a paper's number
  'src/hosted/components/linked/LinkToDrawer.tsx': { auto: 1 }, // MUT-2178: a target's name
  'src/hosted/components/linked/LinkPane.tsx': { auto: 2, ltr: 1 }, // MUT-2178: a file's name, and the number a person types
  'src/hosted/pages/employees/ClientPayroll.tsx': { auto: 1 }, // MUT-996: an employee's name
  'src/hosted/pages/upload-link/UploadLinkPage.tsx': { auto: 2 }, // MUT-998: the employee's name and the file name
  'src/hosted/pages/employees/EmployeeDocuments.tsx': { auto: 1 }, // MUT-995: who uploaded a document
  'src/hosted/pages/employees/EmployeeDrawer.tsx': { auto: 3, ltr: 1 }, // MUT-995: an employee's name, email, phone; the ID number
  // MUT-2576: figures, times and hours read left to right in every language
  'src/hosted/pages/employees/EmployeeHours.tsx': { ltr: 3 },
  'src/hosted/pages/employees/HoursFigure.tsx': { ltr: 1 },
  'src/hosted/pages/employees/EmployeesPage.tsx': { auto: 2 }, // MUT-995: an employee's name and contact
  'src/hosted/pages/home/StatementGroups.tsx': { auto: 1 }, // MUT-794: a statement's name
  'src/hosted/pages/statements/NeedsReceiptPage.tsx': { auto: 2 }, // MUT-794: a vendor and a description
  'src/hosted/pages/books/MonthStatements.tsx': { ltr: 1 }, // MUT-2817: the missing card's last 4 digits (B)
  'src/hosted/pages/statements/StatementAccountLine.tsx': { ltr: 1 }, // MUT-1473: the card's last 4 digits
  'src/hosted/pages/statements/StatementPage.tsx': { auto: 7 }, // MUT-793: a row's description, vendor and file name // MUT-1800: a vendor name beside a credit note row (D); MUT-2550: a transfer's text, a payment's customer and an expense's supplier (D)
  'src/hosted/pages/statements/VatAtRiskLine.tsx': { ltr: 1 }, // MUT-1796: the ₪ figure inside the VAT line's sentence (B)
  'src/hosted/components/invoices/InvoiceSheet.tsx': { ltr: 1 }, // MUT-509: an invoice number, as issued (B)
  'src/hosted/components/invoices/InvoiceCell.tsx': { ltr: 1 }, // MUT-509: the invoice number's input (B)
  'src/hosted/components/invoices/InvoiceCopiesRow.tsx': { ltr: 1 }, // MUT-1297: the copies address (B)
  'src/hosted/pages/home/ToIssueGroup.tsx': { auto: 1 }, // MUT-660: a client's name
  'src/hosted/pages/home/VatPeriodGroup.tsx': { auto: 1 }, // MUT-783: a client's name
  'src/hosted/pages/client-books/VatPeriodDrawer.tsx': { auto: 3 }, // MUT-783: the owner's note, and a client's name; MUT-614: the accountant's own note typed in the Ask pane and its preview
  'src/hosted/pages/views/PaymentsList.tsx': { ltr: 1 }, // payment number
  'src/hosted/pages/views/issued/DocumentHistory.tsx': { auto: 2 }, // MUT-1909: an entry's text (an address inside it) and the person's name
  'src/hosted/pages/views/issued/DocumentNotes.tsx': { auto: 2 }, // MUT-1909: a note's body and the field it is typed in
  'src/hosted/pages/auth/SignInPage.tsx': { ltr: 2 }, // email, password
  'src/hosted/pages/auth/SetupPage.tsx': { ltr: 3 }, // account email (both cards), password (the name moved to SignupBusinessStep, MUT-788)
  'src/hosted/pages/auth/SignupBusinessStep.tsx': { auto: 3, ltr: 1 }, // MUT-788: business name, address line and city; the postal code
  'src/hosted/pages/auth/EmailLinkForm.tsx': { ltr: 1 }, // the email on /signup and /recover (MUT-368)
  'src/hosted/pages/auth/identity/BarmajiyatDoorPage.tsx': { ltr: 2 }, // ADR-810: the Barmajiyat address and the password
  'src/hosted/pages/auth/identity/IdentityReturnPage.tsx': { ltr: 5 }, // BAR-38: the email, the six-digit code and the password on the link screens
  'src/hosted/pages/auth/SignInCodeStep.tsx': { ltr: 1 }, // the emailed sign-in code's digits (MUT-618)
  'src/hosted/components/ChangePasswordDrawer.tsx': { ltr: 2 }, // passwords
  // MUT-434: the MCP address and the Claude Code command read left to right; agents' self-declared names are auto
  'src/hosted/components/CopyField.tsx': { ltr: 1 },
  'src/hosted/components/ConnectClaudeDrawer.tsx': { ltr: 1, auto: 2 },
  // MUT-596: the office address and the MTB3A password (B); the office's name, a firm's name, a member's name (D)
  'src/hosted/pages/auth/malafat/MalafatOfficePage.tsx': { ltr: 1 },
  'src/hosted/pages/auth/malafat/MalafatReturnPage.tsx': { ltr: 1, auto: 1 },
  'src/hosted/components/ConnectedAppsDrawer.tsx': { auto: 2 }, // MUT-2620: a business's name on an app's row and in its drawer (D)
  'src/hosted/pages/connect/ConsentPage.tsx': { ltr: 1, auto: 3 }, // MUT-2237: the step count (the host is FSI-isolated in its sentence); the client's name on each step
  'src/hosted/pages/firm-invite/JoinFirmPage.tsx': { auto: 1, ltr: 3 }, // MUT-1130: the invitee's name; the invited email (both cards) and the password fields
  // MUT-1288: the accountant's ledger views. Account names, memos, event references and the typed text take their own direction (D).
  'src/hosted/pages/ledger/AccountsDrawer.tsx': { auto: 2 },
  'src/hosted/pages/ledger/CloseDrawer.tsx': { auto: 1 },
  'src/hosted/pages/ledger/HeldEventsDrawer.tsx': { auto: 2 },
  'src/hosted/pages/ledger/Journal.tsx': { auto: 1 },
  'src/hosted/pages/ledger/LedgerDrawer.tsx': { auto: 4 },
  'src/hosted/pages/ledger/ManualEntryDrawer.tsx': { auto: 1 },
  'src/hosted/pages/ledger/Reports.tsx': { auto: 1 },
  'src/hosted/pages/members/InviteDrawer.tsx': { ltr: 1 }, // MUT-1130: the invited email
  'src/hosted/pages/members/MemberRow.tsx': { auto: 1 }, // MUT-1130: a member's name
  'src/hosted/pages/operator/OperatorAccountsPage.tsx': { ltr: 1, auto: 2 }, // MUT-527: each row's address; the search field (an address or a name) and each row's name
  'src/hosted/pages/operator/OperatorAccountPage.tsx': { ltr: 1, auto: 2 }, // MUT-461: the account's address; its name and each profile's name
  'src/hosted/pages/operator/OperatorBillingSection.tsx': { ltr: 3, auto: 2 }, // MUT-462: the drawer's address; a grant's reason and the reason field. MUT-757: the cohort (a slug) and the accountant's email
  'src/hosted/pages/operator/OperatorSignupsPage.tsx': { ltr: 4 }, // MUT-460: the signup's email (row and kept row), its domain, an unknown reason code
  'src/hosted/pages/operator/OperatorUsagePage.tsx': { ltr: 5, auto: 1 }, // MUT-735: counts (event count, used / limit, used with no cap), the person's email and the route template; the person's name
  'src/hosted/pages/operator/OperatorUsageSection.tsx': { auto: 1 }, // MUT-735: the profile's name
  'src/hosted/components/BusinessChecklist.tsx': { auto: 2 }, // MUT-705: a business's name in the checklist and in the read-only list
  'src/hosted/components/PhoneForm.tsx': { ltr: 1 }, // MUT-762: the phone input (B)
  'src/hosted/components/PasskeysDrawer.tsx': { ltr: 2, auto: 3 }, // the step-up password; passkey names in the list and the rename field (MUT-115 DR11)
  'src/hosted/twoFactor/TwoFactorDrawer.tsx': { ltr: 4 }, // MUT-710: the password, the app's key, the code fields, the recovery codes
  'src/hosted/twoFactor/TwoFactorFields.tsx': { ltr: 2 }, // MUT-710: the code and the recovery code
  'src/hosted/components/CloseAccountDrawer.tsx': { ltr: 2 }, // the password, and the address being closed inside the sentence (MUT-333)
  'src/pages/landing/components/ForwardSection.tsx': { ltr: 1 }, // the receipts address
  'src/pages/landing/components/HostedRequestForm.tsx': { ltr: 2 }, // email, phone
  // A′: Expenses' "coming up" amounts, left to right before MUT-109 and kept so (brief D2)
  // C: amount inputs and their currency groups
  'src/components/expenses/ExpenseFormFields.tsx': { ltr: 1 },
  'src/components/ui/DateField.tsx': { ltr: 1 }, // MUT-588: the typed day (24/11/2026, 2026-11-24) reads left to right in any language (A)
  'src/hosted/components/ExpenseDrawer.tsx': { auto: 1 }, // MUT-307: the rejection reason a submitter typed
  'src/hosted/components/IncomeCaptureDrawer.tsx': { ltr: 1 },
  // MUT-2461: a goal's or an expense's own name (auto); amounts and the currency (ltr)
  'src/hosted/components/goals/BoughtDrawer.tsx': { auto: 1 },
  'src/hosted/components/goals/GoalAmountDrawer.tsx': { auto: 1, ltr: 1 },
  'src/hosted/components/goals/GoalFormDrawer.tsx': { auto: 1, ltr: 3 },
  'src/hosted/pages/goals/GoalsPage.tsx': { auto: 2 },
  'src/hosted/components/CategoriesDrawer.tsx': { auto: 3 },
  'src/hosted/components/ConversionDrawer.tsx': { ltr: 2 },
  'src/hosted/components/RecordPaymentDrawer.tsx': { ltr: 1 },
  // MUT-1322: the withholding percent (digits).
  'src/hosted/components/WithholdingField.tsx': { ltr: 1 },
  'src/hosted/components/allocation/AllocationNumberForm.tsx': { ltr: 2 }, // MUT-2799: the client's tax number and the allocation number, typed (B)
  // MUT-1025: the lump sum's amount field, and each row's amount (<bdi dir="ltr">).
  'src/hosted/components/SettleClientDrawer.tsx': { ltr: 2 },
  // MUT-453: Reduce amount owed's amount field, like Record payment's.
  'src/hosted/components/CorrectionPane.tsx': { ltr: 1 },
  'src/hosted/components/expenseForm/ExpenseAllocationNumberRow.tsx': { ltr: 1 }, // MUT-557: the allocation number, a code
  // MUT-302: the VAT row's rate input, a figure like the amount beside it.
  // MUT-309: vendor bills. Free text (title, notes, file name) follows its own script; invoice and payment numbers are codes.
  'src/hosted/components/billForm/BillFields.tsx': { auto: 2, ltr: 2 },
  'src/hosted/components/bills/BillDrawer.tsx': { auto: 3, ltr: 1 },
  'src/hosted/components/bills/BillPayPane.tsx': { ltr: 2, auto: 1 }, // MUT-1423: the payment reference (ltr); the receipt's file name, typed by the person (D)
  'src/hosted/components/bills/BillPaymentRow.tsx': { auto: 1, ltr: 2 }, // MUT-1443: the cheque number beside a payment (B)
  'src/hosted/components/categoryPicker/CategoryPicker.tsx': { auto: 1 }, // MUT-2138: a category's name, typed by the person (D)
  'src/hosted/components/categoryPicker/CategoryReview.tsx': { auto: 2 }, // MUT-2139: a category's name and its edit field (D)
  'src/hosted/components/categoryPicker/CategorySuggested.tsx': { auto: 1 }, // MUT-2139: a suggested category's name (D)
  'src/hosted/components/paymentAccounts/AccountName.tsx': { ltr: 1 }, // MUT-1473: the last 4 digits (B)
  'src/hosted/pages/home/BillsDueGroup.tsx': { auto: 1 },
  'src/hosted/pages/views/BillsList.tsx': { auto: 2 },
  'src/hosted/components/expenseForm/ExpenseVatRow.tsx': { ltr: 1 },
  // D: a title that takes its direction from its own first letter
  // E: Arabic text
  // F: a legal text in the language a /terms?lang link names, when it isn't the page's (MUT-324 review fix 1)
  'src/pages/landing/LegalPage.tsx': { ltr: 1, rtl: 1 },
  // G: the portal's last-resort crash screen, above the language provider: Arabic, then English (MUT-149 design D8)
  'src/hosted/observability/LastResortBoundary.tsx': { ltr: 1, rtl: 1 },
  'src/hosted/components/CustomerForm.tsx': { ltr: 3, auto: 3 }, // release guard: classified as a typed name or number (D)
  'src/hosted/components/MoneyQuestion.tsx': { ltr: 1 }, // MUT-2786, MUT-1963: the amount of the entry a money question names
  'src/hosted/components/PaymentsOnInvoice.tsx': { ltr: 1 }, // MUT-2763: a payment's amount
  'src/hosted/components/WithholdingPane.tsx': { ltr: 1 }, // MUT-2763: the typed percent or amount (digits)
  'src/hosted/components/EmailRows.tsx': { ltr: 3, auto: 1 }, // MUT-1784: the addresses run left to right; the business's name follows the text
  'src/hosted/components/documentFirst/BucketDrawer.tsx': { auto: 1 }, // release guard: classified as a typed name or number (D)
  'src/hosted/pages/client-books/ClientDocumentPreview.tsx': { auto: 1 }, // release guard: classified as a typed name or number (D)
  'src/hosted/pages/client-books/ClientDocumentsGallery.tsx': { ltr: 1, auto: 1 }, // release guard: classified as a typed name or number (D)
  'src/hosted/pages/operator/OperatorSupportCalls.tsx': { ltr: 4, auto: 2 }, // release guard: classified as a typed name or number (D)
  'src/hosted/pages/operator/OperatorReviewDrawers.tsx': { ltr: 2 }, // MUT-2271: the page link and the ticket key, typed in Latin (B)
  'src/hosted/pages/operator/OperatorReviewsPage.tsx': { ltr: 1 }, // MUT-2271: the person ID a reviewer is granted by (B)
  'src/hosted/pages/views/ClientDetailPage.tsx': { auto: 1 }, // release guard: classified as a typed name or number (D)
  'src/hosted/pages/views/IssuedDocumentsTable.tsx': { auto: 2 }, // release guard: classified as a typed name or number (D)
  'src/hosted/support/CallOffer.tsx': { ltr: 1 }, // release guard: classified as a typed name or number (D)
  // MUT-1853 / MUT-1904 / MUT-1905: tax details and the electronic Form 101: ID, tax and passport numbers read left to right (B); names and addresses are text the person typed (D); the declaration and result carry Hebrew form text whichever language the page is in (rtl)
  'src/hosted/components/MissingTaxDetailsCard.tsx': { auto: 1, ltr: 1 },
  'src/hosted/components/SettleEntryRow.tsx': { ltr: 1 }, // MUT-2786: what is still owed on the row
  'src/hosted/pages/employees/Form101Part.tsx': { auto: 2, ltr: 1 },
  'src/hosted/pages/employees/Form101ReviewDrawer.tsx': { auto: 2 },
  'src/hosted/pages/employees/Form101Waiting.tsx': { auto: 1 },
  'src/hosted/pages/employees/SalaryStep.tsx': { ltr: 1 }, // MUT-1575: the salary amount input (C)
  'src/hosted/pages/form-101/ResultScreen.tsx': { auto: 3, rtl: 1 },
  'src/hosted/pages/form-101/SignIn.tsx': { auto: 2, ltr: 4 },
  'src/hosted/pages/form-101/steps/AttachmentRows.tsx': { auto: 1 },
  'src/hosted/pages/form-101/steps/DeclarationStep.tsx': { auto: 1, ltr: 1, rtl: 1 },
  'src/hosted/pages/form-101/steps/FieldControls.tsx': { ltr: 1 },
  'src/hosted/pages/form-101/steps/RenderedPart.tsx': { auto: 1 },
  // MUT-2005 / MUT-2217 / MUT-2252 / MUT-2253 / MUT-2274: the iCount-study pieces, entity homes and how-to-pay: numbers, links and amounts read left to right (B); names, descriptions and notes the person typed are text in any script (D)
  'src/hosted/components/cheques/BounceDrawer.tsx': { ltr: 2 }, // MUT-2005: the cheque number and the bank fee amount (B)
  'src/hosted/components/issuing/LineDescription.tsx': { auto: 2 }, // MUT-2217: a line's description input and the price-list option names (D)
  'src/hosted/components/issuing/SaveForNextSheet.tsx': { auto: 1 }, // MUT-2217: a line's description (D)
  'src/hosted/components/papers/PaperEditDrawer.tsx': { auto: 1 }, // MUT-2224: the file name (D)
  'src/hosted/components/paymentAccounts/PaymentAccountsSection.tsx': { auto: 1, ltr: 1 }, // MUT-2252: an entry's vendor or title (D); MUT-2809: the printed account's digits (B)
  'src/hosted/components/reminders/RemindDrawer.tsx': { auto: 2, ltr: 2 }, // MUT-2005: the document number and the message text (D); the payment link and the phone or email being added (B)
  'src/hosted/components/repeat/RepeatFields.tsx': { ltr: 1 }, // MUT-2219: the repeat count (B)
  'src/hosted/components/transfer/ContactImportSection.tsx': { auto: 3 }, // MUT-2005: a file's column header and a contact's name, text from the person's own file (D)
  'src/hosted/pages/business-paper-link/BusinessPaperLinkPage.tsx': { rtl: 1, ltr: 1 }, // MUT-2224: the public paper reads in the link's language, whatever the portal's (as the statement link)
  'src/hosted/pages/expenses/VendorPage.tsx': { ltr: 4, auto: 4 }, // MUT-2251: the vendor's entry titles and category (D); registration number, phone and email (B); MUT-2549 / MUT-2541: a bill's and an expense's title (D), a cheque's number (B)
  'src/hosted/pages/home/LateToPayCard.tsx': { auto: 1 }, // MUT-2085: a customer's name (D)
  'src/hosted/pages/price-list/PriceItemDrawer.tsx': { ltr: 2, rtl: 1, auto: 1 }, // MUT-2217: an item's name in its own language (English ltr, Arabic and Hebrew rtl; two literal branches, none computed), its price (B), its unit (D)
  'src/hosted/pages/price-list/PriceListPage.tsx': { auto: 3 }, // MUT-2217: a suggestion's description, the search box and an item's names (D)
  'src/hosted/pages/quote-link/QuoteLinkPage.tsx': { rtl: 1, ltr: 1, auto: 3 }, // MUT-2010: the public quote reads in the link's language, whatever the portal's (as the statement link); the customer's typed name (D); MUT-2545: what the customer asked to change, typed and shown (D)
  'src/hosted/pages/views/ClientMatters.tsx': { auto: 2 }, // MUT-2253: a matter's name and an entry's title (D)
  'src/hosted/pages/views/issued/QuoteAcceptBlock.tsx': { ltr: 1, auto: 1 }, // MUT-2010: the quote link's address (B); the name the business marks it accepted by (D)
  'src/pages/landing/site/Calculators.tsx': { ltr: 6 }, // site tools: the amount and date inputs and the shekel results (B)
};

/**
 * A: locale-formatted amounts. The Arabic CLDR string starts with RLM, so a plain
 * <bdi> (dir=auto) resolves it right to left: the order these amounts have always
 * had on screen. dir="ltr" here would flip them (what reverted MUT-79).
 */
const PLAIN_AMOUNT_BDI = [
  'src/hosted/format/DecimalAmount.tsx',
];

/** JSX dir attributes only, either quote: whitespace before `dir`, so a comment's `dir="ltr"` in backticks doesn't count. */
const DIR_ATTRIBUTE = /\sdir=(["'])(ltr|rtl|auto)\1/g;

function dirCounts(source: string): Partial<Record<Kind, number>> {
  const counts: Partial<Record<Kind, number>> = {};
  for (const match of source.matchAll(DIR_ATTRIBUTE)) {
    const kind = match[2] as Kind;
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

describe('MUT-109: direction comes from <html dir> and the dir attribute', () => {
  it('no CSS rule sets direction on a :lang() selector', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles('.css')) {
      postcss.parse(read(file)).walkRules((rule) => {
        if (!rule.nodes.some((node) => node.type === 'decl' && node.prop === 'direction')) return;
        for (const selector of rule.selectors) if (selector.includes(':lang(')) offenders.push(`${file}: ${selector}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('every dir attribute in the app is classified in DIR_SITES, with its count', () => {
    const found: Record<string, Partial<Record<Kind, number>>> = {};
    for (const file of sourceFiles('.tsx')) {
      const counts = dirCounts(read(file));
      if (Object.keys(counts).length > 0) found[file] = counts;
    }
    expect(found).toEqual(DIR_SITES);
  });

  it('no dir attribute is computed (dir={…}), so the classification above is the whole story', () => {
    const dynamic = sourceFiles('.tsx').filter((file) => /\sdir=\{/.test(read(file)));
    expect(dynamic).toEqual([]);
  });

  it.each(PLAIN_AMOUNT_BDI)('%s wraps its amount in a plain <bdi>, with no dir', (file) => {
    const source = read(file);
    expect(source).toMatch(/<bdi[\s>]/);
    expect(dirCounts(source)).toEqual({});
  });
});
