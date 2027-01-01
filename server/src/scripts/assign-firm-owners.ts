import { type Prisma, PrismaClient } from '@prisma/client';
import { TeamClient, type TeamSource } from '../identity/team-client.js';
import { firmOwnerAudit, rankFirmOwners, type FirmOwnerCandidate } from '../firm-owner.js';
import { isReviewers } from '../reviewers.js';

/**
 * MUT-2651 (ADR-792): names an owner on every firm that has members and none. Run once, after the API release that
 * carries migration `mut2651_firm_owner`, and only on Basel's command, after he has read the dry run:
 *
 *   npm run owners:assign              # DRY RUN (the default): lists who would be assigned and why; writes nothing
 *   npm run owners:assign -- --apply   # assigns, one audit row each; a second run assigns nothing
 *
 * Production: `TF_STATE_BUCKET=<bucket> npm run db:run -- npm run owners:assign [-- --apply]`.
 *
 * Who: the earliest-created account among the firm's partners (OWNER members); a firm with none: among its members.
 * Active, not-closing accounts come first. A firm nobody has joined is listed and left alone: its first member is named
 * by the database when they join. Businesses a partner app created that wait for their person's first sign-in are
 * listed on their own.
 *
 * BAR-46: the Team mirror (scripts/team-backfill/plan.ts) takes a firm's first OWNER by user id, and its reconciler
 * changes the owner of a mirrored business to the one assigned here (Team 0.16.0; before it, OWNER_CHANGED). The report
 * flags every pick that differs, and says whether that business is already mirrored when TEAM_SERVICE_URL and
 * TEAM_SERVICE_SECRET are set.
 */

const DAY_MS = 86_400_000;

export type OwnerFlag = 'NOT_A_PARTNER' | 'CLOSE_CALL' | 'OLDER_ACCOUNT_SKIPPED' | 'NOT_ACTIVE';

export interface PlannedOwner {
  userId: string;
  email: string;
  name: string;
  /** The MTB3A membership role, and Malafat's own where Malafat sent the person. */
  role: string;
  malafatRole: string | null;
  createdAt: Date;
  why: string;
  flags: OwnerFlag[];
}

export interface FirmPlan {
  organizationId: string;
  name: string;
  kind: string;
  members: number;
  /** Null: nobody has joined, so there is no one to assign. */
  owner: PlannedOwner | null;
  /** Made by a partner app and still waiting for its person's first sign-in: nobody has joined. */
  awaitingPartnerSignIn: boolean;
  /** The pick is not the first OWNER by user id, which the Team mirror takes as its owner. */
  differsFromTeamPick: boolean;
  /** 'none': no team yet. 'unknown': the Team service was not asked or did not answer. */
  team: TeamSource | 'none' | 'unknown';
}

/** Where the Team service keeps this business's copy; null = it has none. */
export type TeamSourceOf = (organizationId: string) => Promise<TeamSource | null>;

type Db = PrismaClient | Prisma.TransactionClient;

interface Person extends FirmOwnerCandidate {
  email: string;
  name: string;
  malafatRole: string | null;
}

async function peopleOf(db: Db, organizationId: string): Promise<Person[]> {
  const [members, seats] = await Promise.all([
    db.membership.findMany({ where: { organizationId }, include: { user: { select: { email: true, displayName: true, status: true, deleteAfter: true, createdAt: true } } } }),
    db.externalIdentity.findMany({ where: { organizationId, provider: 'MALAFAT', removedAt: null, userId: { not: null } }, select: { userId: true, malafatRole: true } }),
  ]);
  const malafatRoles = new Map(seats.map((s) => [s.userId, s.malafatRole]));
  return members.map((m) => ({
    userId: m.userId,
    role: m.role,
    status: m.user.status,
    closing: m.user.deleteAfter !== null,
    userCreatedAt: m.user.createdAt,
    email: m.user.email,
    name: m.user.displayName,
    malafatRole: malafatRoles.get(m.userId) ?? null,
  }));
}

/** The pick and what Basel should check by eye. */
export function planOwner(people: readonly Person[]): PlannedOwner | null {
  const [first] = rankFirmOwners(people);
  if (!first) return null;
  const picked = people.find((p) => p.userId === first.userId)!;
  const partner = picked.role === 'OWNER';
  const peers = people.filter((p) => p.userId !== picked.userId && (p.role === 'OWNER') === partner);
  const flags: OwnerFlag[] = [];
  if (!partner || (picked.malafatRole !== null && picked.malafatRole !== 'PARTNER')) flags.push('NOT_A_PARTNER');
  if (peers.some((p) => Math.abs(p.userCreatedAt.getTime() - picked.userCreatedAt.getTime()) <= DAY_MS)) flags.push('CLOSE_CALL');
  if (peers.some((p) => p.userCreatedAt < picked.userCreatedAt)) flags.push('OLDER_ACCOUNT_SKIPPED');
  if (picked.status !== 'ACTIVE' || picked.closing) flags.push('NOT_ACTIVE');
  const among = partner ? `${peers.length + 1} partner(s)` : `${people.length} member(s), no partner among them`;
  return {
    userId: picked.userId,
    email: picked.email,
    name: picked.name,
    role: picked.role,
    malafatRole: picked.malafatRole,
    createdAt: picked.userCreatedAt,
    why: `earliest-created active account of ${among}`,
    flags,
  };
}

const OWNERLESS = { ownerUserId: null, personalOwnerUserId: null, firmOwnerUserId: null } as const;

/** Every firm without an owner, oldest first. Reads only. `only` narrows the run (tests). */
export async function planFirmOwners(db: Db, only?: readonly string[], teamSourceOf?: TeamSourceOf): Promise<FirmPlan[]> {
  const firms = await db.organization.findMany({
    where: { ...OWNERLESS, ...(only ? { id: { in: [...only] } } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, memberSyncAt: true, integrations: { select: { provider: true } } },
  });
  const plans: FirmPlan[] = [];
  // MUT-2860: the store reviewers' business gets its owner by hand, never from this run.
  for (const firm of firms.filter((f) => !isReviewers(f.id))) {
    const people = await peopleOf(db, firm.id);
    const apps = firm.integrations.map((i) => i.provider).join(', ');
    const owner = planOwner(people);
    const teamPick = people.filter((p) => p.role === 'OWNER').map((p) => p.userId).sort((a, b) => a.localeCompare(b))[0];
    let team: FirmPlan['team'] = 'unknown';
    if (teamSourceOf) {
      try {
        team = (await teamSourceOf(firm.id)) ?? 'none';
      } catch {
        team = 'unknown';
      }
    }
    const partnerMade = !owner && (await db.auditEvent.findFirst({ where: { organizationId: firm.id, action: 'organization.provisioned_for_partner' }, select: { id: true } })) !== null;
    plans.push({
      organizationId: firm.id,
      name: firm.name,
      kind: firm.memberSyncAt ? 'Malafat firm' : apps ? `connected to ${apps}` : 'operator firm',
      members: people.length,
      owner,
      awaitingPartnerSignIn: partnerMade,
      differsFromTeamPick: owner !== null && teamPick !== undefined && teamPick !== owner.userId,
      team,
    });
  }
  return plans;
}

/** Assigns one firm under its row lock, re-reading the pick there; null when it already has an owner or nobody joined. */
async function assignOne(db: PrismaClient, organizationId: string): Promise<PlannedOwner | null> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR NO KEY UPDATE`;
    if (!(await tx.organization.findFirst({ where: { id: organizationId, ...OWNERLESS }, select: { id: true } }))) return null;
    const owner = planOwner(await peopleOf(tx, organizationId));
    if (!owner) {
      // Nobody to name: whoever joins first is the owner.
      await tx.organization.update({ where: { id: organizationId }, data: { firmOwnerAuto: true } });
      return null;
    }
    await tx.organization.update({ where: { id: organizationId }, data: { firmOwnerUserId: owner.userId, firmOwnerAuto: false } });
    const { metadata, ...row } = firmOwnerAudit(organizationId, owner.userId, 'one_time_script');
    await tx.auditEvent.create({ data: { ...row, metadata: { ...metadata, role: owner.role, flags: owner.flags } } });
    return owner;
  });
}

export async function assignFirmOwners(db: PrismaClient, options: { apply?: boolean; only?: readonly string[]; teamSourceOf?: TeamSourceOf } = {}): Promise<{ plans: FirmPlan[]; assigned: number }> {
  const plans = await planFirmOwners(db, options.only, options.teamSourceOf);
  if (!options.apply) return { plans, assigned: 0 };
  let assigned = 0;
  const done: FirmPlan[] = [];
  for (const plan of plans) {
    const owner = await assignOne(db, plan.organizationId);
    if (owner) assigned += 1;
    done.push({ ...plan, owner });
  }
  return { plans: done, assigned };
}

export function reportLines(plans: readonly FirmPlan[], apply: boolean): string[] {
  const named = plans.filter((p) => p.owner);
  const empty = plans.filter((p) => !p.owner && !p.awaitingPartnerSignIn);
  const waiting = plans.filter((p) => !p.owner && p.awaitingPartnerSignIn);
  const differs = named.filter((p) => p.differsFromTeamPick);
  const mirrored = differs.filter((p) => p.team === 'MIRROR');
  const unasked = differs.filter((p) => p.team === 'unknown');
  const line = (p: FirmPlan & { owner: PlannedOwner }) => {
    const o = p.owner;
    const role = o.malafatRole ? `${o.role}, Malafat ${o.malafatRole}` : o.role;
    const checks = [...o.flags, ...(p.differsFromTeamPick ? [`TEAM_PICK_DIFFERS (team: ${p.team})`] : [])];
    const flags = checks.length > 0 ? `  CHECK: ${checks.join(', ')}` : '';
    return `${p.organizationId}  "${p.name}" (${p.kind}) → ${o.name} <${o.email}> [${role}], account of ${o.createdAt.toISOString().slice(0, 10)}: ${o.why}${flags}`;
  };
  return [
    `${apply ? 'Assigned' : 'DRY RUN, nothing changed. Would assign'}: ${named.length}`,
    ...named.map((p) => line(p as FirmPlan & { owner: PlannedOwner })),
    `No one to assign (nobody has joined; the first member becomes the owner): ${empty.length}`,
    ...empty.map((p) => `${p.organizationId}  "${p.name}" (${p.kind})`),
    `Partner-made businesses waiting for their first sign-in (left as they are): ${waiting.length}`,
    ...waiting.map((p) => `${p.organizationId}  "${p.name}" (${p.kind})`),
    `Picks that differ from the Team mirror's (first partner by user id): ${differs.length}; already mirrored: ${mirrored.length}${unasked.length > 0 ? `; mirror state unknown: ${unasked.length} (set TEAM_SERVICE_URL and TEAM_SERVICE_SECRET)` : ''}`,
    `To check by eye: ${named.filter((p) => p.owner!.flags.length > 0 || p.differsFromTeamPick).length}`,
  ];
}

const isMain = process.argv[1]?.endsWith('assign-firm-owners.ts') || process.argv[1]?.endsWith('assign-firm-owners.js');
if (isMain) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('owners:assign: DATABASE_URL is not set');
    process.exit(1);
  }
  const unknown = process.argv.slice(2).filter((a) => a !== '--apply');
  if (unknown.length > 0) {
    console.error(`owners:assign: unknown argument ${unknown.join(' ')} (only --apply; without it nothing is written)`);
    process.exit(1);
  }
  const apply = process.argv.includes('--apply');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const base = process.env.TEAM_SERVICE_URL;
    const secret = process.env.TEAM_SERVICE_SECRET;
    const client = base && secret ? new TeamClient({ baseUrl: base, app: 'mtb3a', secret }) : null;
    const { plans } = await assignFirmOwners(db, { apply, ...(client ? { teamSourceOf: async (id: string) => (await client.state(id))?.source ?? null } : {}) });
    console.log(reportLines(plans, apply).join('\n'));
  } finally {
    await db.$disconnect();
  }
}
