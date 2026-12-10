# MUT-1186 (MUT-1080, MUT-1257): receipts by email on Cloudflare (inbound_mail.tf), checked offline, providers mocked:
#   terraform init -backend=false && terraform test
# Off by default; on, the receipts domain's own zone gets Email Routing, receipts@ and the catch-all to the Worker, and
# the apex zone (Microsoft 365's mail) gets nothing. Plans only (the zone refuses to be destroyed).

mock_provider "cloudflare" {}
mock_provider "google" {
  mock_data "google_secret_manager_secret_version" {
    defaults = {
      secret_data = "test-inbound-hmac-secret-0123456789abcdef0123456789abcdef"
    }
  }
}
mock_provider "netlify" {}
mock_provider "random" {}

variables {
  project_id            = "test-project"
  region                = "europe-west1"
  cloudflare_account_id = "test-account"
  netlify_site_id       = "test-site"
  hosts_file            = "../../../config/fixtures/hosts.placeholder.json"
}

run "off_by_default" {
  command = plan

  variables {
    inbound_mail_domain = "receipts.example.test"
  }

  assert {
    condition = (
      length(cloudflare_zone.inbound_mail) + length(cloudflare_workers_script.inbound_mail) +
      length(cloudflare_email_routing_dns.inbound_mail) + length(cloudflare_email_routing_rule.receipts) +
      length(cloudflare_email_routing_catch_all.inbound_mail) + length(cloudflare_dns_record.inbound_mail_dmarc) +
      length(data.google_secret_manager_secret_version.inbound_hmac_secret)
    ) == 0
    error_message = "inbound_mail_enabled defaults to false: merging creates nothing on Cloudflare and reads no secret."
  }
}

run "no_receipts_domain_builds_nothing_even_on" {
  command = plan

  variables {
    inbound_mail_enabled = true
  }

  assert {
    condition     = length(cloudflare_zone.inbound_mail) + length(cloudflare_workers_script.inbound_mail) + length(cloudflare_email_routing_dns.inbound_mail) == 0
    error_message = "Without inbound_mail_domain there is no zone to route mail on."
  }
}

run "no_front_door_domain_builds_nothing_even_on" {
  command = plan

  variables {
    hosts_file           = "../../../config/fixtures/hosts.no-domain.json"
    inbound_mail_enabled = true
    inbound_mail_domain  = "receipts.example.test"
  }

  assert {
    condition     = length(cloudflare_workers_script.inbound_mail) + length(cloudflare_email_routing_dns.inbound_mail) == 0
    error_message = "The Worker's upstream comes from config/hosts.json: no domain there, nothing here."
  }
}

run "on_routes_receipts_to_the_worker_on_its_own_zone" {
  command = plan

  variables {
    inbound_mail_enabled = true
    inbound_mail_domain  = "receipts.example.test"
  }

  assert {
    condition = (
      cloudflare_zone.inbound_mail[0].name == "receipts.example.test" &&
      cloudflare_zone.inbound_mail[0].name != cloudflare_zone.this[0].name &&
      cloudflare_email_routing_dns.inbound_mail[0].name == "receipts.example.test"
    )
    error_message = "Email Routing is enabled on the receipts domain's zone, never on the apex (its MX and SPF are Microsoft 365's)."
  }

  assert {
    condition = (
      cloudflare_workers_script.inbound_mail[0].script_name == "mtb3a-inbound" &&
      cloudflare_workers_script.inbound_mail[0].main_module == "inbound-mail.js" &&
      cloudflare_workers_script.inbound_mail[0].account_id == "test-account" &&
      cloudflare_workers_script.inbound_mail[0].compatibility_date == "2026-12-01"
    )
    error_message = "The inbound Worker is its own script, named as deployed by hand, in the chosen account."
  }

  assert {
    condition     = one([for b in cloudflare_workers_script.inbound_mail[0].bindings : b.text if b.name == "API_URL" && b.type == "plain_text"]) == "https://portal.example.test"
    error_message = "API_URL is the API's own origin (the front door's upstream), never the portal host behind the front-door Worker."
  }

  assert {
    condition     = one([for b in cloudflare_workers_script.inbound_mail[0].bindings : b.type if b.name == "INBOUND_HMAC_SECRET"]) == "secret_text"
    error_message = "INBOUND_HMAC_SECRET is a secret binding."
  }

  assert {
    condition     = data.google_secret_manager_secret_version.inbound_hmac_secret[0].secret == "mutaba3a-api-inbound-hmac-secret" && data.google_secret_manager_secret_version.inbound_hmac_secret[0].project == "test-project"
    error_message = "The HMAC key is the API stack's secret, the one the API mounts."
  }

  assert {
    condition = (
      cloudflare_email_routing_rule.receipts[0].enabled &&
      length(cloudflare_email_routing_rule.receipts[0].matchers) == 1 &&
      cloudflare_email_routing_rule.receipts[0].matchers[0].type == "literal" &&
      cloudflare_email_routing_rule.receipts[0].matchers[0].field == "to" &&
      cloudflare_email_routing_rule.receipts[0].matchers[0].value == "receipts@receipts.example.test" &&
      cloudflare_email_routing_rule.receipts[0].actions[0].type == "worker" &&
      cloudflare_email_routing_rule.receipts[0].actions[0].value == tolist(["mtb3a-inbound"])
    )
    error_message = "Exactly receipts@<receipts domain> goes to the inbound Worker."
  }

  assert {
    condition = (
      cloudflare_email_routing_catch_all.inbound_mail[0].enabled &&
      cloudflare_email_routing_catch_all.inbound_mail[0].matchers[0].type == "all" &&
      cloudflare_email_routing_catch_all.inbound_mail[0].actions[0].type == "worker" &&
      cloudflare_email_routing_catch_all.inbound_mail[0].actions[0].value == tolist(["mtb3a-inbound"])
    )
    error_message = "Every other address goes to the Worker, which refuses it with 550."
  }

  assert {
    condition     = cloudflare_dns_record.inbound_mail_dmarc[0].name == "_dmarc.receipts.example.test" && cloudflare_dns_record.inbound_mail_dmarc[0].type == "TXT"
    error_message = "Nothing is sent from the receipts domain: a DMARC reject record on it."
  }
}

run "staging_gets_its_own_names" {
  command = plan

  variables {
    environment          = "staging"
    inbound_mail_enabled = true
    inbound_mail_domain  = "staging-receipts.example.test"
  }

  assert {
    condition = (
      cloudflare_workers_script.inbound_mail[0].script_name == "mtb3a-inbound-staging" &&
      data.google_secret_manager_secret_version.inbound_hmac_secret[0].secret == "mutaba3a-api-inbound-hmac-secret-staging" &&
      cloudflare_email_routing_rule.receipts[0].matchers[0].value == "receipts@staging-receipts.example.test"
    )
    error_message = "A staging intake never collides with production's."
  }
}
