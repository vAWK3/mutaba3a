// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { ALL_CURRENCIES } from '../../server/src/money';

/**
 * MUT-153 / ADR-090: `docs/analytics/events.json` is the only list of what the landing page,
 * the portal and the phone app may send to PostHog. These rules keep it anonymous: no free
 * text, nothing that can carry an amount, a name or an identifier, no errors (Sentry owns
 * them, MUT-146) and nothing from the local app, desktop or server (ADR-024).
 */

const CONTRACT_PATH = 'docs/analytics/events.json';
/**
 * sha256 of events.json per version. Append-only: changing the contract means bumping its
 * version and adding a row, so a copy pinned by version (the Flutter app's) can't silently
 * differ from what this repo calls that version.
 */
const PINNED_VERSIONS: Record<string, string> = {
  '1.1.0': '2654fb1f1dde9896c359d58356c478181c0f8b8f7fa43a1b56f1d6b6986ad099',
  '1.2.0': 'cf7e4022ee0ce261ebf945c32e5374eafc543467d6b2902922507fb8265e8ff7',
  '2.0.0': '966de5d11f64413086408c1d870a3dd42d91c892fdbbb081f30bd9eda8c662e9',
  // MUT-418: the trial's card prompt (portal only).
  '2.1.0': '0f4724d88bc4e745b3892fb39f03cab16855c10ed5c645941a731d9cbb1e831c',
  // MUT-175: report_viewed (portal only).
  '2.2.0': '8a050a2241c72c64415dd213e9ac367f2ab7be8d8f8eef920c872d3beb44615a',
  // MUT-448: report_viewed gains layer (glance | profile).
  '2.3.0': '6c6d5fd1fb03bd9e921047533f2cafb4c6bfca3e746e815452f4f7d3c26ac563',
  // MUT-513: portal_welcome_choice (portal only, cookieless, before sign-in).
  '2.4.0': 'b1053f7170dc14fdaa5bf66ab891a6dd2932c3c10f588c2187cc3f638754124d',
  // ADR-236: the shared environment property (production | development), so a dev or preview build's events can be filtered.
  '2.5.0': '7a3a3dad36914c664d29669fdc6bb5d628d9729b173f54f2c4d3bb443211a9bb',
  // MUT-525: billing_offer_shown (offer, place) and billing_checkout_started (interval, currency, offer), portal only.
  '2.6.0': 'cb18870706f1ea3938125cebb4e763df70f3782f36921a3a7c8b9245be8f456d',
  // MUT-575: the accountant and share-link events (place for where, integers for counts); accountant_invited and
  // accountant_revoked exactly as MUT-561 defines them, so the two branches merge as a union (the second bumps to 2.8.0).
  '2.7.0': '0e17eb9dd8191519e1a168a7c7d1812a314b2e3e23b2f82a06493c6cfe779667',
  // MUT-565: accountant_plan_offer_shown (place: invite | client_books | billing) and billing_checkout_started gains plan.
  '2.8.0': '02646797f8cacab52b6000e1912bbaad2b4a4801b62fbe843bc76b61cab5c996',
  // MUT-619: the setup page's passkey step (setup_passkey_offered, _created, _not_now, _not_created; link, reason).
  '2.9.0': 'f3fd4d202c3777e717c37f50f3f31086c281adef52a2d12d9ada4d02b0a4b71c',
  // MUT-618: the union with MUT-619's 2.9.0: sign_in_code_requested (resend), sign_in_code_signed_in and
  // sign_in_code_refused (reason), portal, ios, android.
  '2.10.0': '1d80cbd6d894887dc9297358a7a16beba84f65a8f62ea5b3220e1644d212b77d',
  // MUT-627: save_moment_closed (kind, outcome, entry_point), ios and android: the phone's full-screen save moment.
  '2.11.0': '49edf9ea7495dabe5e05a73da23cc4a17ccfb754b1e726d5f0dbeb0e56dd1b61',
  // MUT-731: plan_cap_reached, plan_upgrade_offered (limit), plan_upgrade_chosen (from, to), starter_continue_chosen; portal only.
  '2.12.0': 'bcaf1dfb50ebfa3d396cb137c5c7d8a24e40d1b2a9a7273e6309742151fff827',
  // MUT-758: the six pilot events (web and phone emit them; the Flutter copy follows with MUT-756).
  '2.13.0': '8c9d0c1fa98f132565bbc809ba9dfc26c7a1bf8d3020cebd3ed55ca086b910b0',
  // The portal billing lane, one bump for its stack: MUT-705 (plan_upgrade_chosen from/to every plan,
  // billing_checkout_started.plan solo/business/firm), MUT-733 (plan_cap_reached.plan, plan_gift_shown/accepted),
  // MUT-734 (plan_change_previewed/confirmed/undone), MUT-737 (onboarding_plan_shown/chosen, portal, ios, android).
  '2.14.0': '02120d99df27fd9aef24661a3fdc277528d1b0a32be22cb372c792fe8b831aff',
  // MUT-674: guide_opened and guide_finished (portal), one `guide` property: the id of a guide file. Each new portal guide
  // adds its id to that enum, which is a new minor and a new row here (guides.test.ts names the line to add).
  '2.15.0': '6ac51fbff81d3a073da666a30e0b27a3a39ee97c722237d17a6f1c008cd2eb4f',
  // MUT-785 and MUT-786: two more portal guides in the `guide` enum (issue_first_invoice, accountant_access).
  '2.16.0': '9a768f83fbe37498763e5a70a0380e6701096234e05f497accb2b115e6600474',
  // MUT-309: bill_payment_recorded (currency, paid_in_full, part_number, place: drawer), portal, ios, android.
  '2.17.0': '85cc15edaced67f9dc210934d07cbd011858d69c3220328ae17837a256f47619',
  // MUT-686: the shared `locale` property accepts he.
  '2.18.0': '280544c5945db9f0051325f7df98f586ba95395781dc17e3b581b55d515fd2a6',
  // MUT-582, MUT-1019: the partner funnel: partner_link_opened (portal, cookieless), partner_signup_attributed (referred), partner_page_viewed, partner_link_copied (method: copy | share | qr | download, MUT-583).
  '2.19.0': '021b09d95b4cb74d447d6660829ee44e01daab2dd9b03bd03a1f4e89cdaa5eba',
  // MUT-693: landing_cta_clicked gains the `signup` cta and optional enums from (home, help), help_page, help_cluster.
  '2.20.0': 'c4a32f233904af3f8c0fd76640204290d1cc69b46b688d8963996272e0f550c8',
  // MUT-1005: the daily check-in and reminder events (prompt, permission, opened, setting, mail prefs, reminder, rhythm, invite offer), before any code sends them.
  '2.21.0': '3572c27da73023da4530379002bb343238ff00528d1da1f98defbb33b3a50d5c',
  // MUT-611: prompt_shown and prompt_answered (the one well-timed feature prompt), before any code sends them.
  '2.22.0': '8ece3f094475ca77f48fa6274e796963c04ccd824edc87c84c4ba73506eec52e',
  // MUT-1130: member_invited and invite_accepted (portal; the phone adds itself in MUT-1131), the members plan limit.
  '2.23.0': 'c8adff59c51a703c7a69bcc40bd3c1a9db8961ef9ecde399e04d1d88463940c9',
  // MUT-1135: statement_confirmed (row counts), statement_confirm_undone and needs_receipt_waived, before any code sends them.
  '2.24.0': '8f1d6f4e6578004cb318354284b806e29aac442eeae04e50ad927371c2d7126e',
  // MUT-1077: receipt_email_* (sheet opened, address copied, sender added, onboarding seen and dismissed), before any code sends them.
  '2.25.0': '6603399d2abe120d798e6a74e74003e5d9b30b34c07141aef534f95f75dc5e36',
  // MUT-1099: co_owner_* and handover_* (portal, ios, android), profile_handed_over (mode).
  '2.26.0': '75e15b9b1374f8c36af0fff5bb5939994d6ca3f40872836c6fab868b2de680e0',
  // MUT-1060 (epic MUT-1055): books_check_* (run asked, report opened, fixes, dismissals, teaser, return), before any code sends them.
  '2.27.0': '5e59cf21427b70120c563808a3dc2fb7b757775cfffa52bf2459881d7a2cda27',
  // MUT-995 (epic MUT-989): payroll_* (employee added and ended, document uploaded, upload link made and revoked, payslip uploaded and bulk confirmed, payslip shared), before any code sends them.
  '2.28.0': '62bbdb12f5b784df065528698cf833641fa15a5138ce23a49dc40c3a6dba50ad',
  // MUT-1109 (epic MUT-1101): the pilot-end funnel, before any code sends it: pilot_end_mail_opened, pilot_recap_viewed, pilot_checkout_started, pilot_converted, pilot_dropped_to_starter; a closed `cohort` list (ADR-388 amends ADR-298).
  '2.29.0': '78b5b5ad968642d7faa3d87d40918f58733f3855eab6b0754ba25a7d00141728',
  // MUT-307: expense_decided (portal only).
  '2.30.0': 'd639b242264314f0388557ac26e4467640e16c2f1a9d300455aed57996b75c29',
  // MUT-312: month_closed, month_reopened (portal only).
  '2.31.0': 'b14cff0478d4e69a6a6d81a2e3efacf860302806a34c3aad0872c53eb465b5f0',
  // MUT-982/983/984: the accountant messages events (portal; the client ones also on the phone).
  '2.32.0': 'c89b2996586219ad05d201cc02c840829d160ceefe6f78de54db6590ef7e003f',
  // MUT-313: vat_summary_opened (portal only).
  '2.33.0': 'dd36570f2db7178717916a7e7b931c6c7d161881437730c614e06198cecf2aec',
  // MUT-1198: acct_msg_test_sent (portal only).
  '2.34.0': 'e2370259d117bcdc4b215a9cb641d354cdac0b7edd41d5f331804d1e3b6784b7',
  // MUT-1193: `streak` joins the reminder kinds of reminder_opened and reminder_settings_changed.
  '2.35.0': '14da0774188a40663e6ffae798753607bdd4b8b34c7ac73e0b4a4bd8cff4ce2e',
  // MUT-1215 (epic MUT-1101): `grace` joins the pilot-end `stage`, so events in the 7-day grace carry one.
  '2.36.0': '0b784ec004011fd422a5debf1d74fbc7e31577ff858eb73ed1a673d525cf4aa4',
  // MUT-628: the portal emits save_moment_closed (entry_point `drawer`).
  '2.37.0': '47a4aec9d39c52fafdc72df58223ee7018f4af9fb4dfa10bff06fc9f9be11915',
  // MUT-1226 (epic MUT-1222): moment_shown and moment_answered, from the portal and both apps.
  '2.38.0': 'f32bf018b203dce2ec482ceeb19619d4f04ef98eccc832aa3c6d7b1dbba5f023',
  // MUT-1248 (epic MUT-1222): tips_level_changed, from the portal and both apps.
  '2.39.0': 'f885eff8c7088b57a895da8d45d3715c790068e5ae0d58cd1776192095efd3fa',
  // MUT-1080: expense_recorded gains source, edited and hours_to_approval (the receipts-by-email dashboard).
  '2.40.0': '2a66bd968de3784a89b93993890e42c2820099bc6ac12901c3d88949ae809a83',
  // MUT-1053/1054: books_check_finding_applied, _dismissed, _teaser_seen and _upgrade_clicked gain the optional `place` (review).
  '2.41.0': '2ad285cb5132adbc212bfd1e13f658e70f9ba0a332c9f34f50d54a58511c32fa',
  // MUT-1297 (epic MUT-1294): invoice_copies_address_copied (place: row | drawer) and invoice_copies_switched (on).
  '2.42.0': 'a1e56c3491f9eb047c8838f6e291694b540fb03a438f699d0170cde4c6866751',
  // MUT-1332/1333/1334 (epic MUT-1331): the Receipts page: receipt_preview_opened, receipts_filtered, receipts_selected_downloaded, receipts_zip_refused.
  '2.43.0': '8cd449505553e05446a7cefa0781c9452b0b5d2c202a9142b278e10db5db4675',
  // MUT-365: pricing_viewed, pricing_period_switched, pricing_plan_chosen (landing and the /signup picker).
  '2.44.0': '951e2f3f85bacb0765a8468c069bd6d661ae3abda23908835732eb0089883ce7',
  // MUT-1353 (epic MUT-1351): desk_trial_given, desk_trial_changed, billing_accountant_trial_viewed (portal).
  '2.45.0': 'a94ce9aba42875827f492c6a88494374060080ae07e96ca0e037346114e6ebf4',
  // MUT-677 (epic MUT-672): guide_opened and guide_finished are sent by the phone too (its guide sheet).
  '2.46.0': '97b9825af63031e8413cede24cb6107bdeffaa656038a7efef5e0c3130548dd3',
  // MUT-672: the guide enum lists the twelve guides promoted from the drafts (every portal or phone guide).
  '2.47.0': 'd4ba5eedf44b85c264db91b4e486686280b5f99ca4758473b70990033823daaa',
  // MUT-1413 (epic MUT-1404): income_view_opened (portal): the view Income opened on.
  '2.48.0': 'c1d98c156d30280478c58d40e82c90a21920f4d0ce5de83c1eb57ee2593c4399',
  // MUT-1418 (epic MUT-1404): expense_view_opened (portal): the view Expenses opened on.
  '2.49.0': '717059bffdd8b058ff601866691a08ca0f87dfa2ef289cae10aaf82c158219a0',
  // MUT-1432 (epic MUT-1404): empty_guide_shown, empty_guide_opened, empty_guide_hidden (portal); guide_opened gains source.
  '2.50.0': '060b6de79267aacb1fc3f5abf00faf9f25fd2f6de03993f956b1cd541aa57007',
  // MUT-1384 (epic MUT-1238): support_ask_opened, support_message_sent and support_reply_seen (portal and phone).
  '2.51.0': '5d78a17cb0d3b321e9ae8d80acee91116c29894600313a78faec261f4556f47a',
  // MUT-1423 (epic MUT-1402): bill_receipt_asked, bill_receipt_added and bill_receipt_later (portal); expense_view_opened gains filter.
  '2.52.0': '575bfbd12d4cdfd9b6b0071b8755389953655de14c1193a85a02f523141bf18e',
  // MUT-1420 (epic MUT-1402): expense_paid_answered (answer, source) and bill_term_days_changed (days), portal.
  '2.53.0': '39425ef213dfe7834866c6c24c7b0f39a3f05b9522b0780d0930f23513e3322e',
  // MUT-1473 (epic MUT-1402): payment_account_added (kind, source) and payment_account_picked (kind, surface, preselected), portal.
  '2.54.0': '263f5781a36fbb328627e15a09817ee94f77c283a51fe68f4dd928904e3566d5',
  // MUT-1469/1470/1474 (epic MUT-1402): the phone sends the bill receipt (how: scan | upload), paid answer, bill due days and payment account events too.
  '2.55.0': '695dc6297fec60d044192e0cb0c6a93eefe3bdf4199374ac2dabad7f61ad3bd1',
  // MUT-1475/1477 (epic MUT-1402): expense_paid_answered.source gains quick, payment_account_picked.place gains keypad (phone).
  '2.56.0': '2164775db53ead6120c561babb546477c24cd0eb6c16d9191e1f2e3b90489694',
  // MUT-1409 (epic MUT-1400): tax_identity_answered (business_type, at) and tax_identity_later (at), portal; the ask.business_type moment id.
  '2.57.0': 'b8073fc1ba6bdfaf38d8524c55f07c2d9ba3c22a05a50be4227ec0de31a274ac',
  // MUT-1220/1209 (epic MUT-1222): voice_onboarding_opened, voice_preview_played, voice_add_to_siri_tapped, voice_card_dismissed (phone); moment gains tip_voice and the six catalog tips, prompt_shown/prompt_answered tip gains them too. On top of 2.57.0 (MUT-1409), so the moment enum also keeps ask_business_type.
  '2.58.0': '4d0ff7ec0ed5e78c72645545d2dd254d81fe4614becd656b822376827dc1b635',
  // MUT-1408 (epic MUT-1400): client_search_used (matched_field, place), portal; on top of 2.58.0 (MUT-1209/1220 and MUT-1409's 2.57.0).
  '2.59.0': '2d3913eb6121f9e84446511b220d67a40329098fdc9b92ac8836306a16e15e9f',
  // MUT-1537 (epic MUT-1530): nav_bar_opened gains profile_kind; page_profile_switched, entries_sheet_opened, business_profile_prompt_action, invoice_inbox_opened, issue_document_started (phone); receipt_email_sheet_opened `menu` marked retired.
  '2.60.0': '52881784a3c444e07e79f13fa6699a871964a04ab8ef88879eb0a9656f2f7046',
  // MUT-1536: entries_sheet_opened.from gains grabber (the Capture bar's grabber opens the entries page).
  '2.61.0': '045ee83a6178f4e2a2310fd97a17f0472061d7b1cd2b2922a5501a003576d929',
  // MUT-1566 (epic MUT-1530/MUT-1534): expenses_place_opened (place), customer_statement_opened (phone); receipt_email_sheet_opened `strip` marked retired on the phone's Expenses page.
  '2.62.0': '89554f651b9f27632c828fd984c8f57d637a5291a124e2bb8cb168b612d1679f',
  // MUT-1256 (was 2.36.0 on this branch; renumbered twice as main moved on): conversion_recorded, expense_group_created, bill_created, invoicing_setup_completed, language_changed, home_view_changed, connect_approved, two_factor_enabled (portal only), before any code sends them.
  '2.63.0': '385b4bfd52b612ae3530c634a1ff67660c6ca50352541abaa177add77b2cdfe8',
  // MUT-1590 (epic MUT-1584): issued_document_action (portal, ios, android): action, doc_type, state, main.
  '2.64.0': '86b8c782f88ba01b93cdb9eac3c7e62542b27ca46fe8945ca105f43be68958b9',
  // MUT-1489 (epic MUT-1402): review_opened, review_item_opened, review_item_confirmed, review_item_rerouted, review_item_dismissed, review_undo (portal, ios, android).
  '2.65.0': '9b179ef6dcbe0cc32d9a39acbe4e5e04029c4f373b8603aa7a1ebb94e0f44157',
  // MUT-1578 (epic MUT-1404, plan mut-1580-1578): issues_elsewhere_info_opened, business_details_answered, payment_account_print_mark_moved (portal, ios, android).
  '2.66.0': '47835150a1020ef9e3dcaabee6fbfea29101a4b9acf5fcdd47092993e135b8fc',
  // MUT-1416 (epic MUT-1401): tax_identity_answered gains the optional `field` (business_type | activity), portal.
  '2.67.0': '147578a88f1d4f24e97a5e5acb3ff8aa32a75bb74f5b7e863acbfa7777476aea',
  // MUT-1580 (epic MUT-1404, plan mut-1580-1578): issue_document_transfer (portal, ios, android): doc_type, state, international, due_source, due_changed.
  '2.68.0': 'bd1d754f5f18071a8238f75f783b2e5f2e9022c6a3767f9ed28a523e4c3b8ebe',
  // MUT-1411 (epic MUT-1400): document_sent (portal, ios, android): channel.
  '2.69.0': 'de3d2c208dad5834418ae1d7e82cce2dfc64a71842688ec50acefc46accc81b7',
  // MUT-1414 (epic MUT-1401): income_recorded gains the optional `method` (cash | card | cheque | bank), portal.
  '2.70.0': '0598505ff8a905b1e349a81f44568ffee9638d09d6415a4f23381a808cca2f77',
  // MUT-1486: expense_view_opened.filter gains vat_period (the Date preset).
  '2.71.0': 'dd3b31013272e7fe447917d52de5126f495cdc75ab48df174589d565e47f3d20',
  // MUT-1412 (epic MUT-1400): client_drawer_opened, client_details_opened, client_number_set (source), tax_identity_edited (by), value_copied (field).
  '2.72.0': '07bf8b4f01a268b844db89e421e7b731dae95d3cc656059b4af6dd03dc2d5bbb',
  // MUT-1243 (epic MUT-1404): help_opened, help_topic_opened, help_search_used, help_topic_gap (portal); support_ask_opened and support_message_sent `door` gain page.
  '2.73.0': '4c7278952b0a81a489cfdd3fee8667d38c36bc89f7b2131c8e11e068c02e6631',
  // MUT-1621 (epic MUT-1400): client_created gains the optional `kind` (person | business).
  '2.74.0': '2d19a3b3ebe408f8abee762bb85c7244b2aa32a8d62e7a65bbdb6e76ed092b5a',
  // MUT-1421: receipt_kind_corrected (portal): from, to.
  '2.75.0': 'f1c5d74f27aea7e211ccb0e1867336c88b11e77636731dca4eb709d83f77c3b3',
  // MUT-1422: books_check_fix_opened and its twin gain the rules r10-r13 (2.76.0 is MUT-1443's).
  '2.77.0': '8e42b7da5b453eb00a51d78393869e1dd5a90dd9da55252e0da72edd447a7264',
  // MUT-1436 (epic MUT-1400): document_sent.channel gains sms (2.76.0 is reserved for MUT-1443).
  '2.78.0': '94df8b62f5a629b04bd7e7402d976e036702aa15fe950cdb6511fbce3e792fa9',
  // MUT-1443 (epic MUT-1401): cheque_recorded (place), cheque_read, cheque_state_changed, cheques_to_clear_opened (from).
  '2.79.0': 'd5995d6d09970c44dce1a952d32c0b841d6086d03c4ffbd2b08ea73e48d1a15a',
  // MUT-1577 / MUT-1387 (epic MUT-1404): help_opened, help_topic_opened, help_topic_gap gain the phone; language_changed gains from and source (and the phone); settings_opened, setting_info_opened (portal, ios, android).
  '2.80.0': 'dc76bba8c16c1cbcd08b17b1ea4b05c185a2b64d739ae6168807f0ebf03690a6',
  // MUT-1437 / MUT-1438 (epic MUT-1400): tax_identity_answered, tax_identity_later and client_search_used gain the phone (ios, android).
  '2.82.0': 'f2e6bfa94061b2ed7aff151990f827cf4e0a0f700932360ca28642820485ca36',
  // MUT-1451 (epic MUT-1400): client_documents_opened (layout), client_document_previewed (kind), client_documents_filtered (kind).
  '2.83.0': 'e01e75b06e02d6e875ff042c849bbaa1c52b73c7831c3a515eb2db9775482f06',
  // MUT-1582 (epic MUT-1400): customer_saved, send_after_issue_opened, send_after_issue_closed (portal); document_sent gains `recipients`.
  '2.84.0': '50d5b56b09f590db738cde6ca4e99897753225ba2135268f350e05328b865757',
  // MUT-1554: entries_sheet_opened.from gains swipe, chip and a11y_action (the feed sheet from the Capture bar, the Saved chip).
  '2.85.0': '6518c3e304ee66ca0c91f346f8b249852b194c6e3bfe6693714955586f903555',
  // MUT-1622 (epic MUT-1400): customer_saved, send_after_issue_opened, send_after_issue_closed gain the phone (ios, android). 2.85.0 is MUT-1554's.
  '2.86.0': '63928492ff2a3d5775b2cec56f92dbd63e6ad5b2cb8b0fef6bf9bbcb4c1872bc',
  // MUT-1651: needs_receipt_month_waived, needs_receipt_unwaived and no_receipt_bucket_opened (document-first money pages).
  '2.87.0': '01be4030b1d55628e6c8f4749ddee798bd6f73e5b99f83d3804ebe3cc17a988e',
  // MUT-1642
  '2.88.0': '501b3a319aeda6bb2e6a0049b180553ac4b71167ad70df9678cd278c1e437440',
  // MUT-1635 (epic MUT-1585): documents_list_filtered, document_preview_opened, documents_bulk_sent, documents_zip_downloaded, documents_zip_refused.
  '2.89.0': '0f84c2bca0ea2d1c58f6d5f39f4428d3466353aca07b286eaa6536d1d4f403be',
  // MUT-1657 (epic MUT-1404): profile_settings_opened (section, entry) and more_item_opened (item), portal, ios, android.
  '2.90.0': '96469234e0fef275d82cd7a2f989b2dd3a0d32c633e1952a462e0dc938c87008',
  // MUT-1245 (epic MUT-1238): support_call_picked (kind) and support_call_link_opened (portal and phone).
  '2.91.0': '688b529c1742165b519a28ee6fc1d9b5ce61826c8a1264c078043b23ae1871f6',
  // MUT-1663 (epic MUT-751): cohort on the six pilot events (billing opened, plans viewed, contact, first scan, first invoice, near cap). 2.95.0 is MUT-1696's.
  '2.93.0': '313c890729f6c1e0be747635f73dc9c497e8d96f38934ec7b32b8ab25a5e54ee',
  // MUT-1363/MUT-1364 (epic MUT-1362): review_also_in_opened (place); books_check_finding_applied and _dismissed gain rule r8; applied gains keep_side (here, other).
  '2.94.0': 'fbe3ca0083cb9966b5abb48546d9f8b9d9e717108fae2b5f4f742389eadabc15',
  // MUT-1696 (epic MUT-1101): notice_pilot_recap and notice_pilot_starter in the moment enums; pilot_recap_viewed place gains `sheet`.
  '2.95.0': '09c1228e035736492248f8f833bd18d40a7a58ce5d09cff3dcd35f9c39589721',
  // MUT-1615 (epic MUT-1611): letterhead_style_changed, letterhead_accent_changed, letterhead_signature_set, letterhead_preview_opened (portal).
  '2.98.0': 'd99285c516dd90f1d5ee720b1ddd268c92b063bb6db3761b97a5d29dd7f363e4',
  // MUT-1695 (epic MUT-1101): document_issued, document_issue_refused, receipt_filed, uniform_file_downloaded; `serverEvents` documents receipt_ai_read.
  '2.99.0': '0785c305503fe13397f395db2dd629471846cba6e8054ea363083e931910676c',
  // MUT-1694 (epic MUT-1101): the shared property `pilot_cohort`, stamped on every event of a pilot tester.
  '2.100.0': 'cfae4276d8266b6cabc5ac13859e12429fe6798b902f01a51e745483fe1351b3',
  // MUT-1654 (epic MUT-1650): books_check_window_changed {window}, portal only.
  '2.101.0': '00b2ca28f43f184f5770f8b434270ea48aeb68f6eb56a6e387c7e3667acfa542',
  // MUT-1358 (epic MUT-1369): statement_rows_moved (portal); statement_confirmed gains profiles. Renumbered from 2.99.0 onto mac-main's 2.101.0.
  '2.102.0': 'e1a7f074ed00baf006d674332edcc05284f802385fa15931a5026b26a58bbc23',
  // MUT-1523, MUT-1524, MUT-1455 (epic MUT-672): four guide ids in the guide enums; the empty Clients page joins the empty_guide events. Renumbered from 2.102.0 onto main's MUT-1358 contract.
  '2.103.0': 'df97498e2698434178654e3ed565c2613f3e744bbfdd3405ac7ff597be4c5a11',
  // MUT-1496 (epic MUT-1493): statement_view_changed, statement_file_opened, statement_preview_opened, statement_deleted (portal only). Renumbered from 2.103.0 onto mac-main's guides contract.
  '2.104.0': '47c260c77d666573609ce2dc7fab47e785a41d7ddaf9b3abaa6675f9f5aa86d1',
  // MUT-289 (epic MUT-1373): local_marker_clicked (action, place), portal, cookieless while signed out (ADR-511).
  '2.105.0': '2f34db55bbb129d8f46e128efb82d73abbe692a6b2f1988f616bf6a681cad3ea',
  // MUT-1455 (epic MUT-672): the empty Bills page joins the empty_guide events (page `bills`, guide `record_and_pay_a_bill`).
  '2.106.0': 'b4c198c211befa12d50269f24673a30927426428bc43e62e071be4440f12c36f',
  // MUT-1711 (epic MUT-1403, ADR-508): accountant_thread_opened (side, place), accountant_thread_message_sent (side, deferred),
  // accountant_thread_blocked (on), portal, ios, android; `serverEvents` documents accountant_thread_message (from, deferred).
  '2.107.0': 'dc246a03d2becfe370b51cf03156ccc4c52dcc150bc006a3e753871c3832a9c0',
  // MUT-1732 (epic MUT-1403): accountant_thread_started (place), portal, ios, android; `serverEvents` documents accountant_thread_notice (channel, outcome, deferred).
  '2.108.0': '8941c9c226105a6359da06caab042dd6680dfa9f77514485536a04308a58f1f4',
  // MUT-959: team_access_granted, portal (pinned late by MUT-1725: the 2.109.0 bump shipped without its pin).
  '2.109.0': '2c60cb729ed46bbb43f3fa80c3b37892b52b7af8f01f2dc77cc5cb5cea7d2e46',
  // MUT-1549: client_manager_set (cleared) and client_manager_reassigned (moved), portal only.
  '2.110.0': '36b19d1f19877d640ccc13c7181b1c6737c36d2d2881402af4384881b6215527',
  // MUT-1368 merge: the epic's branches each claimed 2.110.0 for their own events; the union is 2.111.0 (accountant_plan_subscribed, coverage_ending_viewed, office_set_up, office_member_invited, office_member_joined, team_access_granted, client_alert_routed, trial_started).
  '2.111.0': 'f354c54a723d4c03716eb22c448238f971d9da0d4966d1014ab019c954102b2b',
  // MUT-725, MUT-726, MUT-1739, MUT-1740 (epic MUT-713, ADR-513): `serverEvents` documents firm_brand_synced (dropped in 2.175.0, MUT-1883) (field_count, images_changed), firm_document_opened (doc_type, surface), firm_document_issued (doc_type, surface, managed_by), issuing_refused (reason, surface) and issuing_setup_changed (managed_by, field).
  '2.112.0': '5753eb2a873dc64866f33f9350197a3760e7bf9ed97928f480579031488c5e20',
  // MUT-727 (epic MUT-713): `events` documents malafat_fix_opened (item, source, place) and malafat_setup_returned (missing_before, missing_after).
  '2.113.0': '1bb71127ce5d0ee0c5d17d48323f5cf428c58ef3d7129b678685dc9be1e435fd',
  // MUT-1368 round 2: MUT-1725 (accountant_entry_recorded, accountant_entry_amended, accountant_write_switched), MUT-1726 (server client_customer_linked) and MUT-1727's events, merged as one version.
  '2.114.0': '64d1f2c9fbc45af454c94fb873c666a31bd13f9199ef45b3cdec174b77877267',
  // MUT-1029 (epic MUT-1027, ADR-525): suggestion_shown (place, count, mode), suggestion_accepted (place, rank, field) and expense_recorded.payee_source (where the vendor came from; `vendor` is a banned token).
  '2.115.0': '3f746ea55bd6837c4a92e27e71a49308720b4278fea168a91e7282c6f4844d83',
  // MUT-1665 (epic MUT-1402): books_check_window_changed gains the phone (ios, android).
  '2.116.0': 'c589c298be82396e06bf5ede5cf97b365777a98342fd27263dd8da0b96e9a39d',
  // MUT-1623 (epic MUT-1402): cheque_recorded gains on (bill_payment | expense) and read_differed (named amount_differed in the plan: `amount` is a banned token); cheque_read gains not_a_cheque and direction.
  '2.117.0': '7e6e4391a09270141b68f918e544c9370029f5da17de9a1437a02007c949bfe9',
  // MUT-1799 (epic MUT-1402): receipt_kind_corrected from/to and the review_item_* kind enums gain credit_note.
  '2.118.0': '3da6ed7775e4e446e79d0d38cd5ea94aed0f6d9a95b3c59083aa73f197543f9d',
  // MUT-469 (epic MUT-466): welcome_mail_sent (server).
  '2.119.0': '32aa4bc62b3a285ff9c4c7931c7d9dbccc3a5abfe51b82c0f899b7814e90a9f4',
  // MUT-1806 (epic MUT-466): welcome_mail_step_opened (portal).
  '2.120.0': 'a68759d7c553e04a8dcfb2786406cb9fa76dcc23906feecc06cd07d34eca0d83',
  // MUT-1356 (epic MUT-466, ADR-528): `serverEvents` documents card_trial_mail_sent (stage, locale).
  '2.121.0': '9fb955d4ef99e1219e5590860caeeab2bb953e9e198ba081f2b2bd5a22d35269',
  // MUT-1483 (epic MUT-1401): cheque_recorded.source gains email; `serverEvents` documents cheque_filed (direction).
  '2.122.0': 'baf7bd1714cbbbf4a4fe939d6b7c17da21a41ddad323b44929df85ac4146b86e',
  // MUT-1789 (epic MUT-1055): books_check_run gains the phone's outcome (done, failed, offline, timeout).
  '2.123.0': 'bbb0dd2ebfe2346ce842acfff1ae0d1feaad5b15c6e3f26b957b1b2fb0ce341f',
  // MUT-617 (epic MUT-1222, ADR-531): the four server push moments (push_receipts_ready, push_accountant_accepted, push_receipts_asked, push_period_ready) join moment_shown and moment_answered. Renumbered from 2.102.0, 2.119.0 and 2.121.0 onto mac-main's 2.123.0.
  '2.124.0': '092c44fcf378995e71508b5324274109bbfc59dbea671734f077349408f578cc',
  // MUT-1809 (epic MUT-1402): supplier_credit_suggested, supplier_credit_applied, credit_note_kept, supplier_credit_unapplied, supplier_credit_refused (portal).
  '2.125.0': 'f24f9a029b1b25517eb50592b86e070e8fea30b8bc08b4496b870821b86da9e2',
  // MUT-1819 (epic MUT-1403): the phone bar gains Messages for everyone and Clients for an accountant: nav_bar_opened.destination gains clients and messages, page_profile_switched.page gains messages, more_item_opened.item gains customers and income.
  '2.126.0': 'e85dd5476626e75057be12af482e2378be178d9dd647532d3912a43bcbc0301b',
  // MUT-1826 (epic MUT-1402): credit_note_kept gains partial (the note already had part applied).
  '2.127.0': '40e0c235c74890cfdd2789d6abd9f6c3948928963ad2e3ee2568d2dcb8bbb3bf',
  // MUT-1818 (epic MUT-1403): accountant_messages_pill_tapped (portal; unread).
  '2.128.0': '5796329408e835927a65d8378ef3a35d0bd45899d982fe1b49486b8e76d7b68a',
  // MUT-1481 (epic MUT-1401): document_issued gains payment_lines, paid_cash/bank/card/cheque/other, cash_change, cash_limit_warned.
  '2.129.0': '2f773979a91b8ad46b1155aa333ca6c911d150cf39dfa3dd92d5521e56044660',
  // MUT-1825 (epic MUT-1401): cheque_recorded gains other_bank and pays_owed, cheque_state_changed gains undo (portal; the phone follows).
  '2.130.0': '8936828a0ee88d5b768df7e25fce31601a93c215d727f67e5b79a059ff5d25d7',
  // MUT-1827 (epic MUT-1402): cheque_own_recorded and cheque_details_added (portal); payment_account_added.source gains cheque.
  '2.131.0': '212c243668fbf06bdda4c549951137b4680f0b6dce3b19e9ac240c54e453a048',
  // MUT-1361 (epic MUT-1369, ADR-536): `serverEvents` documents statement_ai_read (outcome, rows_sent, filled_count); statement_rows_moved gains ios and android (MUT-1360).
  '2.132.0': 'bf5b2add6774958f6fbde7022109b0604e7675cf5b152c0467e80137ac7a36bc',
  // MUT-1662 (epic MUT-1401): receivable_written_off (has_tax_invoice, partial) and receivable_write_off_undone (source).
  '2.133.0': '4b04a8fa6c0ccf4c6e6e54aa35d01e00ae15a7b2bc0fb2e857106574125ff62f',
  // MUT-1831 (epic MUT-1369): statement_confirmed gains linked_receipts (rows whose To-review receipt was approved as their expense).
  '2.134.0': '39352b8a9787c95e5bdfce3ce4095afa1757d443277ddfe318a45be8fc513d57',
  // MUT-1662 (epic MUT-1401, ADR-537): receivable_write_off_undone.source is undo only; `serverEvents` documents receivable_write_off_reopened (path).
  '2.135.0': '43687a8c1f346c1d176163c097df39ce2eddbb0fef0d1f7a58d0cb6f96f9b070',
  // MUT-1158 (epic MUT-432): `serverEvents` documents agent_access_switched (on, agents_disconnected).
  '2.136.0': 'b52e6b91cd92486110e9f449c5d517ce519428f3eaad4539f51267fcca752604',
  // MUT-1852 (epic MUT-466): `serverEvents` documents earlier_mail_sent (audience, locale), the one-time mail to earlier accounts.
  '2.137.0': '9bc60b74cc99fbca742b3c02831a9f72167e8a6ff7d68ac032f38bce4df9c1a2',
  // MUT-667 (epic MUT-566, ADR-544): document_issued gains currency_kind and rate_source; document_issue_refused gains currency_kind and the currency_not_supported / fx_rate_* codes; fx_rate_overridden (currency_kind, direction, far).
  '2.138.0': '928a229e5e2758c6429ffb3e8ebc062243d8c51b4562b535a00eb1e891942b22',
  // MUT-1866 (epic MUT-566, ADR-544): document_issued and document_issue_refused gain vat_treatment; the refusal codes gain zero_rated_needs_foreign_customer and vat_treatment_not_applicable; customer_saved gains foreign.
  '2.139.0': '300a0c32f49774193d5e4293fc4cc536e3ac17aea22d61556df126df3d35a3c4',
  // MUT-1853 (epic MUT-1401, ADR-541): tax details required: document_issue_refused.code += customer_tax_id_required, profile_tax_details_required; customer_saved += tax_id_added, abroad, where; tax_identity_answered.at += issue; customer_tax_id_required_shown, tax_details_required_shown, tax_details_owner_reminded, tax_details_reminder_opened; serverEvents.issuing_refused.reason += customer_tax_id_required. Renumbered onto MUT-1866's 2.139.0; `abroad` dropped, customer_saved.foreign (MUT-1866) says it.
  '2.140.0': 'e4257e7b5eeffe448df9b51090b56b4f9d6ae8b15d9dc8b12d858be981fae933',
  // MUT-1323 (epic MUT-566): period_downloaded.file gains vat_detailed (the detailed VAT report, PCN874).
  '2.141.0': 'e4feb28629721b5ab54788ca38adbce1c0af0ff8e29c1412ec676c32a24f32d7',
  // MUT-1902 (epic MUT-1884): Form 101: form101_invited (apps) and the employee's five server events.
  '2.142.0': 'e2b88c769a3374b2d171c015211b8bc4e8ce5c98558bd84a72a3a7d5937e3557',
  // MUT-1903 (epic MUT-1884): form101_review_opened and form101_defective_seen (apps); form101_accepted, form101_rejected (API).
  '2.143.0': '32ecb54638b7b69453241e49982b2913efc9cd6c84d3a1b12f259916d6820293',
  // MUT-1873 (epic MUT-1368): `serverEvents` documents office_write_notice_sent (locale), the one-time notice to client owners.
  '2.144.0': 'c2289d84615af4df7c03fd2648b727ecb6af936d95ae4dd69bfb68a62dfd88d5',
  // MUT-1598 (epic MUT-1586): document_history_opened, document_note_added, document_note_edited, document_note_deleted (apps); no text, name or amount.
  '2.145.0': '97f36a41f80d1f657e48a953d5b4443118d16f198a6dac3a0d9acfae77542e09',
  // MUT-1913 (epic MUT-1261): quick_surface_opened (via; ios, android), the app opened from a widget, the Quick Settings tile, the control or a lock-screen widget.
  '2.146.0': '37304138eaed9ad6abbc5f9b2efb7a23e79380c818fc4ca031e54edd7b3e2bf4',
  // MUT-1909 (epic MUT-1586): document_history_opened gains via (delivery, row): the Delivery fact's link or the History row.
  '2.147.0': 'c3ed4d9cf38dda83a7fd9c74755f85e8de5c2c723f5938edfecee0bad0935a89',
  // MUT-574 (epic MUT-566): allocation_number_checked (result, reason, entry, trigger, mismatch_*) and allocation_number_filled (entry, read_differed); never the number, a VAT number or an amount.
  '2.148.0': '83d4a4cda9c6189d046be92459ca7ad23e103786355ba195faca7fec0e72c0ec',
  // MUT-1929 (epic MUT-1928): more_item_opened.item gains the seven quick-entry tiles (issue_document, invoice, cheque_in, cheque_out, expense, statement, shortcuts); new phone event quick_entry_completed (item, outcome saved | cancelled).
  '2.149.0': '9803184438cb182cd7007047c32836236e400ce30bb4a953e360f48792a25aaf',
  // MUT-1936, MUT-1937 (epic MUT-1928): issue_document_started.from gains more and capture; expenses_place_opened gains from (expenses | more); cheques_to_clear_opened.from gains more.
  '2.150.0': 'e3218dd3f8e2871cda8d09bce048a2c1f18633951440ebc92ccfb3ab259ae892',
  // MUT-1930 (epic MUT-1928): invoice_inbox_opened.from gains more (the ✦ More sheet's Invoice tile).
  '2.151.0': '41d7f52b720badfa232cd3ad6a395bac3da729020da2e69e9b429fe062a34e16',
  // MUT-1966 (MUT-1951, epic MUT-566): allocation_skipped_shown, issue_client_form_opened, issue_client_form_closed; document_issued gains allocation_skipped; customer_saved gains opened_from.
  '2.152.0': '8bef567a14fe69c74dd7acc5ae07f7a8fef53749aea66a4a4862655051d529d3',
  // MUT-1964 (MUT-1949, epic MUT-566): invoicing_identity_shown, invoicing_identity_change_opened (Invoicing step 1 reads the business details).
  '2.153.0': '79d42692f0f6e543abe1d6fb0634b07cc674dc9183749166e0cf046cd6bdc054',
  // MUT-1957 (epic MUT-566, ADR-558): money_next_step_shown, money_next_step_acted (apps); income_recorded gains next_state.
  '2.154.0': 'fac9950964a493f49048c335137779cb7b6cb3531da86a6118e4d9cbae136475',
  // MUT-1952 part 2 (epic MUT-566, ADR-560): issue_refusal_action, issue_help_opened, issue_help_sent, issue_help_not_sent, issue_allocation_decision; document_issue_refused.code lists every code the issue path answers.
  '2.155.0': '10fc3bcb57985fbe9da8280d4be778ecd160a2da6fd2721614cdd0c8b944dccb',
  // MUT-1988 (epic MUT-1986, ADR-562): section_add_opened, list_filtered, expenses_tab_opened (phone); more_item_opened and quick_entry_completed gain entry_point and choose_photo; documents_list_filtered gains has_period, has_range, has_payer, via.
  '2.156.0': '36ff903cf2c38f8b3e74b302de7ce63857fb47a567f2778faef89a04e435bd90',
  // MUT-1714 (epic MUT-1403): accountant_thread_message_sent gains has_file (the file on a conversation message; the clients send it with MUT-1999 and MUT-2000).
  '2.157.0': '11c113dbd352915d5d08003ff1159f6f699f8025eda966e6d01b215e064cd77d',
  // MUT-1995: push_form101_sent joins the moment enum on moment_shown and moment_answered.
  '2.158.0': 'ab02aeabc0b3185f679241aaf5674b331f19d2662b895209b07686d397fb8046',
  // MUT-2004 (epic MUT-566, ADR-566): issue_allocation_decision gains where (drawer | issue_all).
  '2.159.0': '96ac30c77dc049f3d0ed2961f572421dfe7ef8c9ba89d7dafe38c9bc476ff8ec',
  // MUT-1969 (epic MUT-566): customer_saved.where gains picker (the full Add client form opened from a client picker).
  '2.160.0': '3b6b950afbed89ded76c553de0d589bcf2dd46cda5180a9ce686ec166a50cf9a',
  // MUT-1939 (epic MUT-566): more_item_opened and quick_entry_completed gain item allocation_check (the phone's allocation number tile).
  '2.161.0': 'd1091caa377f2b69f8b568d8fba5517d420cd947eeb91cfbe7992e8affa8af7a',
  // MUT-864 (epic MUT-566): issue_held_panel_opened, Issue all's held-items panel.
  '2.162.0': 'ecedd847e3e66e38b07584660674efd8ee06c5d8e0ae2feb9c1d640eca0ba579',
  // MUT-2028 (epic MUT-2025): income_recorded gains vat_mode (included | plus_vat) on an Owed where the VAT choice was shown.
  '2.163.0': '3edd0682722afc9276b33868aaac65c6edaa6bf11a92ab66ac41fe677153558c',
  // MUT-2069 (epic MUT-2025, layout C): money_list_viewed, money_bucket_opened, bill_suggestion_acted; income_view_opened documents on the phone.
  '2.164.0': 'b371b584a2562784a2353b6c47e24f1f3e145fab9c4a2ec7be2ba30aed315c7a',
  // MUT-2001 (epic MUT-1403): accountant_request_sent, accountant_request_answered, accountant_invite_answered; push_accountant_request and push_accountant_request_accepted join the moment enum.
  '2.165.0': 'dd89f39b74de25e8bcfe5503d4d0eec9ad2e6cf19ff40fa832185fc0f7c9b508',
  // MUT-1999 (MUT-1427 S4b): accountant_thread_message_sent gains source (upload | document).
  '2.166.0': '7ebf07faa90bc2708ffbf5bf527a7d3b663568b0b0809b7117f2c069cda6fab4',
  // MUT-1975 (epic MUT-1588, ADR-627): doc_type quote on every document event; document_issued gains valid_days and the quote_* convert properties; issued_document_action gains convert and cancel.
  '2.167.0': 'f3a0bf52cd3cd2f252e2ec882896d2814ffa216aa86ed9fea46d5691f01312ce',
  // MUT-1944 / MUT-2079 / MUT-213 (epic MUT-1372): quick_entry_completed gains the portal emitter; outbox_settled_by_lookup and session_cache_expired_offline (phone).
  '2.168.0': '89b044b2c9c065b7b87e2251ceadd98c8f3ce5b5f5c15883e3d0dcd08f922458',
  // MUT-1716 (epic MUT-1101): pilot_cohort and cohort gain operator (the operator's own accounts, shown apart from testers).
  '2.169.0': '7aaa791948109fc7474cc884b2404a540566cae361632c886100a2aa0feceafd',
  // MUT-1575 (epic MUT-989, ADR-628): payroll_payslip_read, payroll_salary_expense_confirmed and the payslip-filed events.
  '2.170.0': '8b4ee2a30dba029112ba3b4f86a3268be9c56f05b4661e7dc3395a0a08c21a43',
  // MUT-1935 (epic MUT-1928): more_item_opened.item describes the portal's allocation_check tile.
  '2.171.0': '38edf75711001358c2bd664b8772d899c444034f1327308d5e71f052a006b46a',
  // MUT-2043 (epic MUT-2041): the business Home's events (app_opened, home_*, record_sheet_*, bell_*); expense_recorded.source, nav_bar_opened.destination home, more_item_opened.item messages. MUT-2083 (the 2044 phone builder's ask, still unreleased): page_profile_switched.page gains home, record_sheet_opened.source gains check_in, expense_recorded.source gains siri and share (the phone builders' asks).
  '2.172.0': '6a9d3d7547948cf7235b09e7f17589d0083d0ff7000ff94ae86fb566b6b38eb4',
  // MUT-1647: `serverEvents` documents ai_read_limit_reached (plan, window); ai_consent_answered (answer, at, approach); ask_receipt_ai_start, _review and _home join the moment enum.
  '2.173.0': 'c4481b3a9a72bdb55c7001c006c5b1ddb6ce99cd417222c638b4fc2b52e28071',
  '2.174.0': '161a80cd026767bd9782f4b6fd46d474035091e9ea51afeacb9d6c3337a8887f',
  // MUT-1883 (ADR-542): `serverEvents` drops firm_brand_synced: Malafat's brand-pack push is retired (410), nothing sends it.
  '2.175.0': '08917c16c0bad65d35a04a68815fa53d6f9777371771edda15a058d64fefdaf7',
  // MUT-1883 (ADR-542): `events` adds brand_saved (tab, fields); malafat_fix_opened gains fix_in and the contact and tax_identity items; profile_settings_opened gains the brand section.
  '2.176.0': '86e8ca45fdbb707960e12e3e78778ba4d5de179f56426a701c61799cbc3751db',
  // MUT-1812 (epic MUT-1402): the five supplier-credit events (suggested, applied, kept, unapplied, refused) add the phone (ios, android) as emitters.
  '2.177.0': '2c54e9ff4bb4924119a2d9e3764817c61d3ede30350a82dda0dd49e092c01e59',
  // MUT-1833 (epic MUT-1402): cheque_recorded gains `queued` (the phone's offline save, sent once the server has it).
  '2.178.0': '44408925aaf9ec354aa739df696d47d6c535d89bf38da69bae2041e1f25d8ebd',
  // MUT-1796 (epic MUT-1402): `events` adds vat_at_risk_shown (state, count_bucket, period_kind), _opened (place), _add (channel), _later and _cleared; books_check_finding_applied and _dismissed gain rules r14 to r17.
  '2.179.0': 'ef2efabca908009496638a6aafc977d1db3cd4b7ecc8a5e50cc19c1989a6de85',
  // MUT-2117 / MUT-2118 (epic MUT-1402): review_suggestion_shown (rule r13, r18-r21); books_check_finding_applied and _dismissed gain the rules r18-r21.
  '2.180.0': '4cc56a53608bd0a9bed469168f312722bba724d658ac5695a9a46608ceddff9d',
  // MUT-2151 (epic MUT-2132, ADR-637): issue_document_started gains the portal, the issue-first `from` places and suggested_source; document_issued gains type_source, type_kept, suggested_type and buyer_step (`customer` is a banned token); record_without_document_tapped and issue_type_changed.
  '2.181.0': '11170cccdabf50b6a2af2ff8811906bd474af6a608020e096a15da903e39fc77',
  // MUT-2152 (epic MUT-2132): document_next_step_shown (from_type, to_type, others_count, business_type), document_next_step_taken (from_type, to_type, action, main, via) and document_chain_opened (from_type, to_type, position); portal, ios, android.
  '2.182.0': 'c6cc22a3e9331015ca740eed84eb14e7d59ed87a86a732d59a61a71b2f2f53bc',
  // MUT-2121 (epic MUT-2120): personal_hidden, personal_shown and default_profile_chosen (kind, source); portal, ios, android.
  '2.183.0': '2601153dfe4813c032b8fb5affb2e3388180f123bc8ecbc2741969e4cbd3ace7',
  // MUT-2135 (epic MUT-2085): home_review_group_opened (group), portal.
  '2.184.0': 'd8cd0587fe53e0763a615f4e7c388d3a42760c83f2f747caecc0e20784e4a4dc',
  // MUT-2167 / MUT-2168 (epic MUT-2132, ADR-642): document_issued gains applies_to_type (receipt, transaction_invoice); the issue refusals gain amount_mismatch, receipt_pays_invoice, receipt_reversed, receipt_already_documented and request_settled.
  '2.185.0': '3a3622df2c35166621c5ddec36d7e7f20d8cee5c577d656a838de22560f3a614',
  // MUT-2145 (epic MUT-2131): home_viewed and home_document_opened gain the portal (home_document_opened gains direction); home_customer_opened, portal.
  '2.186.0': '9e61f80b162790283e3397014dfe3367148009ae5b2e73c348f8a17226975005',
  // MUT-2175 (epic MUT-2175): paper_linked, paper_unlinked and linked_documents_opened; portal, ios, android.
  '2.187.0': '644e42eeaf3c2e815808a3415b019943eed0bdf5f2497ca039470e994b59c59e',
  // MUT-2143 (epic MUT-2133): document_types_setting_changed; document_issued gains prices_shown, lines_prefilled, unit_kind.
  '2.188.0': '4a2df62daa12c4290e21a10dc814fc0a717d78f05b31545956be4f73f1bd7602',
  // MUT-2171 (epic MUT-2133): issue_more_types_opened; document_issued gains lines_edited, lines_count, type_offer; issued_document_action gains cancel_note.
  '2.189.0': 'e2b11233d4ff76517a4bacdd9f906422a68af3701aa0b650be3d69fde852806e',
  // MUT-2146 (epic MUT-2131, ADR-641): home_figures_revealed and home_figures_hidden {how}, never an amount.
  '2.190.0': '451aa78ea539063fdf0e4e9303f202db231df4f4fa731d7f5c8fa73c9e69d0fa',
  '2.191.0': '4a6c2e667ea2035e25070f40c8cb7a2e7a5adcae5af2399f9f787d21f66a2c06',
  // MUT-2090 (epic MUT-2085): home_add_action (action, due) and statement_day_set (source_before, to), portal.
  '2.192.0': '8ddbca10e2dd11905c92a810fa04b4bdb7d34420df06024e42cf576d42a156fd',
  // MUT-2164 (epic MUT-2085): home_statement_tapped {state}; statement_day_set and home_add_action also ios and android; home_viewed gains late_statements.
  '2.193.0': '9e59bbfd67e870b2561db6c566df463a0f6d00e15159ce6d2c1861785235d56d',
  // Basel 2026-12-18 (Hide Personal): setting_info_opened gains hide_personal; portal, ios, android.
  '2.194.0': '23d443b6297950585d47ac3aa11fa660315c9b98162fb2af52087113597a044b',
  // MUT-2091 (epic MUT-2086): books_check_record_opened, _edited, _deleted, _removed; portal, ios, android.
  '2.195.0': 'eb02d9ddb66d05790fd0e59f0daaf35e4f314065a9cd08625a1cecc9feb8680f',
  '2.196.0': 'de5585d78b58df131eabdc329f0b2d2fdea2ee3879a0832bcedaac64eeddb8ce',
  // MUT-2073 (epic MUT-1404): money_bucket_opened gains bucket to_review (Income's State filter).
  '2.197.0': 'a70ece2a598f8d20d41ae6db6b54a9d7a8c1b6d212c5354c073125fc220b85d8',
  // MUT-2227 (epic MUT-1404): money_list_viewed gains state to_review (Income's To review in place).
  '2.198.0': '0c0bf14f834c8e040aacbecefa8f20b027615bea36523a31153b374a7146ded1',
  // MUT-2150: expense_view_opened gains layout and view documents; review_opened's place is sent by the Expenses and Income lines.
  '2.200.0': '99c5b9688a352d0614f0e21d376385f653a88e19fcba032f4e63e43252852964',
  // MUT-2136 (epic MUT-1402): category_created {place, group}, category_offer_applied, categories_review_shown|completed|skipped, expense_client_switch_toggled; portal, ios, android.
  '2.201.0': '012b69539863cddbf75cd96a273c52f6132b4677d4cbde69dbe2c2bf178aed4a',
  // MUT-2138: category_created place gains bill.
  '2.202.0': 'f179c76bd4d2e1fe56620adea0b05316dae5566fad22858b1df82fa530342aa0',
  // MUT-2020, 2021, 2022 (epic MUT-2248): landing_page_viewed, landing_tool_* and landing_app_cta_seen / landing_store_tapped; landing_cta_clicked gains from tool|feature|blog and placement.
  '2.203.0': 'f93edf9324b138008416fc1fc9fe0f18bbcd67f7d3873495e1b7f2beb2ac284f',
  // Integration of epic MUT-2005 (one bump over the site tools' 2.203.0): MUT-2056 has_order_ref; MUT-2006/2212 customer_reminder_sent (place) and server customer_reminded; MUT-2007/2217 saved_item_created|archived|picked (from, source suggestion); MUT-2010/2214 quote_link_created, quote_marked_accepted, quote_page_viewed, quote_accept_clicked, server quote_accepted|quote_link_viewed; MUT-2012/2224 business_paper_* (shared gains channel); MUT-2008/2219 document_repeat_*, from_repeat, interval an integer, refusal code repeat_already_issued; MUT-2057 server cheque_bounced, phone cheque_bounce_sheet_opened; MUT-2009 server contacts_import_started|finished; MUT-2211 server list_exported; MUT-2017 document_history_opened.has_iqr; bucket values snake_case.
  '2.204.0': '95f8aadc121da72c1b66e9021d33bcbb9eef0052064715fa28174525ceb6174b',
  // Integration of epic MUT-2005, pass three (one bump): MUT-2274 pay_methods_changed {scope, count, has_bank}, has_pay_methods on customer_reminder_sent and serverEvents.customer_reminded, serverEvents pay_page_opened and pay_method_used; the gaps: saved_item_created.source after_issue, document_repeat_set.interval 3 and from issue|offer, document_repeat_offer_declined.
  '2.205.0': 'ea63cfdea6094cb87ff61724a44b2aa8d98f4c9f803b8d77ecee0e4129bdc462',
  // Release blockers 2026-12-18: moment_shown and moment_answered list push_business_paper_expiring and push_quote_accepted (catalog 1.14.0). The phone's fixture must carry the same bytes.
  '2.206.0': 'c88b0736f1d095d754232c86343825d5fa4836afeecdeebdbc79f2a82b882f9f',
  // MUT-2260 (epic MUT-2248): the home counts landing_page_viewed (page_kind home); its hero's app action is landing_app_cta_seen / landing_store_tapped from home (placement home).
  '2.207.0': '9f36d7416f27aacf8eacd09fee94a40d70018d5a79e8b6c0fc241fe77e4fec16',
  // MUT-2265 (epic MUT-2248): landing_page_viewed, landing_tool_result_shown, landing_store_tapped and landing_cta_clicked gain ref_kind and ai_source (referrer class, never the referrer).
  '2.208.0': '3e7f990784b91f2e4d6d86506a0f495f1da34cfb36e7657d1083a00e7724e4eb',
  // MUT-2298 (epic MUT-2105): brand_page_layout_opened|saved|reset on the portal and the phone; letterhead_preview_opened gains source (letterhead | page_layout) and the phone emitters.
  '2.209.0': '80d4402a0afceec6e6fbfee6fde381986d5e57783ada8549d225c3bb69bd948e',
  // MUT-2275 (epic MUT-2005): has_pay_methods on customer_reminder_sent and server customer_reminded now reads this send's ticks (a descriptive bump; no new property). The phone's fixture must carry the same bytes (MUT-2278).
  '2.210.0': '3d48c82931be96e0595f0f1d26ef85c55c499538c6f6c6144f298a729ead284c',
  // MUT-2266 (epic MUT-2248, ADR-703): `serverEvents` documents site_signup_attributed (from, tool, lang, ref_kind, ai_source, utm_campaign), once per site-attributed account. MUT-2267: app_first_opened gains optional install_source (site|store|other) and install_from (home|tool|feature|blog|answer). The phone's fixture must carry the same bytes.
  '2.211.0': '00cefa91ff2dd73e8f3676ee25ef52fcddd1c0070bc204d4b619877d4bc637c5',
  // MUT-1956 (epic MUT-566, ADR-558, option A): customer_step_shown|done|closed on the portal and the phone; document_issued.buyer_step gains none and is sent on every issue. The phone's fixture must carry the same bytes.
  '2.212.0': '29c74b3f02a43da2dbc875a826b2eb8bcd8240130a9b871c98654db3d578cd8c',
  // MUT-1956 round 2 (S4): document_issue_refused and its sibling code lists gain customer_or_skip_required (422 CUSTOMER_OR_SKIP_REQUIRED). The phone's fixture must carry the same bytes.
  '2.213.0': 'd33e3018924a0bed1b44f1cc76efb105577cfe75a0b153f0f669203314417e7d',
  // MUT-1955 (epic MUT-566, pick B+C): document_currency_changed (from_kind, to_kind, via, doc_type) and document_currency_locked_shown (source, doc_type) on the portal and the phone; document_issued gains currency_chosen. The phone's fixture must carry the same bytes.
  '2.214.0': 'f4623cc5925a767689dd3c27ba601b5d7369d9a26feaca07c52d4e8718f46a1e',
  // MUT-2236 (epic MUT-2232, ADR-708): agent_expense_reviewed (confirm, confirm_all, delete; count) and home_review_group_opened gains group agent and the phone as an emitter.
  '2.215.0': '7d3be1afbe40f46b498bf173968110660f44e28a4da72867e6109479e0debef7',
  // BAR-77 (ADR-720, ADR-721): passkey_offer_shown, passkey_offer_accepted, passkey_offer_dismissed (portal); serverEvents signed_in (method, platform), passkey_sign_in_success, passkey_sign_in_cancelled, passkey_sign_in_unfinished, passkey_fallback_used.
  '2.216.0': '2d1e8391da7a6aa19e0e7d841a8a9819a39da6f9572aa0e0d6037eaf3712ccd3',
  // BAR-76 (epic BAR-37): plan_cap_reached gains place (new_profile_row, plan_change) and plan_upgrade_chosen gains place (new_profile_row): the business count by plan. Portal only.
  '2.217.0': 'd27c56117e23f712f9d613af4dba971543449f8fdfa50be67bb6ba256515a939',
  // BAR-69 (epic BAR-37): team_access_lost (trigger refused | background) on the portal and the phone. The phone's fixture must carry the same bytes.
  '2.218.0': 'fe060d76fdf8d329f1ac1affa250c61ef0101aed5ca46051189a4feb66319e73',
  // BAR-85 (epic BAR-37): serverEvents team_change_confirmed (method) and team_change_confirm_cancelled; no client sends them.
  '2.219.0': '41484d8d7e5d90c6211b39df8bddf711f762e9d1cfd01245b1cd425701ede653',
  // MUT-2318 (epic MUT-2316, ADR-724): sign_in_method_chosen (method, again) and signup_submitted (marketing_opt_in) on the portal and the phone; serverEvents marketing_email_consent_changed (choice, source, surface). The phone's fixture must carry the same bytes.
  '2.220.0': '35d793e4878fa877c80991461f4f4f048a0d2caf6bf7808d9e549014189509ac',
  // MUT-2322 (epic MUT-2321): serverEvents collection_sequence_started (trigger), collection_sequence_paused (reason), collection_sequence_resumed (by), collection_sequence_ended (reason, stage_reached), collection_step_sent (stage, channel, days_late_bucket, is_manual_remind), collection_attempt_logged (channel); home_card_shown and home_card_tapped gain type collection_step_due. The phone's fixture must carry the same bytes.
  '2.221.0': 'edef6d0fd91860be26cf829b41c5a3bb64b141b1cf5d5e1b83b048112f5b68d4',
  // MUT-2323 (epic MUT-2321): serverEvents collection_case_ready, collection_case_acted, collection_case_dismissed (days), collection_evidence_added (kind); home_card_shown and home_card_tapped gain type collection_case_ready. The phone's fixture must carry the same bytes.
  '2.222.0': 'fa8c38c896f22e1cfd12d2e45388a37b220f8106f1e1bfbb8c6aa51773b41761',
  // MUT-2333 (epic MUT-2321): serverEvents collection_case_exported (evidence_bucket, language) and collection_letter_printed (stage, language); no client sends them.
  '2.223.0': '7e67d7cfa0a983ac3543b0c51347ce6db803181b7d7c87b5ad229ebf7590f65d',
  // MUT-2314 (epic MUT-2310): current_profile_switched (source, profile_kind, visible_profiles), profile_tag_tapped (page, profile_kind), intake_profile_picked (flow, differs_from_current, profile_kind), phone only; page_profile_switched is retired with ONE_PROFILE on. The phone's fixture must carry the same bytes (MUT-2312).
  '2.224.0': 'fe4799f3b7fb414eb0375d5253e4dd82f6b0b39b64ea107d0a8b9224d65f24b1',
  // MUT-2338 (epic MUT-2321): serverEvents collection_level_set (level, source); collection_sequence_started gains level.
  '2.225.0': 'f83d8ff25e360bc23f837c5224a0b6a18f0566b60cd297e198c91d7cb0958303',
  // MUT-2341: serverEvents home_item_dismissed (item, count_bucket) and home_item_undismissed (item); Home card type collection_steps_due.
  '2.226.0': '87cc92e9b9f3566608db4c744f79e97afb5f4a9cb8dd2fef3ae600613028a283',
  // MUT-2339: serverEvents collection_push_sent (count_bucket).
  '2.227.0': '0046d18dcc77aa6ab2ae40f1ab5f8ebef99cec7016e135a7416b1b17b374b2ac',
  // MUT-2375 (epic MUT-2316, ADR-728): marketing_email_consent_changed gains source by_accountant|by_operator|by_malafat and surface malafat. The phone's fixture must carry the same bytes.
  '2.228.0': 'a1bfa284bd1c2d2d38d4deba3052085ddf02b84a389a17e5e2290f50ca90a286',

  // MUT-2324: the portal's and phone's Collections events (todo row, chase card, start, level, push opened).
  '2.229.0': 'a75112560512e978ff0ccbb69137fcc1fad4133a12ae0145e127c89b863a300e',
  // MUT-2377 (epic MUT-2316, ADR-728): marketing_email_consent_changed gains source setup_page. The phone's fixture must carry the same bytes.
  '2.230.0': '588940422689b6e3885157fdbd11eb6d5ad6b9e7ec17227e4c690714c2faaa0b',
  // MUT-2381 (epic MUT-2316, ADR-724): serverEvents marketing_ask (step, surface); marketing_email_consent_changed gains source signup_ask; moment_shown and moment_answered list ask_marketing_email. The phone's fixture must carry the same bytes.
  '2.231.0': 'd794a9d2f6a3194a411f329cabf34d30b2e0aac287eb4bcf08839046d8c2dc17',
  // MUT-2051 (epic MUT-2048): serverEvents mail_one_click_unsubscribed (mail).
  '2.232.0': 'cece83f05b4fe4c51f976f38f0d3d992aecbbc61d1d12a4e00044581e2c6e9b6',
  // MUT-2386 (epic MUT-2025, ADR-730): undocumented_shown_changed (page, on). The phone's fixture must carry the same bytes.
  '2.233.0': 'ddd785fb9268990486d35b0e940eca6991d7e675225c07b11d680485039d7b53',
  // MUT-1918 (ADR-732): serverEvents signed_in and passkey_sign_in_success gain os (ios, android) with platform app.
  '2.234.0': '36f16895167c5e26236ff68fa0431b2cfb3136836c99bcc630fdff1505dd5b6b',
  // BAR-69 release fix: team_access_lost's trigger wording names no API path (the bundle check refuses one). Wording only; the phone's fixture must carry the same bytes.
  '2.235.0': '828ae24ae7983cb30a361bac5c7e54115fb0d74fcebaffa03385aaccfc48b329',
  '2.238.0': '418a5465f35d79f687d8cb3b857668ad290ae3be32f86ad7f2977dad39730f61',
  '2.239.0': '8b32d3c42afba03cfa7523640549e60e2d350c4201fb77c4b16937705f03d784',
  // MUT-2423 (epic MUT-2343): brand_logo_changed (action, place, shrunk) on the phone. The phone's fixture must carry the same bytes.
  '2.240.0': 'e6cfe81cfbd524aa143dd4bd665b9f06da4599c2242b2469d01a9d3a975fd065',
  '2.241.0': 'ee27670f87d219481c2490c777651e143cf637133eb849f9d9b6374219047806',
  '2.242.0': 'e8fdcd12677c23c25c9872389b55c7995e54c73328b6bcd91ca9b7373d019839',
  '2.243.0': 'efa50fda18ad1fb2f8ccee5bb0dadc2daccbc4128b30b00ae793087a695836ae',
  // MUT-1288 (epic MUT-1277): the ledger views' seven events (portal); more_item_opened.item gains ledger.
  '2.244.0': '917b4948b5b81ff3973e5d2248760dacc8ad73c85712abe950ea47f085369202',
  // MUT-2415 (epic MUT-2343): bill_edited, bill_deleted, tax_authority_connect_started/_finished, tax_authority_disconnected; bill_created and expense_decided add the phone; new bill, to_approve and Home card values. The phone's fixture must carry the same bytes.
  '2.245.0': 'bcc56decb6147e2385a12caf5c18b7a11e7d31ca9bfc6596fd8e57fd2c9fef97',
  // MUT-1456 (epic MUT-1462, ADR-475): project_created (has_buyer: `customer` and `client` are banned tokens), project_entry_added (source, count), project_suggestion_tapped (phone). The phone's fixture must carry the same bytes.
  '2.246.0': '4dfd90b7f0195286278ebdf5d7c951f2b3ad4b8baeb66a563ca66505f12a977d',
  // MUT-1391 (epic MUT-432, ADR-746): claude_review_opened (portal, ios, android); home_review_group_opened.group gains claude; moment_shown and moment_answered list push_claude_review (catalog 1.16.0);
  // `serverEvents` documents claude_review_confirmed (rows, profiles, changed_from_suggestion), claude_review_undone and claude_review_expired. The phone's fixture must carry the same bytes (MUT-1393). 2.242.0 is MUT-1456's.
  '2.247.0': '08625e1496605e0bffe75a0e972bc2346899960f756675b11305e069703a3e47',
  // MUT-2052 (epic MUT-2048): serverEvents mail_sent, mail_link_clicked (link) and mail_converted (days), each with mail, campaign and feature. The phone's fixture must carry the same bytes.
  '2.248.0': 'd541cd2a797b2d1241ccc8ade7fd1d89f0c4cbc957c4cdd20512e7b8bfa5e706',
  // MUT-2053 (epic MUT-2048): five more features on mail_sent, mail_link_clicked and mail_converted, `weekly_guide` on mail_one_click_unsubscribed. The phone's fixture must carry the same bytes.
  '2.249.0': '73851a7f1bbc0c8a45fb9948f53cc47fbc1ab125f60ca2ff7838c36f0f540ab4',
  // MUT-2054 (epic MUT-2048): mail_prefs_changed gains `weekly_guide`, `phone_settings` and the phone; setting_info_opened gains marketing_email and weekly_guide.
  '2.250.0': '0d387a2a23713160623445ac0858fc72d8864950f82a4498ca5f07e278817eab',
  // MUT-2258 (epic MUT-2250, ADR-661): serverEvents review_item_created {kind, via} and review_decided {outcome, source, days_open}.
  '2.251.0': '05fdc97079146befedf65127abf8c259a0e1e77497439f5d91bea72136da449d',
  // MUT-2259 (epic MUT-2250): serverEvents review_notice_sent {reason, open}.
  '2.252.0': '64aaaa3ed781dc302865bfb57f9fc23c8568a02d753a59da20c7442e6630900f',
  // MUT-2270 (epic MUT-2250): the reviewer's page: review_list_opened, review_desk_item_opened, review_answered, review_approved, review_changes_asked, review_confirmed, review_decision_undone.
  '2.253.0': '5fce79febcea4837b14d6c96cabf0e9fa2bec9f60ec9b10d54e08a506fd1ac0a',
  // MUT-2271 (epic MUT-2250): operator_review_created {kind} (portal).
  '2.254.0': '73dbec338c20d61cf12176554aae9dbe157d5d79d190aef8d2a479d191e6d318',
  // Merge of MUT-2271 (2.251.0 to 2.254.0 above) with MUT-2434 (receipt_deleted, documents_zip_prepared, period_downloaded.file documents; its seconds_bucket values renamed to snake_case), one bump.
  '2.255.0': '4f0d78f3e29f23101260dd031a54571a433baf483cd200eaf5d43978fe3f6f32',
  // MUT-1520 (epic MUT-1513): the budget_* events and fiscal_year_set; `budget` on more_item_opened and category_created, `categories` on expense_view_opened (portal).
  '2.257.0': '325e1d5fd035654b9ecd2c697859eb07f6e09a4d6c278914d0c82352a207dfe3',
  // MUT-1563 (epic MUT-1561, ADR-747): document_inquiry_composer_opened, _sent, _opened, _replied, _closed (portal, ios, android); serverEvents document_inquiry_created, document_inquiry_capped. The phone's fixture must carry the same bytes.
  '2.258.0': 'f7786e751a8640c3481dc5c29a374ad7511157929c34071b4e01741cbed15b40',
  // MUT-2470 (epic MUT-1462): expense_event_created {has_end}, expense_event_viewed, expense_event_entry_marked {mark} (portal, ios, android); more_item_opened.item gains events; expense_group_created deprecated. The phone's fixture must carry the same bytes (MUT-2473).
  '2.259.0': '2bcd4bfbf62309f96ed67ec4e5a2b8b85d198320536dd440dc9754a7e31b7f08',
  // MUT-2347 (epic MUT-1493): statement_view_changed, _file_opened, _preview_opened, _deleted gain ios and android; view gains shelves and page, place and source gain page. The phone's fixture must carry the same bytes.
  '2.260.0': '63e0278bd17691c59e6aaff35be1a02c14e1378b59cbe1f2f089e4d9a71fd38f',
  // MUT-1497 (epic MUT-1493): expenses_place_opened.place gains statements. The phone's fixture must carry the same bytes.
  '2.261.0': 'e7eca8d9ed8d1abd9830e76792064847f91295ccff7eb1672b5848bdf9aa0cbb',
  // MUT-1837 (epic MUT-1540): desk_search_result_opened {kind, matched_field} (portal, ios, android); MUT-1838 and MUT-1839 send it.
  '2.262.0': '75ca5be3edddd6f8c9a1b13d757afe377e2768ac0d2c14c16bdc12195732aaf2',
  // MUT-1396: `serverEvents` documents the support desk's seven events, which the API now sends itself.
  '2.263.0': '5f651d501d757ace2d252fddd7e7aecc2de4b962ed89f7d412d178a3e7888b3d',
  // MUT-2548: portal_welcome_choice and local_marker_clicked are retired (no welcome, no signed-out portal); a description only. The phone's fixture must carry the same bytes.
  '2.264.0': 'eebce27a9ba505d44ad28dd31fdb42d51172b9f4094b3bb7b2a092a00c080d24',
  // MUT-2549, MUT-2551 (epic MUT-2445): cheques_to_clear_opened.from gains cheques (the portal's Cheques page); suppliers_list_opened and supplier_added.
  '2.265.0': 'e84a1c93c066f7d17d3a2386d1dc5a077a99ad3e759737d80c58d3d32141c273',
  // MUT-2540, MUT-2541: the portal's sidebar and + menu (nav_place_opened, create_menu_opened; more_item_opened and quick_entry_completed gain the + entries and entry_point plus; profile_settings_opened.entry gains business).
  '2.266.0': '926c02fb428e6a9088dc4349e24260e88bf981844063f303a95e48c7e1923d40',
  // MUT-2550 (epic MUT-2445): the Statements and Currency exchange places.
  '2.267.0': 'f8f4957f34728495644f4012575c0a0d774de1f90748702b9a10c38552a8044c',
  // MUT-2542 (epic MUT-2445): Waiting for you (waiting_opened, waiting_item_opened, waiting_next_taken), portal only. The phone's fixture must carry the same bytes.
  '2.268.0': 'bbd38b88d1fcf99186fffc1eacdb06c0ab5970fa33916accb8dd43f7db7059a3',
  // MUT-2543 (epic MUT-2445): client_period_reviewed, client_book_panel_opened, portal only. The phone's fixture must carry the same bytes.
  '2.269.0': '27dd8912ae45f65eef151704abffc9bbd7b3d6280ac5d85cc64ed912652ac1d9',
  // MUT-2547 (epic MUT-2445): Unassigned (unassigned_opened, _marked, _files_assigned, _files_moved, _files_deleted), portal only. The phone's fixture must carry the same bytes.
  '2.270.0': '0d8ece3f48b7ce71ba8cab0e505b28c6211f7bd18670b914341bebe77677e0cf',
  '2.271.0': 'e37737a114fb86ee4d9f7d502952652b54843c5329430af6357cc58b6ca0f1fa',
  // MUT-2545 (epic MUT-2445): Quotes and its rounds (quotes_viewed, quote_draft_saved, quote_round_sent; server quote_changes_asked; issued_document_action gains new_round and deliver_first), portal only. The phone's fixture must carry the same bytes.
  '2.273.0': 'a3be3129350ddb9021da46c0419b3072efd3a071776968bcc197c20a20743ae4',
  // MUT-2510 (epic MUT-2509): the phone's new navigation, every event of the epic (nav_bar_opened and app_opened gain the places; add_menu_*, waiting_*, notification_opened and the flows'; waiting_opened reaches the phone). The phone's fixture must carry the same bytes. Numbered 2.276.0: 2.274.0 is MUT-2546's and 2.275.0 is kept free.
  '2.276.0': '58129fe292c5353cac80b8288dedd6c4a41e35336096cf1c6f8c875055adf28a',
  // MUT-2568: delivery_note_mark_changed (portal). 2.277.0 is another ticket's.
  '2.278.0': '107a191fb6f7b5a23832eee60ac87b69c1701d97706394fe1611925d8b64bb38',
  // MUT-2546 (epic MUT-2445): the search over every page (portal_search_opened, _answered, _result_opened), portal only. The phone's fixture must carry the same bytes.
  '2.279.0': '466ede54f8a61f03ebb72e8cadd47bb6d0cfafb2230e9862e0c41a11ebd77a34',
  // MUT-2400: business_paper_saved, _shared and _link_viewed take kind `custom` for a type the accountant named. The phone's fixture must carry the same bytes.
  '2.280.0': 'ee12f7641eb1475dcc7ffef50410ee627b836c2453c6653cb94954abae7e2331',
  // MUT-2572: quote_changes_asked as a waiting source, a notification kind and a push moment. The phone's fixture must carry the same bytes.
  '2.281.0': '7593b46d82cceb78e7c1e4ade5703043f06ce4311b2f1240e0f337ea2a7c0d7e',
  // MUT-2525 (epic MUT-2509): moment_shown and moment_answered gain push_approvals_waiting and push_expense_decided. The phone's fixture is re-synced in MUT-2526.
  '2.282.0': '579d87b3fa7fa5e4d6e3324c8fe0bc6c95e52f86add473c55331805b04546e16',
  // MUT-2528 (epic MUT-2509): moment_shown and moment_answered gain push_member_joined and notice_joined_business. The phone's fixture is re-synced by the welcome's phone part.
  '2.283.0': 'c5fb866213a0b08752ce1fd5e1c580319e288710897cde4b0eba71c056388674',
  // MUT-2457, MUT-2458 (epic MUT-2446): eight goal events, `kind` only. The phone's fixture must carry the same bytes.
  '2.284.0': '8388d3d6bc027f24e83f100fa4358e2cedf74d35f35122f6dad258578346d94e',
  // MUT-2519 (epic MUT-2509): moment_shown and moment_answered gain push_period_taken. The phone's fixture is re-synced by the ticket's phone part.
  '2.285.0': '51ab22d45737c221dc060198b1555b690c92a897a350d1b4f1e999cfb7113cf0',
  // MUT-2531 (epic MUT-2445): gl_entry_posted.source_type gains own_withdrawal (a server event). The phone's fixture must carry the same bytes.
  '2.286.0': 'd0d4b8b50fda4689873ca7995ac3136cd03101f92e1924b6ebf409055fa0f61f',
  // MUT-1850 (epic MUT-1840): serverEvents doc_request_sent and doc_request_completed {source_app}. The phone's fixture must carry the same bytes.
  '2.287.0': 'b90108e1d0f56c95ce3a0100ed303710f77df2665b3c4fde6b4eef05771786ee',
  // MUT-2431 (epic MUT-1747): serverEvents payroll_hours_received {provider, employees band, outcome}. The phone's fixture must carry the same bytes.
  '2.288.0': '54268593c8e09806a55bd62f3a74a56e85f8bfc04ea858964385588df86de3d9',
  // MUT-2461 (epic MUT-2445): the portal emits the eight goal events; more_item_opened gains goal and set_aside, quick_entry_completed set_aside. The phone's fixture must carry the same bytes.
  '2.289.0': '5afb6e53f88d4709e2747c1c6491e7c60639a217439d21e82a07fd6d789a709a',
  // MUT-2523 (epic MUT-2509): waiting sources gain invoice_copy, moments push_invoices_arrived, notification_opened invoices_arrived. The phone's fixture is re-synced by the ticket's phone part.
  '2.290.0': 'ec544697f470db568805733432108f721cdaa292e464275fe3ca711c533e35c7',
  // MUT-2526 (epic MUT-2509): moment_shown and moment_answered gain notice_expense_sent and notice_approvals_cleared. The phone's fixture carries the same bytes.
  '2.291.0': '701893d32e3e138178c315380a46f201bd5f9427f18b5a67bc328bc3ef0ee35b',
  // MUT-2527: the waiting filters vat and clients, across an accountant's clients.
  '2.292.0': 'c5159349e18e5fc199c2ddf1994428564e7d12ec9b4683f076e28ebd938f2e08',
  // MUT-2491 (epic MUT-2509): bill_created and bill_payment_recorded say place to_pay. The phone's fixture carries the same bytes.
  '2.293.0': '01d207fd0e7a5d77d07af76a674add9c09ef39a44d676f3be51c903684307fbb',
  // MUT-2574: office_payroll_access_changed (on), portal only.
  '2.294.0': '33df2f41a401a46ba333349a80786ca72b7b0ce9bfeefe5d54af9bc6a3714712',
  // MUT-2619: bell_marked_all_read.
  '2.295.0': '2ba319e71b2c05f314258b18424ac8947f9d7223b83ef877115c735d40bd22eb',
  '2.296.0': 'd52b18596df5ae87a8383989fc5ca520463d7cb77a63c7fc59d3f193938779b3',
  // MUT-2617: accountant_thread_opened and _started gain place topbar (the portal's top-bar Conversation button).
  '2.297.0': '25b805f6bae7fbabeefe040311145e0276d68d15e9870e6733aa152c0d0f382f',
  // MUT-2658: matters_opened.filter says to_collect (it was to-collect, which no contract value may be). The phone's fixture and matter_rules.dart follow (MUT-2613's ticket).
  '2.298.0': '7119c8ff107570361dfd5f3b55aac1c445e573e43751e2a1d4c4e28f4b60aedb',
  // MUT-2622: money_in_saved and regular_month_answered (portal, ios, android).
  '2.299.0': '25e62afc07c2772e75b1e46c7a249e245900fa93e1c720dfd199f3181508b3cf',
  // BAR-46: serverEvents team_invite_accepted (no properties); no client sends it.
  '2.300.0': '6f11ad00e582677c4440d40f85cd91f2f11a7fad55208fa328677cb29d0c6887',
  // MUT-2687: doc_request_opened, the waiting source document_request and two pushes (moments, notification_opened). The phone's fixture follows in its ticket.
  '2.301.0': 'ff59e7b6538f67a551522980c9bacb69a0ff5deae197d84ec19c6028c3fd9e56',
  // MUT-2689 (epic MUT-1840): serverEvents doc_request_batch_sent (clients, documents); no client sends it.
  '2.302.0': '8f1f329c7f4f06f730bfe0542f1d34048a7d48207415a93781da2bec893e9f3e',
  // MUT-2688 (epic MUT-1840): serverEvents signature_request_sent, _signed and _declined (source_app); no client sends them.
  '2.303.0': '5989e430de44314faacc2d8b836621519afe1111edf89f696d86ba3fc6d01f7f',
  // MUT-2575 (epic MUT-1747): serverEvents payroll_hours_notice_sent {channel}; moment_shown and moment_answered gain push_payroll_hours_filed, notification_opened payroll_hours_filed. MUT-2576: payroll_hours_viewed {employees band} and payroll_hours_employee_opened (portal), payroll_payslip_uploaded gains after_hours. The phone's fixture follows in its ticket.
  '2.304.0': '18f6d20ac15724d289065200bc62e29e1783356c7f6ee2cc4de79f67b4550c87',
  // MUT-2420 (ADR-785): billing_details_prompt_shown {state} and billing_details_confirmed {at, own_rules}, portal only; eight refusal codes on the issue events. The phone's fixture follows in MUT-907.
  '2.305.0': '240c5226adf9cd06b83db43f11eb64486aeb57d8a714ea54608ac960cb69fb41',
  // MUT-2706 (barmajiyat_bill_opened) and MUT-2634 (pack_added, pack_removed), merged with MUT-2420.
  '2.307.0': 'ebbd559a4b12f6277bdf92d0f86746b54424bb0ee031c3e03edf1ec566968103',
  // MUT-1851 (epic MUT-1840): doc_request_document_sent {source, pages} and doc_request_declined {reason}; the phone sends them, the portal follows in MUT-2690.
  '2.308.0': 'cc98c8222b83eedfba3a57530d5fc1ab53b5eeba0c38b6ffe8f8c6a548833a45',
  // MUT-2421: currencies gain EGP, GBP, KWD and LBP. The phone's fixture follows in its ticket.
  '2.309.0': '5f1ee6f78e70b7259e2058f0ad8954b333a53c08522b0dc0535a07f51e397973',
  // MUT-2696 (epic MUT-1840): moments push_document_request_answered, notification_opened document_request_answered. 2.309.0 is MUT-2421's. The phone's fixture is re-synced by the phone ticket.
  '2.310.0': '8a65cee539aec7c533ad6bef2633636752dbb9b5b17518ac14d9b08f1e4f978a',
  // MUT-2763: payment_withholding_saved (change), portal only until the phone's ticket.
  '2.311.0': '0ff869a460d34021f60284787476c77c714ceb09859644bb41c9aa9754638695',
  // BAR-55: passkey_offer_* gain the phone; passkey_sign_in_cancelled|unfinished and passkey_fallback_used gain platform and os. 2.311.0 is MUT-2763's.
  '2.312.0': '52edc2c25e012ee746270af5e47bee9442b6511fa616cd7144ee785f3d1aa30c',
  // MUT-2763 and BAR-55 joined: 2.311.0 and 2.312.0 each held only one of them.
  '2.313.0': 'f11d787c2a66fc1a831535288f86ad83f03cf043a78a537ca15b4762f261026b',
  // MUT-2507 and MUT-1784: barmajiyat_page_opened {section}, portal and phone; business_row_opened.row gains the rows of the new groups.
  '2.314.0': '8c9925511578c75b2d7cc47ff2d82c8a3f8df83c9856e7f26c57df3e316fee8d',
};

/** MUT-672: the guides the contract names, in promotion order (the three live ones first). */
const GUIDE_VALUES = ['tax_authority', 'issue_first_invoice', 'accountant_access', 'record_income_and_expenses', 'owed_and_payments', 'receipts_by_email', 'add_a_co_owner', 'books_check_after_upload', 'convert_between_currencies', 'see_what_you_kept', 'see_where_your_money_went', 'invoices_issued_elsewhere', 'connect_claude', 'scan_a_receipt', 'share_a_bank_text', 'attach_a_receipt_on_the_portal', 'use_mtb3a_on_the_web', 'add_a_client_and_read_a_statement', 'record_and_pay_a_bill', 'your_business_page', 'save_for_a_goal', 'what_an_event_costs', 'your_customers', 'your_clients_books'];

const SURFACES = ['landing', 'portal', 'ios', 'android'] as const;
const FORBIDDEN_EMITTERS = ['server', 'web', 'desktop'];
/** `currency` means one of the contract's top-level `currencies`, which mirror the hosted API's list. */
const PROPERTY_TYPES = ['enum', 'boolean', 'integer', 'currency', 'semver'];
const CURRENCY_CODE = /^[A-Z]{3}$/;
const POSTHOG_BUILT_INS = ['$pageview'];
const SHARED_PROPERTIES = ['surface', 'app_version', 'locale', 'environment', 'pilot_cohort'];
/** `semver` is a version number, never a way to smuggle digits: only the build version may use it. */
const SEMVER_PROPERTIES = ['app_version'];
const CONTRACT_KEYS = ['version', 'currencies', 'sharedProperties', 'events', 'serverEvents'];
const EVENT_KEYS = ['emitters', 'description', 'properties'];
const PROPERTY_KEYS = ['type', 'values', 'description'];
/** Whole snake_case tokens a property name may never contain, so `paid` passes and `client_id` fails. */
const BANNED_PROPERTY_TOKENS = [
  'amount', 'amounts', 'price', 'total', 'sum', 'balance', 'cost', 'costs', 'fee', 'fees', 'value', 'cents', 'minor',
  'name', 'email', 'phone', 'address', 'iban', 'account', 'note', 'notes', 'description', 'title', 'text', 'message',
  'comment', 'client', 'customer', 'vendor', 'user', 'id', 'ids', 'uuid', 'ip', 'url', 'token',
];
const ERROR_TOKENS = ['error', 'errors', 'exception', 'exceptions', 'crash', 'crashed', 'crashes', 'failed', 'failure'];
const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

type Property = { type?: unknown; values?: unknown; description?: unknown; [key: string]: unknown };
type EventDefinition = { emitters?: unknown; properties?: Record<string, Property>; description?: unknown; [key: string]: unknown };
type Contract = {
  version?: unknown;
  currencies?: unknown;
  sharedProperties?: Record<string, Property>;
  events?: Record<string, EventDefinition>;
  /** MUT-1695: what the API itself sends (not an app event): no emitters, no shared properties. */
  serverEvents?: Record<string, { description?: unknown; properties?: Record<string, Property> }>;
  [key: string]: unknown;
};

const tokens = (name: string) => name.split('_');
const unknownKeys = (value: object, allowed: string[]) => Object.keys(value).filter((key) => !allowed.includes(key));

function valueProblems(where: string, name: string, property: Property): string[] {
  if (property.type === 'enum') {
    const values = property.values;
    const valid = Array.isArray(values) && values.length > 0 && values.every((v) => typeof v === 'string' && SNAKE_CASE.test(v));
    return valid && new Set(values as string[]).size === (values as string[]).length
      ? []
      : [`${where}: enum "${name}" needs unique snake_case values`];
  }
  return property.values === undefined ? [] : [`${where}: only an enum may list values ("${name}")`];
}

function propertyProblems(where: string, name: string, property: Property): string[] {
  const problems: string[] = [];
  if (!SNAKE_CASE.test(name)) problems.push(`${where}: property "${name}" is not snake_case`);
  const banned = tokens(name).filter((token) => BANNED_PROPERTY_TOKENS.includes(token));
  if (banned.length > 0) problems.push(`${where}: property "${name}" uses banned token "${banned.join('", "')}"`);
  if (!PROPERTY_TYPES.includes(property.type as string)) {
    problems.push(`${where}: property "${name}" has type "${String(property.type)}"; allowed: ${PROPERTY_TYPES.join(', ')}`);
  }
  if (property.type === 'semver' && !SEMVER_PROPERTIES.includes(name)) {
    problems.push(`${where}: only ${SEMVER_PROPERTIES.join(', ')} may be semver ("${name}")`);
  }
  for (const key of unknownKeys(property, PROPERTY_KEYS)) problems.push(`${where}: property "${name}" has unknown key "${key}"`);
  return [...problems, ...valueProblems(where, name, property)];
}

function emitterProblems(event: string, emitters: unknown): string[] {
  if (!Array.isArray(emitters) || emitters.length === 0) return [`${event}: needs at least one emitter`];
  const problems: string[] = [];
  for (const emitter of emitters) {
    if (FORBIDDEN_EMITTERS.includes(emitter)) problems.push(`${event}: "${emitter}" may never emit (ADR-024, ADR-090)`);
    else if (!SURFACES.includes(emitter)) problems.push(`${event}: unknown emitter "${String(emitter)}"`);
  }
  if (new Set(emitters).size !== emitters.length) problems.push(`${event}: duplicate emitter`);
  return problems;
}

function eventNameProblems(event: string): string[] {
  const problems: string[] = [];
  if (event.startsWith('$') ? !POSTHOG_BUILT_INS.includes(event) : !SNAKE_CASE.test(event)) {
    problems.push(`${event}: event names are snake_case (PostHog built-ins allowed: ${POSTHOG_BUILT_INS.join(', ')})`);
  }
  if (tokens(event.replace(/^\$/, '')).some((token) => ERROR_TOKENS.includes(token))) {
    problems.push(`${event}: errors go to Sentry, not PostHog (MUT-146)`);
  }
  return problems;
}

function eventProblems(event: string, definition: EventDefinition, shared: Record<string, Property>): string[] {
  const problems = [...eventNameProblems(event), ...emitterProblems(event, definition.emitters)];
  if (typeof definition.description !== 'string' || definition.description.trim() === '') {
    problems.push(`${event}: needs a description`);
  }
  for (const key of unknownKeys(definition, EVENT_KEYS)) problems.push(`${event}: unknown key "${key}"`);
  for (const [name, property] of Object.entries(definition.properties ?? {})) {
    if (name in shared) problems.push(`${event}: "${name}" repeats a shared property`);
    problems.push(...propertyProblems(event, name, property));
  }
  return problems;
}

function sharedProblems(shared: Record<string, Property>): string[] {
  const problems: string[] = [];
  for (const name of SHARED_PROPERTIES) if (!(name in shared)) problems.push(`shared property "${name}" is missing`);
  for (const name of unknownKeys(shared, SHARED_PROPERTIES)) problems.push(`shared property "${name}" is not allowed`);
  for (const [name, property] of Object.entries(shared)) problems.push(...propertyProblems('shared', name, property));
  if (shared.surface && JSON.stringify(shared.surface.values) !== JSON.stringify(SURFACES)) {
    problems.push(`shared "surface" must be exactly ${SURFACES.join(', ')}`);
  }
  return problems;
}

/** Every way `contract` breaks ADR-090's rules; empty when it is valid. */
function contractProblems(contract: Contract): string[] {
  const problems: string[] = [];
  if (typeof contract.version !== 'string' || !SEMVER.test(contract.version)) problems.push('version must be x.y.z');
  for (const key of unknownKeys(contract, CONTRACT_KEYS)) problems.push(`unknown top-level key "${key}"`);
  const currencies = contract.currencies;
  const validCurrencies = Array.isArray(currencies) && currencies.length > 0 && currencies.every((c) => typeof c === 'string' && CURRENCY_CODE.test(c));
  if (!validCurrencies || new Set(currencies as string[]).size !== (currencies as string[]).length) {
    problems.push('currencies must be unique three-letter codes');
  }
  const shared = contract.sharedProperties ?? {};
  problems.push(...sharedProblems(shared));
  const events = contract.events ?? {};
  if (Object.keys(events).length === 0) problems.push('no events');
  for (const [event, definition] of Object.entries(events)) problems.push(...eventProblems(event, definition, shared));
  for (const [event, definition] of Object.entries(contract.serverEvents ?? {})) {
    problems.push(...eventNameProblems(event));
    if (event in events) problems.push(`${event}: is both an app event and a server event`);
    if (typeof definition.description !== 'string' || definition.description.trim() === '') problems.push(`${event}: needs a description`);
    for (const [name, property] of Object.entries(definition.properties ?? {})) problems.push(...propertyProblems(event, name, property));
  }
  return problems;
}

const compareVersions = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

const raw = readFileSync(CONTRACT_PATH, 'utf8');
const contract = JSON.parse(raw) as Contract;

/** A valid contract to break one rule at a time. */
function validContract(): Contract {
  return {
    version: '1.0.0',
    currencies: ['USD', 'ILS'],
    sharedProperties: {
      surface: { type: 'enum', values: [...SURFACES] },
      app_version: { type: 'semver' },
      locale: { type: 'enum', values: ['ar', 'en'] },
      environment: { type: 'enum', values: ['production', 'development'] },
      pilot_cohort: { type: 'enum', values: ['dec_2026', 'other'] },
    },
    events: {
      income_recorded: {
        emitters: ['portal', 'ios', 'android'],
        description: 'An income entry was saved.',
        properties: { currency: { type: 'currency' }, paid: { type: 'boolean' } },
      },
    },
  };
}

function withEvent(event: string, definition: EventDefinition): Contract {
  const base = validContract();
  return { ...base, events: { ...base.events, [event]: definition } };
}

function withProperty(name: string, property: Property): Contract {
  return withEvent('client_created', { emitters: ['ios'], description: 'x', properties: { [name]: property } });
}

describe('docs/analytics/events.json (ADR-090)', () => {
  it('follows every contract rule', () => {
    expect(contractProblems(contract)).toEqual([]);
  });

  it('lists the events the MUT-152 funnels are built on, with their emitters', () => {
    const emitters = Object.fromEntries(Object.entries(contract.events ?? {}).map(([event, d]) => [event, d.emitters]));
    expect(emitters).toEqual({
      // MUT-2687: a client opened an accountant's document request.
      doc_request_opened: ['portal', 'ios', 'android'],
      doc_request_document_sent: ['portal', 'ios', 'android'],
      doc_request_declined: ['portal', 'ios', 'android'],
      // MUT-2386: the "Show without document" switch.
      undocumented_shown_changed: ['portal', 'ios', 'android'],
      $pageview: ['landing'],
      landing_cta_clicked: ['landing'],
      landing_page_viewed: ['landing'],
      landing_tool_viewed: ['landing'],
      landing_tool_input_changed: ['landing'],
      landing_tool_result_shown: ['landing'],
      landing_tool_result_copied: ['landing'],
      landing_tool_result_shared: ['landing'],
      landing_app_cta_seen: ['landing'],
      landing_store_tapped: ['landing'],
      app_first_opened: ['ios', 'android'],
      quick_surface_opened: ['ios', 'android'],
      portal_opened: ['portal'],
      sign_in_method_chosen: ['portal', 'ios', 'android'],
      signup_submitted: ['portal', 'ios', 'android'],
      analytics_opted_in: ['portal', 'ios', 'android'],
      analytics_opted_out: ['portal', 'ios', 'android'],
      client_created: ['ios', 'android'],
      income_recorded: ['portal', 'ios', 'android'],
      expense_recorded: ['portal', 'ios', 'android'],
      income_view_opened: ['portal', 'ios', 'android'],
      nav_bar_opened: ['ios', 'android'],
      // MUT-2540, MUT-2541 (contract 2.266.0): the portal's sidebar and + menu.
      nav_place_opened: ['portal'],
      create_menu_opened: ['portal'],
      // MUT-2546 (contract 2.279.0): the search over every page.
      portal_search_opened: ['portal'],
      portal_search_answered: ['portal'],
      portal_search_result_opened: ['portal'],
      // MUT-2542 (contract 2.268.0): Waiting for you.
      // MUT-2510 (contract 2.276.0): the phone sends it too.
      waiting_opened: ['portal', 'ios', 'android'],
      waiting_item_opened: ['portal'],
      waiting_next_taken: ['portal'],
      // MUT-2510 (epic MUT-2509, contract 2.276.0): the phone's new navigation.
      // MUT-2457, MUT-2458: goals on the phone.
      ...Object.fromEntries(['goal_started', 'goal_saved', 'goal_abandoned', 'goal_month_confirmed', 'goal_month_changed', 'goal_month_skipped', 'goal_money_taken_out', 'goal_reached'].map((e) => [e, ['portal', 'ios', 'android']])),
      ...Object.fromEntries(['add_menu_opened', 'add_menu_item_opened', 'waiting_filter_changed', 'waiting_item_finished', 'notification_opened', 'income_tab_opened', 'business_row_opened', 'books_year_opened', 'month_handed_over', 'people_opened', 'person_add_opened', 'own_withdrawal_recorded', 'own_withdrawal_changed', 'invoice_run_finished', 'expense_sent_for_approval', 'invitation_accepted_on_phone'].map((e) => [e, ['ios', 'android']])),
      // MUT-2543 (contract 2.269.0): the accountant's round.
      client_period_reviewed: ['portal'],
      client_book_panel_opened: ['portal'],
      // MUT-2545: Quotes.
      quotes_viewed: ['portal'],
      quote_draft_saved: ['portal'],
      quote_round_sent: ['portal'],
      // MUT-2547: Unassigned.
      unassigned_opened: ['portal'],
      unassigned_marked: ['portal'],
      unassigned_files_assigned: ['portal'],
      unassigned_files_moved: ['portal'],
      unassigned_files_deleted: ['portal'],
      special_sheet_opened: ['ios', 'android'],
      // MUT-1537 (contract 2.60.0): the MUT-1530 navigation round.
      page_profile_switched: ['ios', 'android'],
      current_profile_switched: ['ios', 'android'],
      profile_tag_tapped: ['ios', 'android'],
      intake_profile_picked: ['ios', 'android'],
      entries_sheet_opened: ['ios', 'android'],
      business_profile_prompt_action: ['ios', 'android'],
      invoice_inbox_opened: ['ios', 'android'],
      issue_document_started: ['portal', 'ios', 'android'],
      // MUT-2151 (contract 2.181.0, epic MUT-2132): the issue-first flow's secondary path and a changed type, on every surface.
      record_without_document_tapped: ['portal', 'ios', 'android'],
      issue_type_changed: ['portal', 'ios', 'android'],
      issued_document_action: ['portal', 'ios', 'android'],
      // MUT-2152 (contract 2.182.0): a document's next step and linked documents.
      document_next_step_shown: ['portal', 'ios', 'android'],
      document_next_step_taken: ['portal', 'ios', 'android'],
      document_chain_opened: ['portal', 'ios', 'android'],
      // MUT-2135 (contract 2.184.0): a Home review group opened.
      home_review_group_opened: ['portal', 'ios', 'android'],
      // MUT-2121 (contract 2.183.0): the default profile and Hide Personal.
      personal_hidden: ['portal', 'ios', 'android'],
      personal_shown: ['portal', 'ios', 'android'],
      default_profile_chosen: ['portal', 'ios', 'android'],
      // MUT-2171 (contract 2.189.0): More types.
      issue_more_types_opened: ['portal', 'ios', 'android'],
      // MUT-2175 (contract 2.187.0): papers linked from outside MTB3A.
      paper_linked: ['portal', 'ios', 'android'],
      paper_unlinked: ['portal', 'ios', 'android'],
      linked_documents_opened: ['portal', 'ios', 'android'],
      // MUT-1411 (contract 2.67.0): an issued document sent to a customer.
      document_sent: ['portal', 'ios', 'android'],
      // MUT-1582 (contract 2.84.0): business customers and the send after issuing.
      customer_saved: ['portal', 'ios', 'android'],
      send_after_issue_opened: ['portal', 'ios', 'android'],
      send_after_issue_closed: ['portal', 'ios', 'android'],
      // MUT-1412 (contract 2.71.0): the accountant's client drawer and Full details.
      client_drawer_opened: ['portal', 'ios', 'android'],
      client_details_opened: ['portal', 'ios', 'android'],
      client_number_set: ['portal', 'ios', 'android'],
      tax_identity_edited: ['portal', 'ios', 'android'],
      value_copied: ['portal', 'ios', 'android'],
      // MUT-1489 (contract 2.65.0): To review.
      review_opened: ['portal', 'ios', 'android'],
      review_item_opened: ['portal', 'ios', 'android'],
      review_also_in_opened: ['portal', 'ios', 'android'],
      agent_expense_reviewed: ['portal', 'ios', 'android'],
      claude_review_opened: ['portal', 'ios', 'android'],
      review_item_confirmed: ['portal', 'ios', 'android'],
      review_item_rerouted: ['portal', 'ios', 'android'],
      review_item_dismissed: ['portal', 'ios', 'android'],
      review_undo: ['portal', 'ios', 'android'],
      review_suggestion_shown: ['portal', 'ios', 'android'],
      // MUT-1421: a person corrected a To-review receipt's document kind.
      receipt_kind_corrected: ['portal'],
      needs_receipt_month_waived: ['portal', 'ios', 'android'],
      vat_at_risk_shown: ['portal', 'ios', 'android'],
      vat_at_risk_opened: ['portal', 'ios', 'android'],
      vat_at_risk_add: ['portal', 'ios', 'android'],
      vat_at_risk_later: ['portal', 'ios', 'android'],
      vat_at_risk_cleared: ['portal', 'ios', 'android'],
      needs_receipt_unwaived: ['portal', 'ios', 'android'],
      no_receipt_bucket_opened: ['portal', 'ios', 'android'],
      allocation_manual_entered: ['portal', 'ios', 'android'],
      allocation_step_abandoned: ['portal', 'ios', 'android'],
      customer_step_shown: ['portal', 'ios', 'android'],
      customer_step_done: ['portal', 'ios', 'android'],
      customer_step_closed: ['portal', 'ios', 'android'],
      allocation_skipped_shown: ['portal', 'ios', 'android'],
      issue_client_form_opened: ['portal', 'ios', 'android'],
      issue_client_form_closed: ['portal', 'ios', 'android'],
      allocation_number_checked: ['portal', 'ios', 'android'],
      allocation_number_filled: ['portal', 'ios', 'android'],
      documents_list_filtered: ['portal', 'ios', 'android'],
      document_preview_opened: ['portal', 'ios', 'android'],
      documents_bulk_sent: ['portal', 'ios', 'android'],
      // MUT-2143 (2.188.0): the Document types switch.
      document_types_setting_changed: ['portal', 'ios', 'android'],
      documents_zip_downloaded: ['portal', 'ios', 'android'],
      documents_zip_prepared: ['portal', 'ios', 'android'],
      receipt_deleted: ['portal'],
      letterhead_style_changed: ['portal'],
      letterhead_accent_changed: ['portal'],
      letterhead_signature_set: ['portal'],
      letterhead_preview_opened: ['portal', 'ios', 'android'],
      // MUT-1711 (contract 2.107.0): client-accountant conversations.
      accountant_thread_opened: ['portal', 'ios', 'android'],
      accountant_thread_message_sent: ['portal', 'ios', 'android'],
      accountant_thread_blocked: ['portal', 'ios', 'android'],
      document_inquiry_composer_opened: ['portal', 'ios', 'android'],
      document_inquiry_sent: ['portal', 'ios', 'android'],
      document_inquiry_opened: ['portal', 'ios', 'android'],
      document_inquiry_replied: ['portal', 'ios', 'android'],
      document_inquiry_closed: ['portal', 'ios', 'android'],
      accountant_thread_started: ['portal', 'ios', 'android'],
      documents_zip_refused: ['portal', 'ios', 'android'],
      issues_elsewhere_info_opened: ['portal', 'ios', 'android'],
      business_details_answered: ['portal', 'ios', 'android'],
      payment_account_print_mark_moved: ['portal', 'ios', 'android'],
      issue_document_transfer: ['portal', 'ios', 'android'],
      // MUT-1566 (contract 2.62.0): the MUT-1534 clutter round.
      expenses_place_opened: ['ios', 'android'],
      customer_statement_opened: ['ios', 'android'],
      customer_tax_id_required_shown: ['portal', 'ios', 'android'],
      tax_details_required_shown: ['portal', 'ios', 'android'],
      tax_details_owner_reminded: ['portal', 'ios', 'android'],
      tax_details_reminder_opened: ['portal', 'ios', 'android'],
      expense_view_opened: ['portal'],
      // MUT-2136: the category picker's New category, template offers, the categories review and the customer switch.
      category_created: ['portal', 'ios', 'android'],
      category_offer_applied: ['portal', 'ios', 'android'],
      categories_review_shown: ['portal', 'ios', 'android'],
      categories_review_completed: ['portal', 'ios', 'android'],
      categories_review_skipped: ['portal', 'ios', 'android'],
      expense_client_switch_toggled: ['portal', 'ios', 'android'],
      expense_paid_answered: ['portal', 'ios', 'android'],
      bill_term_days_changed: ['portal', 'ios', 'android'],
      payment_account_added: ['portal', 'ios', 'android'],
      payment_account_picked: ['portal', 'ios', 'android'],
      client_manager_set: ['portal'],
      team_access_granted: ['portal'],
      // BAR-69 (2.218.0): the removed-from-team screen on the portal and the phone.
      team_access_lost: ['portal', 'ios', 'android'],
      office_payroll_access_changed: ['portal'],
      client_manager_reassigned: ['portal'],
      accountant_entry_recorded: ['portal', 'ios', 'android'],
      accountant_entry_amended: ['portal', 'ios', 'android'],
      accountant_write_switched: ['portal', 'ios', 'android'],
      suggestion_shown: ['portal', 'ios', 'android'],
      suggestion_accepted: ['portal', 'ios', 'android'],
      client_search_used: ['portal', 'ios', 'android'],
      desk_search_result_opened: ['portal', 'ios', 'android'],
      welcome_mail_step_opened: ['portal'],
      tax_identity_answered: ['portal', 'ios', 'android'],
      tax_identity_later: ['portal', 'ios', 'android'],
      bill_receipt_asked: ['portal', 'ios', 'android'],
      // MUT-1443 (contract 2.76.0): cheques received and paid with.
      cheque_recorded: ['portal', 'ios', 'android'],
      cheque_read: ['portal', 'ios', 'android'],
      cheque_own_recorded: ['portal', 'ios', 'android'],
      cheque_details_added: ['portal', 'ios', 'android'],
      cheque_state_changed: ['portal', 'ios', 'android'],
      cheques_to_clear_opened: ['portal', 'ios', 'android'],
      statements_list_opened: ['portal'],
      statement_rows_opened: ['portal'],
      conversion_delete_undone: ['portal'],
      suppliers_list_opened: ['portal'],
      supplier_added: ['portal'],
      bill_receipt_added: ['portal', 'ios', 'android'],
      bill_receipt_later: ['portal', 'ios', 'android'],
      empty_guide_shown: ['portal'],
      empty_guide_opened: ['portal'],
      empty_guide_hidden: ['portal'],
      // MUT-307: an owner or bookkeeper decided a waiting expense (the phone too since MUT-2415).
      expense_decided: ['portal', 'ios', 'android'],
      // MUT-312: the month close (portal only).
      month_closed: ['portal'],
      month_reopened: ['portal'],
      payment_recorded: ['portal', 'ios', 'android'],
      // MUT-2763: portal only until the phone's ticket.
      payment_withholding_saved: ['portal'],
      // MUT-309: a payment on a vendor bill (the portal's bill drawer; the phone follows).
      bill_payment_recorded: ['portal', 'ios', 'android'],
      // MUT-1809: supplier credit notes (portal).
      supplier_credit_suggested: ['portal', 'ios', 'android'],
      supplier_credit_applied: ['portal', 'ios', 'android'],
      credit_note_kept: ['portal', 'ios', 'android'],
      supplier_credit_unapplied: ['portal', 'ios', 'android'],
      supplier_credit_refused: ['portal', 'ios', 'android'],
      trial_card_prompt_shown: ['portal'],
      trial_card_prompt_accepted: ['portal'],
      trial_card_prompt_skipped: ['portal'],
      vat_summary_opened: ['portal'],
      report_viewed: ['portal'],
      // MUT-619: the setup page's passkey step.
      setup_passkey_offered: ['portal'],
      setup_passkey_created: ['portal'],
      setup_passkey_not_now: ['portal'],
      setup_passkey_not_created: ['portal'],
      portal_welcome_choice: ['portal'],
      local_marker_clicked: ['portal'],
      billing_offer_shown: ['portal'],
      billing_checkout_started: ['portal'],
      billing_details_confirmed: ['portal'],
      billing_details_prompt_shown: ['portal'],
      // MUT-1130: a firm owner invites; an invitee joins (portal and phone).
      malafat_fix_opened: ['portal', 'ios', 'android'],
      malafat_setup_returned: ['portal', 'ios', 'android'],
      // MUT-1883: a Save on the business's Branding page.
      brand_saved: ['portal'],
      brand_page_layout_opened: ['portal', 'ios', 'android'],
      brand_page_layout_saved: ['portal', 'ios', 'android'],
      brand_page_layout_reset: ['portal', 'ios', 'android'],
      brand_logo_changed: ['ios', 'android'],
      // MUT-1456 / MUT-1457 / MUT-1458: projects.
      project_created: ['portal', 'ios', 'android'],
      project_entry_added: ['portal', 'ios', 'android'],
      project_suggestion_tapped: ['ios', 'android'],
      member_invited: ['portal'],
      invite_accepted: ['portal', 'ios', 'android'],
      // MUT-1099 / MUT-1100: co-owners and the handover (portal and phone).
      co_owner_invited: ['portal', 'ios', 'android'],
      co_owner_invite_cancelled: ['portal', 'ios', 'android'],
      co_owner_accepted: ['portal', 'ios', 'android'],
      co_owner_declined: ['portal', 'ios', 'android'],
      co_owner_removed: ['portal', 'ios', 'android'],
      co_owner_left: ['portal', 'ios', 'android'],
      handover_requested: ['portal', 'ios', 'android'],
      handover_cancelled: ['portal', 'ios', 'android'],
      handover_declined: ['portal', 'ios', 'android'],
      handover_accepted: ['portal', 'ios', 'android'],
      profile_handed_over: ['portal', 'ios', 'android'],
      // MUT-1256: features nothing else counted (portal only).
      conversion_recorded: ['portal'],
      expense_group_created: ['portal'],
      expense_event_created: ['portal', 'ios', 'android'],
      expense_event_viewed: ['portal', 'ios', 'android'],
      expense_event_entry_marked: ['portal', 'ios', 'android'],
      // MUT-2612 (contract 2.296.0): matters. The phone's fixture must carry the same bytes.
      matter_created: ['portal', 'ios', 'android'],
      matters_opened: ['portal', 'ios', 'android'],
      bill_created: ['portal', 'ios', 'android'],
      // MUT-2415 (contract 2.245.0, epic MUT-2343): a bill changed or deleted, and the Tax Authority connection.
      bill_edited: ['portal', 'ios', 'android'],
      bill_deleted: ['portal', 'ios', 'android'],
      tax_authority_connect_started: ['portal', 'ios', 'android'],
      tax_authority_connect_finished: ['portal', 'ios', 'android'],
      tax_authority_disconnected: ['portal', 'ios', 'android'],
      invoicing_setup_completed: ['portal'],
      // MUT-1964 (contract 2.153.0): Invoicing step 1 reads the business details.
      invoicing_identity_change_opened: ['portal', 'ios', 'android'],
      issue_refusal_action: ['portal', 'ios', 'android'],
      issue_help_opened: ['portal', 'ios', 'android'],
      issue_help_sent: ['portal', 'ios', 'android'],
      issue_help_not_sent: ['portal', 'ios', 'android'],
      issue_allocation_decision: ['portal', 'ios', 'android'],
      issue_held_panel_opened: ['portal'],
      invoicing_identity_shown: ['portal', 'ios', 'android'],
      // MUT-1957 (contract 2.154.0): the result card after money is recorded.
      money_next_step_shown: ['portal', 'ios', 'android'],
      // MUT-2622: personal money in.
      money_in_saved: ['portal', 'ios', 'android'],
      regular_month_answered: ['portal', 'ios', 'android'],
      money_next_step_acted: ['portal', 'ios', 'android'],
      // MUT-2069 (contract 2.164.0): layout C's document-first lists, their bucket rows and the To pay offer.
      money_list_viewed: ['portal', 'ios', 'android'],
      money_bucket_opened: ['portal', 'ios', 'android'],
      bill_suggestion_acted: ['portal', 'ios', 'android'],
      // MUT-1988 (contract 2.156.0): the phone's Expenses and Income section tools.
      section_add_opened: ['ios', 'android'],
      list_filtered: ['portal', 'ios', 'android'],
      expenses_tab_opened: ['ios', 'android'],
      language_changed: ['portal', 'ios', 'android'],
      home_view_changed: ['portal'],
      connect_approved: ['portal'],
      two_factor_enabled: ['portal'],
      pricing_viewed: ['landing', 'portal'],
      pricing_period_switched: ['landing', 'portal'],
      pricing_plan_chosen: ['landing', 'portal'],
      accountant_invited: ['portal'],
      accountant_revoked: ['portal'],
      accountant_accepted: ['portal', 'ios', 'android'],
      accountant_left: ['ios', 'android'],
      accountant_request_sent: ['portal', 'ios', 'android'],
      accountant_request_answered: ['portal', 'ios', 'android'],
      accountant_invite_answered: ['portal', 'ios', 'android'],
      share_link_created: ['portal', 'ios', 'android'],
      share_link_revoked: ['portal', 'ios', 'android'],
      // MUT-618: the emailed sign-in code.
      sign_in_code_refused: ['portal', 'ios', 'android'],
      // MUT-627 / MUT-628: the phone's full-screen save moment and the portal's save confirmation.
      save_moment_closed: ['portal', 'ios', 'android'],
      sign_in_code_requested: ['portal', 'ios', 'android'],
      sign_in_code_signed_in: ['portal', 'ios', 'android'],
      share_link_opened: ['portal'],
      period_downloaded: ['portal', 'ios', 'android'],
      document_issued: ['portal', 'ios', 'android'],
      document_issue_refused: ['portal', 'ios', 'android'],
      // MUT-667 (contract 2.138.0): the person's own exchange rate saved in the issue drawer.
      fx_rate_overridden: ['portal', 'ios', 'android'],
      // MUT-1955 (contract 2.214.0): the currency chosen on the document itself, and a locked one's line.
      document_currency_changed: ['portal', 'ios', 'android'],
      document_currency_locked_shown: ['portal', 'ios', 'android'],
      receipt_filed: ['portal', 'ios', 'android'],
      uniform_file_downloaded: ['portal'],
      accountant_messages_pill_tapped: ['portal'],
      review_list_opened: ['portal'],
      review_desk_item_opened: ['portal'],
      review_answered: ['portal'],
      review_approved: ['portal'],
      review_changes_asked: ['portal'],
      review_confirmed: ['portal'],
      review_decision_undone: ['portal'],
      operator_review_created: ['portal'],
      accountant_plan_offer_shown: ['portal', 'ios', 'android'],
      // MUT-1368 merge: events whose branches did not list their emitters.
      accountant_plan_subscribed: ['portal'],
      coverage_ending_viewed: ['portal'],
      office_set_up: ['portal'],
      office_member_invited: ['portal'],
      office_member_joined: ['portal'],
      team_access_granted: ['portal'],
      // MUT-1598 (2.145.0): the document history and internal notes.
      document_history_opened: ['portal', 'ios', 'android'],
      document_note_added: ['portal', 'ios', 'android'],
      document_note_edited: ['portal', 'ios', 'android'],
      document_note_deleted: ['portal', 'ios', 'android'],
      // MUT-1353 (2.45.0): the accountant's trial on the desk and in the client's Billing.
      desk_trial_given: ['portal'],
      desk_trial_changed: ['portal'],
      billing_accountant_trial_viewed: ['portal'],
      // MUT-731: Starter's limits and the free choice after a cancel (portal only; the phone sells nothing).
      plan_cap_reached: ['portal'],
      plan_upgrade_offered: ['portal'],
      plan_upgrade_chosen: ['portal'],
      starter_continue_chosen: ['portal'],
      // MUT-733: the over-cap gift; MUT-734: changing plan in Billing (portal only); MUT-737: the first-run plan step.
      plan_gift_shown: ['portal'],
      plan_gift_accepted: ['portal'],
      plan_change_previewed: ['portal'],
      plan_change_confirmed: ['portal'],
      plan_change_undone: ['portal'],
      onboarding_plan_shown: ['portal', 'ios', 'android'],
      onboarding_plan_chosen: ['portal', 'ios', 'android'],
      // MUT-758: the pilot's panel, its first scan and invoice, and the 90% line (web and phone).
      pilot_billing_opened: ['portal', 'ios', 'android'],
      pilot_plans_viewed: ['portal', 'ios', 'android'],
      pilot_contact_tapped: ['portal', 'ios', 'android'],
      pilot_first_scan_saved: ['portal', 'ios', 'android'],
      pilot_first_invoice_issued: ['portal', 'ios', 'android'],
      pilot_usage_near_cap: ['portal', 'ios', 'android'],
      // MUT-1109: the pilot-end funnel (mail landing, recap, checkout and conversion on the portal; the recap and the drop also on the phone).
      pilot_end_mail_opened: ['portal'],
      pilot_recap_viewed: ['portal', 'ios', 'android'],
      pilot_checkout_started: ['portal'],
      pilot_converted: ['portal'],
      pilot_dropped_to_starter: ['portal', 'ios', 'android'],
      // MUT-674: a guide's drawer opened, and Done pressed at its foot; MUT-677 (2.46.0): the phone's guide sheet too.
      guide_opened: ['portal', 'ios', 'android'],
      guide_finished: ['portal', 'ios', 'android'],
      daily_checkin_prompt_shown: ['portal', 'ios', 'android'],
      daily_checkin_prompt_answered: ['portal', 'ios', 'android'],
      push_permission_result: ['ios', 'android'],
      daily_checkin_opened: ['portal', 'ios', 'android'],
      daily_checkin_setting_changed: ['portal', 'ios', 'android'],
      mail_prefs_changed: ['portal', 'ios', 'android'],
      receipt_preview_opened: ['portal'],
      budget_built: ['portal'],
      budget_suggestions_accepted: ['portal'],
      budget_question_set_toggled: ['portal'],
      budget_line_added: ['portal'],
      budget_line_edited: ['portal'],
      budget_line_removed: ['portal'],
      budget_approved: ['portal'],
      budget_approval_undone: ['portal'],
      budget_month_viewed: ['portal'],
      budget_glimpse_opened: ['portal'],
      budget_limit_reached: ['portal'],
      fiscal_year_set: ['portal'],
      ledger_books_open_started: ['portal'],
      ledger_drilled: ['portal'],
      ledger_exported: ['portal'],
      ledger_manual_entry_posted: ['portal'],
      ledger_mapping_changed: ['portal'],
      ledger_view_opened: ['portal'],
      ledger_year_closed: ['portal'],
      client_documents_opened: ['portal'],
      client_document_previewed: ['portal'],
      client_documents_filtered: ['portal'],
      receipts_filtered: ['portal'],
      receipts_selected_downloaded: ['portal'],
      receipts_zip_refused: ['portal'],
      receivable_write_off_undone: ['portal', 'ios', 'android'],
      delivery_note_mark_changed: ['portal'],
      receivable_written_off: ['portal', 'ios', 'android'],
      reminder_opened: ['ios', 'android'],
      reminder_settings_changed: ['portal', 'ios', 'android'],
      reporting_rhythm_set: ['portal', 'ios', 'android'],
      invite_offer_shown: ['portal', 'ios', 'android'],
      invite_offer_answered: ['portal', 'ios', 'android'],
      prompt_shown: ['portal', 'ios', 'android'],
      prompt_answered: ['portal', 'ios', 'android'],
      moment_shown: ['portal', 'ios', 'android'],
      moment_answered: ['portal', 'ios', 'android'],
      // MUT-1647: the AI reading ask's answers (the phone sends it with its own slice).
      ai_consent_answered: ['portal', 'ios', 'android'],
      tips_level_changed: ['portal', 'ios', 'android'],
      // MUT-1135 (epic MUT-790): a statement's Confirm, its Undo, and No receipt (MUT-793/794/795 send them).
      statement_confirmed: ['portal', 'ios', 'android'],
      // MUT-1358 (epic MUT-1369): rows sent to another profile in a statement's review.
      statement_rows_moved: ['portal', 'ios', 'android'],
      // MUT-1496 (epic MUT-1493): the statements archive; the phone joined with MUT-2347 (screens MUT-1497).
      statement_view_changed: ['portal', 'ios', 'android'],
      statement_file_opened: ['portal', 'ios', 'android'],
      statement_preview_opened: ['portal', 'ios', 'android'],
      statement_deleted: ['portal', 'ios', 'android'],
      // MUT-1384 (epic MUT-1238): the support desk's three client events.
      support_ask_opened: ['portal', 'ios', 'android'],
      support_message_sent: ['portal', 'ios', 'android'],
      support_reply_seen: ['portal', 'ios', 'android'],
      support_call_picked: ['portal', 'ios', 'android'],
      support_call_link_opened: ['portal', 'ios', 'android'],
      help_opened: ['portal', 'ios', 'android'],
      help_topic_opened: ['portal', 'ios', 'android'],
      help_search_used: ['portal'],
      help_topic_gap: ['portal', 'ios', 'android'],
      settings_opened: ['portal', 'ios', 'android'],
      setting_info_opened: ['portal', 'ios', 'android'],
      profile_settings_opened: ['portal', 'ios', 'android'],
      // MUT-2706: an owner opened a business's bill; the phone has no link.
      barmajiyat_bill_opened: ['portal'],
      barmajiyat_page_opened: ['portal', 'ios', 'android'],
      more_item_opened: ['portal', 'ios', 'android'],
      quick_entry_completed: ['portal', 'ios', 'android'],
      outbox_settled_by_lookup: ['ios', 'android'],
      session_cache_expired_offline: ['ios', 'android'],
      receipt_email_sheet_opened: ['portal', 'ios', 'android'],
      receipt_email_address_copied: ['portal', 'ios', 'android'],
      receipt_email_sender_added: ['portal', 'ios', 'android'],
      receipt_email_onboarding_seen: ['portal', 'ios', 'android'],
      receipt_email_onboarding_dismissed: ['portal', 'ios', 'android'],
      // MUT-1297: the invoice copies address copied (place) and switched (on).
      invoice_copies_address_copied: ['portal', 'ios', 'android'],
      invoice_copies_switched: ['portal', 'ios', 'android'],
      // MUT-1220 (contract 2.58.0): the phone's voice card and Talk to MTB3A screen.
      voice_onboarding_opened: ['ios', 'android'],
      voice_preview_played: ['ios', 'android'],
      voice_add_to_siri_tapped: ['ios', 'android'],
      voice_card_dismissed: ['ios', 'android'],
      // MUT-995 (contract 2.26.0): payroll.
      payroll_employee_added: ['portal', 'ios', 'android'],
      payroll_employee_ended: ['portal', 'ios', 'android'],
      payroll_document_uploaded: ['portal', 'ios', 'android'],
      payroll_link_created: ['portal', 'ios', 'android'],
      form101_invited: ['portal', 'ios', 'android'],
      form101_review_opened: ['portal', 'ios', 'android'],
      form101_defective_seen: ['portal', 'ios', 'android'],
      payroll_link_revoked: ['portal', 'ios', 'android'],
      payroll_payslip_uploaded: ['portal'],
      payroll_payslip_read: ['portal', 'ios', 'android'],
      payroll_salary_expense_confirmed: ['portal', 'ios', 'android'],
      payroll_payslip_ask_opened: ['portal', 'ios', 'android'],
      // MUT-2576: the accountant's month of hours in Payroll.
      payroll_hours_viewed: ['portal'],
      payroll_hours_employee_opened: ['portal'],
      payroll_bulk_confirmed: ['portal'],
      payroll_payslip_shared: ['ios', 'android'],
      statement_confirm_undone: ['portal', 'ios', 'android'],
      needs_receipt_waived: ['portal', 'ios', 'android'],
      // MUT-582: the partner funnel (the link page is the portal's; the rest follow on the phone with MUT-584).
      partner_link_opened: ['portal'],
      partner_signup_attributed: ['portal', 'ios', 'android'],
      // BAR-77 (ADR-721 P4): the Add a passkey card on Home.
      passkey_offer_shown: ['portal', 'ios', 'android'],
      passkey_offer_accepted: ['portal', 'ios', 'android'],
      passkey_offer_dismissed: ['portal', 'ios', 'android'],
      // MUT-2006, MUT-2274 (epic MUT-2005): reminders and the ways to pay they carry.
      customer_reminder_sent: ['portal', 'ios', 'android'],
      pay_methods_changed: ['portal', 'ios', 'android'],
      partner_page_viewed: ['portal', 'ios', 'android'],
      partner_link_copied: ['portal', 'ios', 'android'],
      // MUT-982/983/984/985 (epic MUT-977): accountant messages; the client's two also come from the phone.
      acct_msg_send_started: ['portal'],
      acct_msg_step_viewed: ['portal'],
      acct_msg_sent: ['portal'],
      acct_msg_scheduled_cancelled: ['portal'],
      acct_msg_template_saved: ['portal'],
      acct_msg_test_sent: ['portal'],
      client_acct_msg_opened: ['portal', 'ios', 'android'],
      client_acct_msg_muted: ['portal', 'ios', 'android'],
      // MUT-1654 / MUT-1665: the period picker's event is on the portal and the phone.
      books_check_window_changed: ['portal', 'ios', 'android'],
      // MUT-1060 (epic MUT-1055): the books check (MUT-1062/1063 send them; MUT-1094 the fixes).
      ...Object.fromEntries(
        ['books_check_run', 'books_check_report_opened', 'books_check_finding_applied', 'books_check_fix_all', 'books_check_fix_all_undone', 'books_check_finding_dismissed', 'books_check_teaser_seen', 'books_check_upgrade_clicked', 'books_check_returned', 'books_check_record_opened', 'books_check_record_edited', 'books_check_record_deleted', 'books_check_record_removed', 'books_check_record_undone'].map((e) => [e, ['portal', 'ios', 'android']]),
      ),
      // MUT-2043 (epic MUT-2041): the phone's business Home and Record sheet; the bell on the phone and the portal.
      ...Object.fromEntries(['app_opened', 'home_card_shown', 'home_card_tapped', 'home_nudge_tapped', 'home_quick_action_tapped', 'home_accountant_opened', 'record_sheet_opened', 'record_sheet_entry_tapped', 'home_page_changed'].map((e) => [e, ['ios', 'android']])),
      // MUT-2145 (contract 2.186.0): the portal's business Home sends these two as well; home_customer_opened is the portal's alone.
      home_viewed: ['portal', 'ios', 'android'],
      home_document_opened: ['portal', 'ios', 'android'],
      home_customer_opened: ['portal'],
      // MUT-2146 (contract 2.190.0): the reveal on This month; the phone sends them from MUT-2166.
      // MUT-2200 (contract 2.191.0): supplier_credit_suggested, supplier_credit_applied and supplier_credit_refused gain place expense.
      home_figures_revealed: ['portal', 'ios', 'android'],
      home_figures_hidden: ['portal', 'ios', 'android'],
      // MUT-2090 (contract 2.192.0): the Add lane's two events, the portal's alone.
      home_add_action: ['portal', 'ios', 'android'],
      statement_day_set: ['portal', 'ios', 'android'],
      // MUT-2164 (contract 2.193.0): the phone's Statements section.
      home_statement_tapped: ['ios', 'android'],
      bell_opened: ['portal', 'ios', 'android'],
      bell_item_opened: ['portal', 'ios', 'android'],
      bell_marked_all_read: ['portal', 'ios', 'android'],
      // MUT-2005 integration: the epic's events (customer reminders, saved items, quote links, business papers, repeat schedules, phone picks).
      saved_item_picked: ['portal', 'ios', 'android'],
      cheque_bounce_sheet_opened: ['ios', 'android'],
      customer_reminder_sent: ['portal', 'ios', 'android'],
      // MUT-2324: Collections.
      collection_todo_row_opened: ['portal', 'ios', 'android'],
      collection_chase_card_opened: ['portal', 'ios', 'android'],
      collection_start_tapped: ['portal', 'ios', 'android'],
      collection_level_tapped: ['portal', 'ios', 'android'],
      collection_push_opened: ['ios', 'android'],
      saved_item_created: ['portal', 'ios', 'android'],
      saved_item_archived: ['portal', 'ios', 'android'],
      quote_link_created: ['portal', 'ios', 'android'],
      quote_marked_accepted: ['portal', 'ios', 'android'],
      business_paper_saved: ['portal', 'ios', 'android'],
      business_paper_shared: ['portal', 'ios', 'android'],
      document_repeat_set: ['portal', 'ios', 'android'],
      document_repeat_changed: ['portal', 'ios', 'android'],
      document_repeat_skipped: ['portal', 'ios', 'android'],
      // MUT-2219 gaps: Not now on the offer after issuing.
      document_repeat_offer_declined: ['portal', 'ios', 'android'],
      // MUT-2214: the quote page's two cookieless counts.
      quote_page_viewed: ['portal'],
      quote_accept_clicked: ['portal'],
    });
  });

  it('MUT-758: the pilot events carry only counts and a closed list, never a free-text cohort', () => {
    // MUT-1663 (2.93.0): the cohort's closed list, the same one the pilot-end events carry.
    const COHORT = ['dec_2026', 'operator', 'other'];
    const shape = (event: string) =>
      Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
    expect(shape('pilot_billing_opened')).toEqual({ days_left: 'integer', cohort: COHORT });
    expect(shape('pilot_plans_viewed')).toEqual({ cohort: COHORT });
    expect(shape('pilot_contact_tapped')).toEqual({ cohort: COHORT });
    expect(shape('pilot_first_scan_saved')).toEqual({ hours_since_start: 'integer', cohort: COHORT });
    expect(shape('pilot_first_invoice_issued')).toEqual({ hours_since_start: 'integer', cohort: COHORT });
    expect(shape('pilot_usage_near_cap')).toEqual({ limit: ['documents', 'scans', 'businesses', 'partners'], cohort: COHORT });
    // MUT-1109 (ADR-388 amends ADR-298): the pilot-end funnel carries the cohort, but only from a closed list (an unlisted cohort is `other`).
    const stages = ['d30', 'd14', 'd7', 'd1', 'end', 'grace', 'grace_over'];
    const cohorts = ['dec_2026', 'operator', 'other'];
    const offers = ['pilot', 'launch', 'none'];
    expect(shape('pilot_end_mail_opened')).toEqual({ stage: stages, cohort: cohorts });
    expect(shape('pilot_recap_viewed')).toEqual({ place: ['banner', 'panel', 'phone', 'sheet'], stage: stages, cohort: cohorts });
    expect(shape('pilot_checkout_started')).toEqual({ plan: ['solo', 'business', 'firm'], interval: ['month', 'year'], offer: offers, stage: stages, cohort: cohorts });
    expect(shape('pilot_converted')).toEqual({ plan: ['solo', 'business', 'firm'], interval: ['month', 'year'], offer: offers, stage: stages, cohort: cohorts });
    expect(shape('pilot_dropped_to_starter')).toEqual({ cohort: cohorts });
    // MUT-674: a guide file's id with dashes as underscores (snake_case, like every enum value), one per portal guide.
    expect(shape('guide_opened')).toEqual({ guide: GUIDE_VALUES, source: ['empty_page'] });
    expect(shape('guide_finished')).toEqual({ guide: GUIDE_VALUES });
  });

  it('MUT-309: bill_payment_recorded carries the currency, whether it paid in full, which payment it is and where; never the amount or the vendor', () => {
    const props = contract.events?.bill_payment_recorded?.properties ?? {};
    const shape = Object.fromEntries(Object.entries(props).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
    expect(shape).toEqual({ currency: 'currency', paid_in_full: 'boolean', part_number: 'integer', place: ['drawer', 'to_pay'] });
  });

  it('MUT-575: the accountant and share-link events carry exactly their agreed properties', () => {
    const shape = (event: string) =>
      Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
    const periods = ['last_1_month', 'last_2_months', 'last_3_months', 'whole_profile'];
    expect(shape('accountant_invited')).toEqual({});
    expect(shape('accountant_revoked')).toEqual({ was: ['pending', 'active'] });
    expect(shape('accountant_accepted')).toEqual({ via: ['signed_in', 'signup'] });
    expect(shape('accountant_left')).toEqual({});
    expect(shape('share_link_created')).toEqual({ period: periods, expires_in_days: 'integer' });
    expect(shape('share_link_revoked')).toEqual({});
    expect(shape('share_link_opened')).toEqual({ period: periods });
    expect(shape('period_downloaded')).toEqual({ place: ['owner', 'client_books', 'link_page', 'books'], file: ['report', 'receipts', 'vat_detailed', 'documents'], months: 'integer' });
  });

  it('MUT-565: the Accountant plan offer, and the plan on billing_checkout_started; never an amount', () => {
    const shape = (event: string) =>
      Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
    expect(shape('accountant_plan_offer_shown')).toEqual({ place: ['invite', 'client_books', 'billing'] });
    expect(shape('billing_checkout_started')).toEqual({ interval: ['month', 'year'], currency: 'currency', offer: ['launch_2026'], plan: ['freelancer', 'accountant', 'solo', 'business', 'firm'] });
  });

  it('2.14.0: the plan ladder (MUT-705), the gift (MUT-733), changing plan (MUT-734) and the first-run choice (MUT-737); never an amount', () => {
    const shape = (event: string) =>
      Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
    // BAR-76 (2.217.0): `place` on both, for the business count by plan.
    expect(shape('plan_upgrade_chosen')).toEqual({ from: ['starter', 'solo', 'business', 'firm', 'freelancer'], to: ['solo', 'business', 'firm'], place: ['new_profile_row'] });
    expect(shape('plan_cap_reached')).toEqual({ limit: ['documents', 'scans', 'businesses', 'partners', 'tax_authority', 'members'], plan: ['starter', 'solo', 'business', 'firm'], place: ['new_profile_row', 'plan_change'] });
    expect(shape('plan_gift_shown')).toEqual({ limit: ['documents', 'scans'] });
    expect(shape('plan_change_confirmed')).toEqual({ from: ['solo', 'business', 'firm', 'freelancer', 'starter'], to: ['starter', 'solo', 'business', 'firm'], kind: ['upgrade', 'downgrade', 'to_starter'] });
    expect(shape('plan_change_undone')).toEqual({});
    expect(shape('onboarding_plan_shown')).toEqual({});
    expect(shape('onboarding_plan_chosen')).toEqual({ choice: ['solo', 'starter'] });
  });

  it('2.86.0: the document-first events carry a count bucket, a source or a direction, never an amount or a vendor (MUT-1651)', () => {
    const shape = (event: string) =>
      Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
    expect(shape('needs_receipt_month_waived')).toEqual({ count_bucket: ['one', 'two_to_five', 'six_to_twenty', 'over_twenty'] });
    expect(shape('needs_receipt_unwaived')).toEqual({ source: ['undo', 'bucket'] });
    expect(shape('no_receipt_bucket_opened')).toEqual({ direction: ['expense', 'income'] });
    for (const event of ['needs_receipt_month_waived', 'needs_receipt_unwaived', 'no_receipt_bucket_opened']) expect(contract.events?.[event]?.emitters).toEqual(['portal', 'ios', 'android']);
  });

  it('2.145.0: the document history and notes events carry buckets and kinds, never text, names or amounts (MUT-1598)', () => {
    const shape = (event: string) => Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, (p as { values?: string[] }).values ?? null]));
    const types = ['tax_invoice', 'tax_invoice_receipt', 'receipt', 'credit_note', 'payment_request', 'quote', 'delivery_note'];
    expect(shape('document_history_opened')).toEqual({ doc_type: types, from: ['page', 'panel'], via: ['delivery', 'row'], has_iqr: null });
    expect(shape('document_note_added')).toEqual({ doc_type: types, length_bucket: ['up_to_50', 'from_51_to_200', 'over_200'], by: ['owner', 'member', 'accountant'] });
    expect(shape('document_note_edited')).toEqual({});
    expect(shape('document_note_deleted')).toEqual({});
    for (const event of ['document_history_opened', 'document_note_added', 'document_note_edited', 'document_note_deleted']) expect(contract.events?.[event]?.emitters).toEqual(['portal', 'ios', 'android']);
  });

  it('2.173.0: ai_read_limit_reached is a server event with plan and window only, no free text (MUT-1647)', () => {
    const properties = (contract as unknown as { serverEvents: Record<string, { properties: Record<string, { type: string; values?: string[] }> }> }).serverEvents.ai_read_limit_reached?.properties ?? {};
    expect(Object.keys(properties).sort()).toEqual(['environment', 'plan', 'window']);
    expect(properties.window?.values).toEqual(['week', 'month']);
    for (const property of Object.values(properties)) expect(property.type).toBe('enum');
  });

  it('2.173.0: ai_consent_answered carries three enums and nothing else (MUT-1647)', () => {
    const properties = contract.events?.ai_consent_answered?.properties ?? {};
    expect(Object.fromEntries(Object.entries(properties).map(([name, p]) => [name, (p as { values?: string[] }).values]))).toEqual({
      answer: ['yes', 'later', 'no'],
      at: ['onboarding', 'prompt', 'settings'],
      approach: ['start', 'review', 'home', 'none'],
    });
    expect(contract.events?.ai_consent_answered?.emitters).toEqual(['portal', 'ios', 'android']);
  });

  it('2.224.0: the one current profile events are phone-only and carry closed lists and a count, never a profile name or id (MUT-2314)', () => {
    const props = (name: string) => Object.keys(contract.events?.[name]?.properties ?? {}).sort();
    for (const name of ['current_profile_switched', 'profile_tag_tapped', 'intake_profile_picked']) expect(contract.events?.[name]?.emitters).toEqual(['ios', 'android']);
    expect(props('current_profile_switched')).toEqual(['profile_kind', 'source', 'visible_profiles']);
    expect(props('profile_tag_tapped')).toEqual(['page', 'profile_kind']);
    expect(props('intake_profile_picked')).toEqual(['differs_from_current', 'flow', 'profile_kind']);
    expect(contract.events?.current_profile_switched?.properties?.source?.values).toEqual(['account', 'push', 'link', 'fallback', 'switcher']);
    expect(contract.events?.intake_profile_picked?.properties?.flow?.values).toEqual(['capture', 'record_sheet', 'share', 'invoice', 'move']);
    expect(contract.events?.page_profile_switched?.description).toContain('Retired with ONE_PROFILE on');
  });

  it('is pinned under its version, so a content change needs a version bump (R2)', () => {
    const version = contract.version as string;
    expect(PINNED_VERSIONS[version]).toBe(createHash('sha256').update(raw).digest('hex'));
    expect([...Object.keys(PINNED_VERSIONS)].sort(compareVersions).at(-1)).toBe(version);
    expect(new Set(Object.values(PINNED_VERSIONS)).size).toBe(Object.keys(PINNED_VERSIONS).length);
  });

  it('lists exactly the currencies the hosted API accepts, so every guard reads them from the contract', () => {
    expect([...(contract.currencies as string[])].sort()).toEqual([...ALL_CURRENCIES].sort());
  });
});

describe('MUT-1695: the pilot read events and the API own event', () => {
  const shape = (event: string) =>
    Object.fromEntries(Object.entries(contract.events?.[event]?.properties ?? {}).map(([name, p]) => [name, p.type === 'enum' ? p.values : p.type]));
  const DOC_TYPES = ['tax_invoice', 'tax_invoice_receipt', 'receipt', 'credit_note', 'payment_request', 'quote', 'delivery_note'];

  it('document_issued, document_issue_refused, receipt_filed and uniform_file_downloaded carry closed lists only', () => {
    expect(shape('document_issued')).toEqual({
      doc_type: DOC_TYPES,
      allocation: ['api', 'manual', 'none'],
      // MUT-1966 (2.152.0): why no allocation number was requested.
      allocation_skipped: ['none', 'customer_no_number', 'no_customer'],
      // MUT-1481 (2.129.0): how a receipt or invoice-receipt was paid.
      payment_lines: ['one', 'two_to_three', 'four_plus'],
      paid_cash: 'boolean',
      paid_bank: 'boolean',
      paid_card: 'boolean',
      paid_cheque: 'boolean',
      paid_other: 'boolean',
      cash_change: 'boolean',
      cash_limit_warned: 'boolean',
      // MUT-667 (2.138.0): a document in a foreign currency, and whose rate it took.
      currency_kind: ['base', 'foreign'],
      // MUT-1955 (2.214.0): the person changed the currency before issuing.
      currency_chosen: 'boolean',
      rate_source: ['official', 'issuer'],
      // MUT-1866 (2.139.0): export at 0% VAT.
      vat_treatment: ['standard', 'zero_rated_export'],
      // MUT-1975 (2.167.0): a quote's validity, and a conversion's share, outcome and change, as buckets and codes only.
      valid_days: ['under_15', 'from_15_to_30', 'from_31_to_60', 'over_60'],
      from_quote: 'boolean',
      quote_share: ['full', 'percent', 'amount'],
      quote_amended: 'boolean',
      quote_outcome: ['as_quoted', 'negotiated', 'counter_offer'],
      quote_delta_pct: 'integer',
      quote_remaining_after: ['none', 'some'],
      quote_conversion_index: ['first', 'later'],
      quote_age: ['same_day', 'under_7', 'from_7_to_30', 'over_30'],
      quote_expired: 'boolean',
      // MUT-2151 (2.181.0): how the type was set, whether the person kept it, what the server suggested, how the customer was set.
      type_source: ['preference', 'last_to_client', 'last_by_business', 'profile_preference', 'default', 'preset', 'chosen', 'next_step'],
      type_kept: 'boolean',
      suggested_type: [...DOC_TYPES, 'none'],
      // MUT-1956 (2.212.0): none = no customer and no Skip; sent on every issue.
      buyer_step: ['chosen', 'added', 'skipped', 'preset', 'none'],
      // MUT-2167/MUT-2168 (2.185.0, ADR-642): a tax invoice for a receipt or for a transaction invoice's open amount.
      applies_to_type: ['receipt', 'transaction_invoice'],
      // MUT-2143 / MUT-2171 (2.188.0, 2.189.0): a delivery note's facts, as booleans, buckets and a count only.
      // MUT-2056 (2.202.0): an order number was on the document. MUT-2007 (2.204.0): how many lines came from the price list.
      has_order_ref: 'boolean',
      lines_from_saved: ['none', 'one', 'two_to_three', 'four_plus'],
      // MUT-2008 (2.204.0): the document answers a repeat schedule's date.
      from_repeat: 'boolean',
      prices_shown: 'boolean',
      lines_prefilled: 'boolean',
      unit_kind: ['head', 'weight', 'other', 'mixed', 'none'],
      lines_edited: 'boolean',
      lines_count: 'integer',
      type_offer: ['chip', 'more_types'],
      // MUT-2056 / MUT-2007 / MUT-2008 (2.204.0, epic MUT-2005): the customer's order number was given, lines filled from saved items (a bucket), issued for a repeat date.
      has_order_ref: 'boolean',
      lines_from_saved: ['none', 'one', 'two_to_three', 'four_plus'],
      from_repeat: 'boolean',
      // MUT-2510 (2.276.0): issue and send (MUT-2522).
      sent_with_issue: 'boolean',
      same_as_last: 'boolean',
      from_chip: 'boolean',
    });
    expect(shape('document_types_setting_changed')).toEqual({ doc_type: ['delivery_note'], on: 'boolean', was_source: ['inferred', 'person'] });
    expect(shape('document_issue_refused').code).toContain('document_type_off');
    expect(shape('issue_document_started').from).toContain('customer_page');
    expect(shape('issue_document_started').suggested_source).toEqual(['preference', 'last_to_client', 'last_by_business', 'profile_preference', 'default', 'none']);
    expect(shape('record_without_document_tapped').from).toEqual(shape('issue_document_started').from);
    expect(shape('issue_type_changed')).toEqual({ suggested_type: [...DOC_TYPES, 'none'], to_type: DOC_TYPES, type_source: ['preference', 'last_to_client', 'last_by_business', 'profile_preference', 'default', 'preset', 'chosen', 'next_step'] });
    expect(shape('document_issue_refused').doc_type).toEqual(DOC_TYPES);
    expect(shape('document_issue_refused').currency_kind).toEqual(['base', 'foreign']);
    expect(shape('fx_rate_overridden')).toEqual({ currency_kind: ['foreign'], direction: ['up', 'down', 'none'], far: 'boolean' });
    expect(shape('document_currency_changed')).toEqual({ from_kind: ['base', 'foreign'], to_kind: ['base', 'foreign'], via: ['menu', 'offer'], doc_type: ['tax_invoice', 'tax_invoice_receipt', 'receipt', 'payment_request', 'quote'] });
    expect(shape('document_currency_locked_shown')).toEqual({ source: ['income', 'owed', 'original', 'quote'], doc_type: ['tax_invoice', 'tax_invoice_receipt', 'receipt', 'credit_note', 'payment_request', 'quote'] });
    expect(shape('document_issue_refused').code).toContain('allocation_number_required');
    expect((shape('document_issue_refused').code as string[]).at(-1)).toBe('other');
    expect(shape('receipt_filed')).toEqual({ to: ['review', 'expense'], went_to: ['you', 'business', 'unsorted'], target_changed: 'boolean' });
    expect(contract.events?.uniform_file_downloaded?.emitters).toEqual(['portal']);
    expect(shape('uniform_file_downloaded')).toEqual({});
  });

  it('receipt_ai_read is a server event: documented, never an app event, and the API sends exactly the documented fields', () => {
    expect(contract.events?.receipt_ai_read).toBeUndefined();
    const documented = Object.keys(contract.serverEvents?.receipt_ai_read?.properties ?? {}).sort();
    expect(documented).toEqual(['environment', 'filled_count', 'outcome']);
    const source = readFileSync('server/src/receipts/ai/posthog-events.ts', 'utf8');
    for (const field of ['outcome', 'reason', 'model', 'filled_count', 'recheck', 'environment']) expect(source).toContain(`${field}: `);
  });
});

describe('MUT-1694: the pilot cohort on every event', () => {
  it('is a shared property with the same closed list as the pilot events', () => {
    const shared = (contract.sharedProperties ?? {}) as Record<string, Property>;
    expect(shared.pilot_cohort).toMatchObject({ type: 'enum', values: ['dec_2026', 'operator', 'other'] });
    expect(contract.events?.pilot_recap_viewed?.properties?.cohort?.values).toEqual(shared.pilot_cohort.values);
  });
});

describe('contract rules', () => {
  it('accepts the valid base contract, including a property named paid', () => {
    expect(contractProblems(validContract())).toEqual([]);
  });

  it.each(['1.0', 'v1.0.0', '', undefined])('rejects version %j', (version) => {
    expect(contractProblems({ ...validContract(), version })).toContain('version must be x.y.z');
  });

  it.each([[[]], [undefined], [['usd']], [['USD', 'USD']], [['DOLLAR']]])('rejects the currencies list %j', (currencies) => {
    expect(contractProblems({ ...validContract(), currencies })).toContain('currencies must be unique three-letter codes');
  });

  it('rejects an unknown top-level key', () => {
    expect(contractProblems({ ...validContract(), notes: 'x' })).toContain('unknown top-level key "notes"');
  });

  it.each(SHARED_PROPERTIES)('requires the shared property %s', (name) => {
    const base = validContract();
    const shared = { ...base.sharedProperties };
    delete shared[name];
    expect(contractProblems({ ...base, sharedProperties: shared })).toContain(`shared property "${name}" is missing`);
  });

  it('refuses a sixth shared property', () => {
    const base = validContract();
    const sharedProperties = { ...base.sharedProperties, theme: { type: 'enum', values: ['dark'] } };
    expect(contractProblems({ ...base, sharedProperties })).toContain('shared property "theme" is not allowed');
  });

  it('requires surface to be exactly the four tracked surfaces', () => {
    const base = validContract();
    const sharedProperties = { ...base.sharedProperties, surface: { type: 'enum', values: ['landing', 'portal', 'ios', 'android', 'web'] } };
    expect(contractProblems({ ...base, sharedProperties })).toContain('shared "surface" must be exactly landing, portal, ios, android');
  });

  it.each(['IncomeRecorded', 'income-recorded', '$autocapture', '$identify', '$pageleave', '$opt_in', '$screen'])(
    'rejects the event name %s',
    (event) => {
      expect(contractProblems(withEvent(event, { emitters: ['ios'], description: 'x' })).join('\n')).toMatch(/event names are snake_case/);
    },
  );

  it.each(['$exception', 'sync_error', 'sync_errors', 'app_crash', 'app_crashed', 'app_crashes', 'upload_exception', 'exceptions_seen', 'upload_failed', 'sync_failure'])(
    'rejects the error event %s',
    (event) => {
      expect(contractProblems(withEvent(event, { emitters: ['ios'], description: 'x' })).join('\n')).toMatch(/errors go to Sentry/);
    },
  );

  it.each([[[]], [undefined], ['ios']])('requires an emitter list (%j)', (emitters) => {
    expect(contractProblems(withEvent('portal_opened', { emitters, description: 'x' }))).toContain('portal_opened: needs at least one emitter');
  });

  it.each(FORBIDDEN_EMITTERS)('refuses %s as an emitter', (emitter) => {
    expect(contractProblems(withEvent('portal_opened', { emitters: [emitter], description: 'x' })).join('\n')).toMatch(/may never emit/);
  });

  it('refuses unknown and duplicate emitters', () => {
    const problems = contractProblems(withEvent('portal_opened', { emitters: ['portal', 'portal', 'watch'], description: 'x' }));
    expect(problems).toEqual(expect.arrayContaining(['portal_opened: unknown emitter "watch"', 'portal_opened: duplicate emitter']));
  });

  it.each(['', '   ', undefined])('requires a description (%j)', (description) => {
    expect(contractProblems(withEvent('portal_opened', { emitters: ['portal'], description }))).toContain('portal_opened: needs a description');
  });

  it('refuses an unknown key on an event', () => {
    expect(contractProblems(withEvent('portal_opened', { emitters: ['portal'], description: 'x', sampling: 0.5 }))).toContain(
      'portal_opened: unknown key "sampling"',
    );
  });

  it.each(['amount_minor', 'client_id', 'customer_name', 'email', 'note', 'vendor', 'total', 'user_id', 'page_url'])(
    'bans the property %s by whole token',
    (name) => {
      expect(contractProblems(withProperty(name, { type: 'boolean' })).join('\n')).toMatch(/uses banned token/);
    },
  );

  it.each(BANNED_PROPERTY_TOKENS.map((token) => [`is_${token}`, token]))('bans %s on its single banned token %s', (name, token) => {
    expect(contractProblems(withProperty(name, { type: 'boolean' }))).toContain(`client_created: property "${name}" uses banned token "${token}"`);
  });

  it.each(['amounts', 'minor_units', 'cost', 'fee', 'value', 'ids', 'cents'])('refuses the integer property %s that could carry money or an id', (name) => {
    expect(contractProblems(withProperty(name, { type: 'integer' })).join('\n')).toMatch(/uses banned token/);
  });

  it.each(['paid', 'prompt', 'cta', 'is_first'])('allows the property %s', (name) => {
    expect(contractProblems(withProperty(name, { type: 'boolean' }))).toEqual([]);
  });

  it('allows a count-like integer and a currency', () => {
    expect(contractProblems(withProperty('entry_count', { type: 'integer' }))).toEqual([]);
    expect(contractProblems(withProperty('currency', { type: 'currency' }))).toEqual([]);
  });

  it.each(['string', 'text', 'object', 'iso4217', undefined])('refuses the type %j', (type) => {
    expect(contractProblems(withProperty('prompt', { type })).join('\n')).toMatch(/has type/);
  });

  it('allows semver only on app_version', () => {
    expect(contractProblems(withProperty('build', { type: 'semver' }))).toContain('client_created: only app_version may be semver ("build")');
  });

  it.each([[[]], [undefined], [['first_run', 'first_run']], [['First Run']]])('needs unique snake_case enum values (%j)', (values) => {
    expect(contractProblems(withProperty('prompt', { type: 'enum', values })).join('\n')).toMatch(/needs unique snake_case values/);
  });

  it('allows values only on an enum', () => {
    expect(contractProblems(withProperty('paid', { type: 'boolean', values: ['yes'] })).join('\n')).toMatch(/only an enum may list values/);
    expect(contractProblems(withProperty('currency', { type: 'currency', values: ['GBP'] })).join('\n')).toMatch(/only an enum may list values/);
  });

  it('refuses an unknown key on a property', () => {
    expect(contractProblems(withProperty('paid', { type: 'boolean', pii: false }))).toContain('client_created: property "paid" has unknown key "pii"');
  });

  it('refuses an event property that repeats a shared one', () => {
    expect(contractProblems(withProperty('locale', { type: 'enum', values: ['ar'] }))).toContain('client_created: "locale" repeats a shared property');
  });
});
