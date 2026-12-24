#!/usr/bin/env node
// MUT-542 rehearsal: a local fake of the Cloud Run Admin API, so the real terraform binary with the real google
// provider (cloud_run_v2_custom_endpoint) and the real gcloud (api_endpoint_overrides/run) run every step of
// rehearse.sh before anything reaches Google. No dependencies; state is kept in a JSON file, so it survives a
// restart and a resumed rehearsal.
//
//   node cloudrun-fake.mjs --port 8765 --state <file> [--mode key=value …]
//
// Surfaces (each one is what the real API documents; the URL is the source):
//   v2 (Terraform's provider):
//     POST   /v2/projects/{p}/locations/{l}/services?serviceId=  create → Operation
//            https://cloud.google.com/run/docs/reference/rest/v2/projects.locations.services/create
//     GET    /v2/…/services/{s}                                    https://cloud.google.com/run/docs/reference/rest/v2/projects.locations.services/get
//     PATCH  /v2/…/services/{s}                                    update → Operation (…/services/patch)
//     DELETE /v2/…/services/{s}                                    delete → Operation (…/services/delete)
//     GET    /v2/…/services/{s}/revisions[/{r}]                    https://cloud.google.com/run/docs/reference/rest/v2/projects.locations.services.revisions
//     GET    /v2/…/operations/{o}                                  https://cloud.google.com/run/docs/reference/rest/v2/projects.locations.operations/get
//     GET|POST /v2/…/services/{s}:getIamPolicy, POST :setIamPolicy (…/services/getIamPolicy, setIamPolicy)
//   v1 (gcloud run services describe / update-traffic, gcloud run revisions describe / list):
//     GET|PUT /apis/serving.knative.dev/v1/namespaces/{p}/services/{s}
//            https://cloud.google.com/run/docs/reference/rest/v1/namespaces.services (get, replaceService)
//     GET    /apis/serving.knative.dev/v1/namespaces/{p}/revisions[/{r}]  (…/v1/namespaces.revisions)
//   The service's own URLs: GET /__run/<host label>/… answers like the hello sample (200, names the revision).
//   Control (rehearse.sh's fault runs): GET /__fake/state, POST /__fake/fault {when, status, message, times},
//   POST /__fake/mode {key: value}, GET /__fake/log.
//
// Behaviour the documentation settles (and where):
//   * A revision is made when the template changes; traffic changes make none. "Each deployment creates a new
//     revision"; "Changing traffic … does not create a new revision" (https://cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration,
//     https://cloud.google.com/run/docs/managing/revisions: revisions are immutable).
//   * Revision names are <service>-<5-digit generation>-<3 letters> when template.revision is empty
//     (Service.template.revision: "If not provided, a name will be auto-generated", RevisionTemplate in the v2 reference).
//   * traffic empty → 100% to the latest ready revision; percentages add up to 100; a REVISION target names an
//     existing revision of the service; tags are unique (TrafficTarget, Service.traffic in the v2 reference).
//   * trafficStatuses carry a uri for each tagged target (TrafficTargetStatus.uri: "Displays the target URI").
//   * Create, patch and delete return a long-running Operation (Operation in google.longrunning).
//   * v1 and v2 are two views of one service; client-name/version annotations are v2's client and clientVersion
//     (Service.client in the v2 reference: "Arbitrary identifier for the API client").
// Behaviour the documentation does not settle answers both ways (--mode, POST /__fake/mode); rehearse.sh runs both:
//   traffic_only_revision=no|yes      does an update whose template is unchanged (the switch apply) make a revision
//   latest_zero_tag=accept|reject     is LATEST at 0% with a tag accepted next to a pinned revision
//   v1_template_drift=no|yes          does gcloud's replaceService (update-traffic) come back with template.annotations
//                                     Terraform sees (run.googleapis.com/client-name on the template), as a v2 change
//   op_polls=0..n                     how many GETs an operation answers done:false before done:true
//   tag_status_revision=resolved|empty  trafficStatuses[].revision for LATEST: the latest revision's name, or empty
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const PORT = Number(opt('port', '8765'));
const STATE = opt('state', './fake-state.json');
const BASE = `http://127.0.0.1:${PORT}`;
const DEFAULT_MODES = { traffic_only_revision: 'no', latest_zero_tag: 'accept', v1_template_drift: 'no', op_polls: '1', tag_status_revision: 'resolved' };

let st = { services: {}, revisions: {}, operations: {}, iam: {}, modes: { ...DEFAULT_MODES }, faults: [], log: [] };
if (fs.existsSync(STATE)) st = { ...st, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) };
for (let i = 0; i < args.length; i++) if (args[i] === '--mode') {
  const [k, v] = args[i + 1].split('=');
  st.modes[k] = v;
}
const save = () => fs.writeFileSync(STATE, JSON.stringify(st, null, 2));
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const letters = () => Array.from(crypto.randomBytes(3), (b) => 'abcdefghijklmnopqrstuvwxyz'[b % 26]).join('');
const LATEST = 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST';
const REVISION = 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION';
const clone = (x) => JSON.parse(JSON.stringify(x ?? null));

class ApiError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const bad = (m) => new ApiError(400, 'INVALID_ARGUMENT', m);
const notFound = (m) => new ApiError(404, 'NOT_FOUND', m);

// ------------------------------------------------------------------ the model (v2 shapes)
/** The template's user-settable part, for "did it change" (output-only and server-filled fields left out). */
function templateKey(t) {
  const x = clone(t) ?? {};
  delete x.revision;
  const strip = (o) => {
    if (Array.isArray(o)) return o.map(strip);
    if (o && typeof o === 'object') {
      const out = {};
      for (const k of Object.keys(o).sort()) {
        const v = strip(o[k]);
        if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) continue;
        out[k] = v;
      }
      return out;
    }
    return o;
  };
  return JSON.stringify(strip(x));
}

/**
 * The defaults the API fills in. Only fields the provider's schema marks optional+computed (terraform providers schema
 * -json, google 5.45.2: max_instance_request_concurrency, service_account, timeout, containers.ports.name,
 * containers.resources.limits): a default the API filled in a field that isn't computed would show as drift on every
 * plan, and mini-crm's production plans are clean (the MUT-347 drift gate passes), so the real API fills none there.
 */
function fillTemplate(t) {
  const x = clone(t) ?? {};
  x.timeout ??= '300s';
  x.maxInstanceRequestConcurrency ??= 80;
  x.serviceAccount ??= '123456789-compute@developer.gserviceaccount.com';
  x.containers = (x.containers ?? []).map((c) => ({ ...c, ports: c.ports?.length ? c.ports : [{ name: 'http1', containerPort: 8080 }], resources: { cpuIdle: true, ...c.resources, limits: { cpu: '1000m', memory: '512Mi', ...c.resources?.limits } } }));
  return x;
}

function validateTraffic(svc, traffic) {
  let sum = 0;
  const tags = new Set();
  for (const t of traffic) {
    const type = t.type ?? (t.revision ? REVISION : LATEST);
    if (type === REVISION && !t.revision) throw bad('A traffic target of type REVISION must name a revision.');
    if (type === REVISION && !st.revisions[`${svc.name}/revisions/${t.revision}`]) throw bad(`Revision named '${t.revision}' with traffic target does not exist. Provide a valid revision name.`);
    if (t.tag) {
      if (!/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(t.tag)) throw bad(`Invalid tag '${t.tag}'.`);
      if (tags.has(t.tag)) throw bad(`Tag '${t.tag}' is used more than once.`);
      tags.add(t.tag);
    }
    if (type === LATEST && t.tag && !(t.percent > 0) && st.modes.latest_zero_tag === 'reject') throw bad('A tag on the latest revision at 0% is not allowed (fake mode latest_zero_tag=reject).');
    sum += t.percent ?? 0;
  }
  if (sum !== 100) throw bad(`Traffic percentages must add up to 100, not ${sum}.`);
}

function makeRevision(svc) {
  const n = String(svc.generationNum).padStart(5, '0');
  const short = svc.name.split('/').pop();
  const rname = svc.template.revision || `${short}-${n}-${letters()}`;
  const full = `${svc.name}/revisions/${rname}`;
  if (st.revisions[full]) throw new ApiError(409, 'ALREADY_EXISTS', `Revision ${rname} already exists.`);
  const t = svc.template;
  st.revisions[full] = {
    name: full, uid: uid(), generation: '1', labels: t.labels ?? {}, annotations: t.annotations ?? {}, createTime: now(), updateTime: now(),
    launchStage: 'GA', service: svc.name, scaling: t.scaling, timeout: t.timeout, serviceAccount: t.serviceAccount,
    containers: t.containers, maxInstanceRequestConcurrency: t.maxInstanceRequestConcurrency, executionEnvironment: t.executionEnvironment,
    conditions: [{ type: 'Ready', state: 'CONDITION_SUCCEEDED', lastTransitionTime: now() }], observedGeneration: '1', reconciling: false,
    logUri: 'https://console.cloud.google.com/logs', etag: `"${uid()}"`,
  };
  svc.latestCreatedRevision = full;
  svc.latestReadyRevision = full;
  return rname;
}

const latestName = (svc) => svc.latestReadyRevision?.split('/').pop() ?? '';

function statuses(svc) {
  const short = svc.name.split('/').pop();
  return svc.traffic.map((t) => {
    const out = { type: t.type, percent: t.percent ?? 0 };
    if (t.type === REVISION) out.revision = t.revision;
    else if (st.modes.tag_status_revision === 'resolved') out.revision = latestName(svc);
    if (t.tag) {
      out.tag = t.tag;
      out.uri = `${BASE}/__run/${t.tag}---${short}`;
    }
    if (!out.percent) delete out.percent;
    return out;
  });
}

function publicService(svc) {
  const x = clone(svc);
  delete x.generationNum;
  x.generation = String(svc.generationNum);
  x.observedGeneration = String(svc.generationNum);
  x.trafficStatuses = statuses(svc);
  x.uri = `${BASE}/__run/${svc.name.split('/').pop()}`;
  x.urls = [x.uri];
  x.terminalCondition = { type: 'Ready', state: 'CONDITION_SUCCEEDED', lastTransitionTime: svc.updateTime };
  x.conditions = [{ type: 'RoutesReady', state: 'CONDITION_SUCCEEDED', lastTransitionTime: svc.updateTime }, { type: 'ConfigurationsReady', state: 'CONDITION_SUCCEEDED', lastTransitionTime: svc.updateTime }];
  x.reconciling = false;
  x.etag = `"${svc.etagSeed}"`;
  return x;
}

/** Applies a create or an update (v2 body, or v1 converted); returns the public service. */
function upsert(name, body, { create }) {
  const old = st.services[name];
  if (create && old) throw new ApiError(409, 'ALREADY_EXISTS', `Resource '${name.split('/').pop()}' already exists.`);
  if (!create && !old) throw notFound(`Resource '${name}' was not found`);
  if (!body.template?.containers?.length) throw bad('template.containers: at least one container is required.');
  // Observed on Google, not in the reference (MUT-542 rehearsal, 2026-12-24, project mut542-rehearsal-1224-d255): the
  // rc apply with tag "rc" got 400 INVALID_ARGUMENT, BadRequest fieldViolation "Violation in
  // UpdateServiceRequest.service.traffic[1].tag: length must be between 3 and 47 characters.", before any revision.
  (body.traffic ?? []).forEach((t, i) => {
    if (t.tag && (t.tag.length < 3 || t.tag.length > 47)) throw bad(`Violation in ${create ? 'Create' : 'Update'}ServiceRequest.service.traffic[${i}].tag: length must be between 3 and 47 characters.`);
  });
  for (const c of body.template.containers) for (const e of c.env ?? []) if (e.name === 'PORT') throw bad('The following reserved env names were provided: PORT.');
  const svc = old ? clone(old) : { name, uid: uid(), generationNum: 0, createTime: now(), creator: 'rehearsal@example.com', launchStage: 'GA', etagSeed: uid() };
  const template = fillTemplate(body.template);
  const changed = !old || templateKey(old.template) !== templateKey(template) || st.modes.traffic_only_revision === 'yes';
  for (const k of ['labels', 'annotations', 'ingress', 'client', 'clientVersion', 'description', 'binaryAuthorization', 'customAudiences', 'scaling', 'launchStage']) if (body[k] !== undefined) svc[k] = body[k];
  svc.ingress ??= 'INGRESS_TRAFFIC_ALL';
  svc.template = template;
  svc.generationNum += 1;
  svc.updateTime = now();
  svc.lastModifier = 'rehearsal@example.com';
  svc.etagSeed = uid();
  const traffic = (body.traffic?.length ? body.traffic : [{ type: LATEST, percent: 100 }]).map((t) => ({ type: t.type ?? (t.revision ? REVISION : LATEST), ...(t.revision ? { revision: t.revision } : {}), ...(t.percent ? { percent: t.percent } : {}), ...(t.tag ? { tag: t.tag } : {}) }));
  if (changed) {
    st.services[name] = svc; // so a REVISION target may name the new one
    makeRevision(svc);
  }
  try {
    validateTraffic(svc, traffic);
  } catch (err) {
    if (changed) {
      delete st.revisions[svc.latestCreatedRevision];
      if (old) st.services[name] = old;
      else delete st.services[name];
    }
    throw err;
  }
  svc.traffic = traffic;
  st.services[name] = svc;
  return publicService(svc);
}

function operation(locationName, kind, response) {
  const name = `${locationName}/operations/${uid()}`;
  st.operations[name] = { name, polls: Number(st.modes.op_polls), kind, response: { '@type': 'type.googleapis.com/google.cloud.run.v2.Service', ...response } };
  return opView(st.operations[name], false);
}
function opView(op, poll) {
  if (poll && op.polls > 0) op.polls -= 1;
  const done = op.polls <= 0;
  return { name: op.name, metadata: { '@type': 'type.googleapis.com/google.cloud.run.v2.Service', name: op.response.name }, done, ...(done ? { response: op.response } : {}) };
}

// ------------------------------------------------------------------ v1 view (gcloud)
const knownTemplateAnnotations = new Set(['autoscaling.knative.dev/maxScale', 'autoscaling.knative.dev/minScale', 'run.googleapis.com/cpu-throttling', 'run.googleapis.com/startup-cpu-boost', 'fake.run/v2-template']);
// gcloud's own client annotations: on the service they are v2's client/clientVersion, never a template change.
const clientAnnotations = new Set(['run.googleapis.com/client-name', 'run.googleapis.com/client-version']);
function v1Service(svc) {
  const p = publicService(svc);
  const [, project, , location, , short] = svc.name.split('/');
  const t = svc.template;
  const ann = { 'serving.knative.dev/creator': p.creator, 'serving.knative.dev/lastModifier': p.lastModifier, 'run.googleapis.com/ingress': ingressV1(p.ingress), 'run.googleapis.com/operation-id': uid() };
  if (svc.client) ann['run.googleapis.com/client-name'] = svc.client;
  if (svc.clientVersion) ann['run.googleapis.com/client-version'] = svc.clientVersion;
  return {
    apiVersion: 'serving.knative.dev/v1', kind: 'Service',
    metadata: { name: short, namespace: project, selfLink: `/apis/serving.knative.dev/v1/namespaces/${project}/services/${short}`, uid: svc.uid, resourceVersion: p.etag.replaceAll('"', ''), generation: svc.generationNum, creationTimestamp: svc.createTime, labels: { 'cloud.googleapis.com/location': location, ...(svc.labels ?? {}) }, annotations: { ...(svc.annotations ?? {}), ...ann } },
    spec: {
      template: {
        metadata: { labels: { ...(t.labels ?? {}) }, annotations: { ...(t.annotations ?? {}), 'autoscaling.knative.dev/maxScale': String(t.scaling?.maxInstanceCount ?? 100), 'fake.run/v2-template': JSON.stringify(t) } },
        spec: { containerConcurrency: t.maxInstanceRequestConcurrency, timeoutSeconds: parseInt(t.timeout, 10), serviceAccountName: t.serviceAccount, containers: t.containers.map((c) => ({ image: c.image, env: c.env ?? [], ports: (c.ports ?? []).map((x) => ({ name: x.name, containerPort: x.containerPort })), resources: { limits: c.resources?.limits ?? {} } })) },
      },
      traffic: svc.traffic.map((x) => ({ ...(x.type === LATEST ? { latestRevision: true } : { revisionName: x.revision }), percent: x.percent ?? 0, ...(x.tag ? { tag: x.tag } : {}) })),
    },
    status: {
      observedGeneration: svc.generationNum,
      conditions: ['Ready', 'ConfigurationsReady', 'RoutesReady'].map((type) => ({ type, status: 'True', lastTransitionTime: svc.updateTime })),
      latestReadyRevisionName: latestName(svc), latestCreatedRevisionName: svc.latestCreatedRevision?.split('/').pop(),
      traffic: svc.traffic.map((x) => ({ revisionName: x.type === LATEST ? latestName(svc) : x.revision, percent: x.percent ?? 0, ...(x.type === LATEST ? { latestRevision: true } : {}), ...(x.tag ? { tag: x.tag, url: `${BASE}/__run/${x.tag}---${short}` } : {}) })),
      url: p.uri, address: { url: p.uri },
    },
  };
}
const ingressV1 = (i) => ({ INGRESS_TRAFFIC_ALL: 'all', INGRESS_TRAFFIC_INTERNAL_ONLY: 'internal', INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER: 'internal-and-cloud-load-balancing' })[i] ?? 'all';

/** v1 replaceService body → v2 body. The template comes back from fake.run/v2-template; anything gcloud added to the
 * template's annotations (v1_template_drift=yes adds client-name, as a template change would) carries over. */
function fromV1(svc, body) {
  const ta = body.spec?.template?.metadata?.annotations ?? {};
  const template = ta['fake.run/v2-template'] ? JSON.parse(ta['fake.run/v2-template']) : clone(svc.template);
  const extra = Object.fromEntries(Object.entries(ta).filter(([k]) => !knownTemplateAnnotations.has(k) && (st.modes.v1_template_drift === 'yes' || !clientAnnotations.has(k))));
  if (st.modes.v1_template_drift === 'yes') extra['run.googleapis.com/client-name'] = body.metadata?.annotations?.['run.googleapis.com/client-name'] ?? 'gcloud';
  if (Object.keys(extra).length) template.annotations = { ...(template.annotations ?? {}), ...extra };
  const c0 = body.spec?.template?.spec?.containers?.[0];
  if (c0?.image) template.containers[0].image = c0.image;
  if (c0?.env) template.containers[0].env = c0.env.map((e) => ({ name: e.name, value: e.value }));
  template.labels = body.spec?.template?.metadata?.labels ?? template.labels;
  if (template.labels && !Object.keys(template.labels).length) delete template.labels;
  const ann = body.metadata?.annotations ?? {};
  return {
    template,
    traffic: (body.spec?.traffic ?? []).map((x) => ({ type: x.latestRevision ? LATEST : REVISION, ...(x.latestRevision ? {} : { revision: x.revisionName }), percent: x.percent ?? 0, ...(x.tag ? { tag: x.tag } : {}) })),
    client: ann['run.googleapis.com/client-name'] ?? svc.client,
    clientVersion: ann['run.googleapis.com/client-version'] ?? svc.clientVersion,
    labels: Object.fromEntries(Object.entries(body.metadata?.labels ?? {}).filter(([k]) => !k.startsWith('cloud.googleapis.com/'))),
  };
}

function v1Revision(rev) {
  const [, project, , location, , service, , short] = rev.name.split('/');
  return {
    apiVersion: 'serving.knative.dev/v1', kind: 'Revision',
    metadata: { name: short, namespace: project, uid: rev.uid, generation: 1, creationTimestamp: rev.createTime, labels: { 'serving.knative.dev/service': service, 'serving.knative.dev/configuration': service, 'cloud.googleapis.com/location': location, ...rev.labels }, annotations: { ...rev.annotations } },
    spec: { containerConcurrency: rev.maxInstanceRequestConcurrency, timeoutSeconds: parseInt(rev.timeout, 10), serviceAccountName: rev.serviceAccount, containers: rev.containers.map((c) => ({ image: c.image, env: c.env ?? [], ports: c.ports, resources: { limits: c.resources?.limits ?? {} } })) },
    status: { observedGeneration: 1, conditions: [{ type: 'Ready', status: 'True' }, { type: 'Active', status: 'True' }, { type: 'ContainerHealthy', status: 'True' }], imageDigest: `${rev.containers[0].image}@sha256:${'0'.repeat(64)}` },
  };
}

// ------------------------------------------------------------------ faults
/** A fault armed by rehearse.sh: { when: 'v2.create'|'v2.patch'|'v2.delete'|'v1.replace'|'run.rc'|'run.main'|'iam.set', status, message, times }. */
function takeFault(when) {
  const f = st.faults.find((x) => x.when === when && (x.times ?? 1) > 0);
  if (!f) return null;
  f.times = (f.times ?? 1) - 1;
  return f;
}
function maybeFail(when) {
  const f = takeFault(when);
  if (f) throw new ApiError(f.status ?? 400, f.code ?? 'FAILED_PRECONDITION', f.message ?? `fault injected at ${when}`);
}

// ------------------------------------------------------------------ HTTP
const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=UTF-8' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve) => {
  let s = '';
  req.on('data', (d) => (s += d)).on('end', () => resolve(s ? JSON.parse(s) : {}));
});

async function route(req, res) {
  const url = new URL(req.url, BASE);
  const p = decodeURIComponent(url.pathname);
  const m = req.method;
  const body = ['POST', 'PATCH', 'PUT'].includes(m) ? await readBody(req) : {};
  st.log.push({ at: now(), m, p: p + url.search, ua: String(req.headers['user-agent'] ?? '').slice(0, 60) });
  if (st.log.length > 2000) st.log.splice(0, st.log.length - 2000);

  // control
  if (p === '/__fake/state') return json(res, 200, st);
  if (p === '/__fake/log') return json(res, 200, st.log);
  if (p === '/__fake/fault' && m === 'POST') return (st.faults.push(body), json(res, 200, st.faults));
  if (p === '/__fake/mode' && m === 'POST') return (Object.assign(st.modes, body), json(res, 200, st.modes));
  if (p === '/__fake/reset' && m === 'POST') return ((st = { services: {}, revisions: {}, operations: {}, iam: {}, modes: { ...DEFAULT_MODES, ...body }, faults: [], log: [] }), json(res, 200, st.modes));

  // the service's URLs (hello sample)
  let r = /^\/__run\/(?:([a-z0-9-]+)---)?([a-z0-9-]+)(\/.*)?$/.exec(p);
  if (r) {
    const svc = Object.values(st.services).find((s) => s.name.endsWith(`/services/${r[2]}`));
    if (!svc) return (res.writeHead(404), res.end('Not Found'));
    const target = r[1] ? svc.traffic.find((t) => t.tag === r[1]) : svc.traffic.filter((t) => t.percent > 0).sort((a, b) => b.percent - a.percent)[0];
    if (!target) return (res.writeHead(404), res.end('Not Found'));
    if (takeFault(r[1] ? 'run.rc' : 'run.main')) return (res.writeHead(503), res.end('Service Unavailable'));
    const rev = target.type === REVISION ? target.revision : latestName(svc);
    const version = st.revisions[`${svc.name}/revisions/${rev}`]?.containers?.[0]?.env?.find((e) => e.name === 'SERVICE_VERSION')?.value ?? '';
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end(`<html><body><h1>It's running!</h1><p>Service: ${r[2]}</p><p>Revision: ${rev}</p><!-- SERVICE_VERSION=${version} --></body></html>\n`);
  }

  // v2
  r = /^\/v2\/(projects\/[^/]+\/locations\/[^/]+)\/services$/.exec(p);
  if (r && m === 'POST') {
    maybeFail('v2.create');
    const id = url.searchParams.get('serviceId');
    if (!/^[a-z]([a-z0-9-]{0,47}[a-z0-9])?$/.test(id ?? '')) throw bad(`Invalid serviceId '${id}'.`);
    const svc = upsert(`${r[1]}/services/${id}`, body, { create: true });
    return json(res, 200, operation(r[1], 'create', svc));
  }
  r = /^\/v2\/(projects\/[^/]+\/locations\/[^/]+)\/operations\/([^/]+)$/.exec(p);
  if (r && m === 'GET') {
    const op = st.operations[`${r[1]}/operations/${r[2]}`];
    if (!op) throw notFound(`Operation ${r[2]} not found`);
    return json(res, 200, opView(op, true));
  }
  r = /^\/v2\/((projects\/[^/]+\/locations\/[^/]+)\/services\/[^/:]+):(getIamPolicy|setIamPolicy)$/.exec(p);
  if (r) {
    if (!st.services[r[1]]) throw notFound(`Resource '${r[1]}' was not found`);
    if (r[3] === 'getIamPolicy') return json(res, 200, st.iam[r[1]] ?? { version: 1, etag: 'ACAB' });
    maybeFail('iam.set');
    const pol = body.policy ?? {};
    for (const b of pol.bindings ?? []) for (const mem of b.members ?? []) if (mem === 'allUsers' && st.modes.org_policy_denies_all_users === 'yes') throw new ApiError(400, 'FAILED_PRECONDITION', 'One or more users named in the policy do not belong to a permitted customer.');
    st.iam[r[1]] = { version: pol.version ?? 1, bindings: pol.bindings ?? [], etag: crypto.randomBytes(6).toString('base64') };
    return json(res, 200, st.iam[r[1]]);
  }
  r = /^\/v2\/((projects\/[^/]+\/locations\/[^/]+)\/services\/[^/]+)\/revisions(?:\/([^/]+))?$/.exec(p);
  if (r && m === 'GET') {
    if (!st.services[r[1]]) throw notFound(`Resource '${r[1]}' was not found`);
    if (r[3]) {
      const rev = st.revisions[`${r[1]}/revisions/${r[3]}`];
      if (!rev) throw notFound(`Revision '${r[3]}' was not found`);
      return json(res, 200, rev);
    }
    return json(res, 200, { revisions: Object.values(st.revisions).filter((x) => x.service === r[1]).sort((a, b) => (a.createTime < b.createTime ? 1 : -1)) });
  }
  r = /^\/v2\/((projects\/[^/]+\/locations\/[^/]+)\/services\/[^/:]+)$/.exec(p);
  if (r) {
    if (m === 'GET') {
      const svc = st.services[r[1]];
      if (!svc) throw notFound(`Resource '${r[1].split('/').pop()}' of kind 'SERVICE' in region '${r[2].split('/').pop()}' in project '${r[2].split('/')[1]}' does not exist.`);
      return json(res, 200, publicService(svc));
    }
    if (m === 'PATCH') {
      maybeFail('v2.patch');
      const svc = upsert(r[1], body, { create: false });
      return json(res, 200, operation(r[2], 'update', svc));
    }
    if (m === 'DELETE') {
      maybeFail('v2.delete');
      const svc = st.services[r[1]];
      if (!svc) throw notFound(`Resource '${r[1]}' was not found`);
      const pub = publicService(svc);
      delete st.services[r[1]];
      delete st.iam[r[1]];
      for (const k of Object.keys(st.revisions)) if (k.startsWith(`${r[1]}/`)) delete st.revisions[k];
      return json(res, 200, operation(r[2], 'delete', pub));
    }
  }

  // v1 (gcloud)
  r = /^\/apis\/serving\.knative\.dev\/v1\/namespaces\/([^/]+)\/services\/([^/]+)$/.exec(p);
  if (r) {
    const svc = Object.values(st.services).find((s) => s.name.startsWith(`projects/${r[1]}/`) && s.name.endsWith(`/services/${r[2]}`));
    if (!svc) throw notFound(`Resource '${r[2]}' of kind 'SERVICE' in project '${r[1]}' does not exist.`);
    if (m === 'GET') return json(res, 200, v1Service(svc));
    if (m === 'PUT') {
      maybeFail('v1.replace');
      upsert(svc.name, fromV1(svc, body), { create: false });
      return json(res, 200, v1Service(st.services[svc.name]));
    }
  }
  r = /^\/apis\/serving\.knative\.dev\/v1\/namespaces\/([^/]+)\/revisions(?:\/([^/]+))?$/.exec(p);
  if (r && m === 'GET') {
    const revs = Object.values(st.revisions).filter((x) => x.name.startsWith(`projects/${r[1]}/`));
    if (r[2]) {
      const rev = revs.find((x) => x.name.endsWith(`/revisions/${r[2]}`));
      if (!rev) throw notFound(`Revision '${r[2]}' does not exist.`);
      return json(res, 200, v1Revision(rev));
    }
    const sel = url.searchParams.get('labelSelector') ?? '';
    const want = /serving\.knative\.dev\/service=([a-z0-9-]+)/.exec(sel)?.[1];
    return json(res, 200, { apiVersion: 'serving.knative.dev/v1', kind: 'RevisionList', metadata: {}, items: revs.filter((x) => !want || x.service.endsWith(`/services/${want}`)).sort((a, b) => (a.createTime < b.createTime ? 1 : -1)).map(v1Revision) });
  }
  throw notFound(`fake: no route for ${m} ${p}`);
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    const code = err.code && Number.isInteger(err.code) ? err.code : 500;
    if (code === 500) console.error(err);
    st.log.push({ at: now(), error: code, message: err.message });
    json(res, code, { error: { code, message: err.message, status: err.status ?? 'INTERNAL' } });
  } finally {
    save();
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`cloudrun-fake on ${BASE} (state ${STATE}; modes ${JSON.stringify(st.modes)})`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => (save(), process.exit(0)));
