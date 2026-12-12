# MUT-1186 (MUT-1080, MUT-1257, epic MUT-1067, ADR-390): receipts by email, the Cloudflare side, on its own zone.
#
#   receipts@<inbound_mail_domain> ──Email Routing rule──▶ Worker inbound-mail.js ──▶ POST <API's run.app>/v1/email/inbound
#   anything else@<inbound_mail_domain> ──catch-all──▶ the same Worker (it refuses with 550 and never calls the API)
#
# The receipts domain (mtb3a.cloud, MUT-1257) is a zone apart from the apex in config/hosts.json. The apex's MX and
# SPF are Microsoft 365's and carry every @mtb3a.com mailbox: nothing here touches the apex zone, and the zone and
# Email Routing below are built on inbound_mail_domain only. Nothing exists until inbound_mail_enabled (default false),
# an inbound_mail_domain and a domain in config/hosts.json (the Worker's upstream is the API's run.app origin).
#
# Email Routing adds and locks the zone's MX (route1..3.mx.cloudflare.net) and SPF TXT; Cloudflare owns them, so they
# are not cloudflare_dns_record here. Nothing is ever sent from this domain, hence the DMARC reject record.
#
# The Worker's INBOUND_HMAC_SECRET is read from the API stack's generated secret (server/infrastructure/terraform/
# email_receipts.tf): apply the API stack first. It signs the envelope only; the API checks it (envelope.ts).

locals {
  inbound_mail_on        = local.enabled && var.inbound_mail_enabled && var.inbound_mail_domain != null
  inbound_worker_name    = "mtb3a-inbound${local.suffix}"
  inbound_address        = local.inbound_mail_on ? "${var.inbound_mail_local_part}@${var.inbound_mail_domain}" : null
  inbound_hmac_secret_id = "mutaba3a-api-inbound-hmac-secret${local.suffix}"
}

data "google_secret_manager_secret_version" "inbound_hmac_secret" {
  count   = local.inbound_mail_on ? 1 : 0
  project = var.project_id
  secret  = local.inbound_hmac_secret_id
}

# The receipts domain's own zone (added by hand in MUT-1257: `terraform import 'cloudflare_zone.inbound_mail[0]'
# <zone-id>` first, docs/operations/before-release.md MUT-1186). It refuses to be destroyed.
resource "cloudflare_zone" "inbound_mail" {
  count   = local.inbound_mail_on ? 1 : 0
  account = { id = var.cloudflare_account_id }
  name    = var.inbound_mail_domain
  type    = "full"

  lifecycle {
    prevent_destroy = true
  }
}

# An Email Worker: no route; the Email Routing rules below are its only trigger. API_URL is the API's own run.app
# origin, the same upstream the front door forwards to, so mail never passes through the front-door Worker.
resource "cloudflare_workers_script" "inbound_mail" {
  count              = local.inbound_mail_on ? 1 : 0
  account_id         = var.cloudflare_account_id
  script_name        = local.inbound_worker_name
  content            = file("${path.module}/worker/inbound-mail.js")
  main_module        = "inbound-mail.js"
  compatibility_date = var.inbound_worker_compatibility_date

  bindings = [
    { name = "API_URL", type = "plain_text", text = local.upstream_origin },
    { name = "INBOUND_HMAC_SECRET", type = "secret_text", text = data.google_secret_manager_secret_version.inbound_hmac_secret[0].secret_data },
  ]
}

# Enables Email Routing on the receipts zone, with its MX and SPF records.
resource "cloudflare_email_routing_dns" "inbound_mail" {
  count   = local.inbound_mail_on ? 1 : 0
  zone_id = cloudflare_zone.inbound_mail[0].id
  name    = var.inbound_mail_domain
}

resource "cloudflare_email_routing_rule" "receipts" {
  count   = local.inbound_mail_on ? 1 : 0
  zone_id = cloudflare_zone.inbound_mail[0].id
  name    = "MTB3A receipts by email (MUT-1073)"
  enabled = true

  matchers = [{ type = "literal", field = "to", value = local.inbound_address }]
  actions  = [{ type = "worker", value = [cloudflare_workers_script.inbound_mail[0].script_name] }]

  depends_on = [cloudflare_email_routing_dns.inbound_mail]
}

# Every other address goes to the same Worker, which refuses it at SMTP (550 5.1.1) and sends on only receipts@ and
# the invoice-copies addresses (MUT-1297); nothing is forwarded or dropped silently.
resource "cloudflare_email_routing_catch_all" "inbound_mail" {
  count   = local.inbound_mail_on ? 1 : 0
  zone_id = cloudflare_zone.inbound_mail[0].id
  name    = "Worker refuses unknown addresses (MUT-1297)"
  enabled = true

  matchers = [{ type = "all" }]
  actions  = [{ type = "worker", value = [cloudflare_workers_script.inbound_mail[0].script_name] }]

  depends_on = [cloudflare_email_routing_dns.inbound_mail]
}

resource "cloudflare_dns_record" "inbound_mail_dmarc" {
  count   = local.inbound_mail_on ? 1 : 0
  zone_id = cloudflare_zone.inbound_mail[0].id
  name    = "_dmarc.${var.inbound_mail_domain}"
  type    = "TXT"
  content = "\"v=DMARC1; p=reject\""
  proxied = false
  ttl     = 1
}

# MUT-892 (TD-209): DMARC aggregate reports for the apex are mailed to an address on this zone (the apex's mailboxes are
# Microsoft 365's, and Email Routing may never touch it). A report address on another domain is only honoured when that
# domain publishes this authorization: <reported domain>._report._dmarc.<report domain> TXT "v=DMARC1" (RFC 7489 §7.1).
# Only when dmarc_report_address is on this zone. The routing rule dmarc@ -> info@mtb3a.com is an operator step
# (docs/operations/before-release.md MUT-892): its destination must be verified first, and it must sit before the catch-all.
resource "cloudflare_dns_record" "inbound_mail_dmarc_report_auth" {
  count   = local.inbound_mail_on && var.dmarc_report_address != null && endswith(var.dmarc_report_address, "@${var.inbound_mail_domain}") ? 1 : 0
  zone_id = cloudflare_zone.inbound_mail[0].id
  name    = "${local.domain}._report._dmarc.${var.inbound_mail_domain}"
  type    = "TXT"
  content = "\"v=DMARC1\""
  proxied = false
  ttl     = 1
}
