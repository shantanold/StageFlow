/**
 * Import the Project Tracking Sheet (referral, discount, special purchases and
 * staging / destaging day costs) onto jobs, so the Profit report can use it.
 *
 * 1. Convert the spreadsheet to JSON (stdlib Python, no installs):
 *      python3 -I scripts/trackingSheetToJson.py "/path/to/_Tracking Sheet.xlsx" \
 *        > scripts/data/tracking_sheet_parsed.json
 * 2. Dry run (default, writes nothing):
 *      ORG_SLUG=<org slug> npx ts-node --transpile-only scripts/importTrackingSheet.ts
 * 3. Write:   add --apply
 *    Also create completed historical jobs for rows that match no job:
 *            add --create-missing (with --apply)
 *
 * Against production: prefix with `railway run env ORG_SLUG=...`.
 *
 * Matched jobs (by street address) only get blank fields filled; values already
 * on a job are never overwritten. Created jobs are `completed`, start and
 * expected end on the staging date, with no actual end date (unknown).
 */
import { PrismaClient, Prisma } from "@prisma/client";
import * as fs from "fs";
import * as path from "path";
import { streetKey } from "./lib/addressKey";

type SheetRow = {
  client: string;
  address: string | null;
  referred_by: string | null;
  staging_date: string | null;
  initial_bid: number | null;
  discount: number | null;
  final_offer: number | null;
  special_purchases: number | null;
  stage_mover_cost: number | null;
  stage_labor_cost: number | null;
  stage_other_cost: number | null;
  stage_notes: string | null;
  destage_mover_cost: number | null;
  destage_labor_cost: number | null;
  destage_other_cost: number | null;
  destage_notes: string | null;
  income: number | null;
};

const COST_KEYS = [
  "special_purchases",
  "stage_mover_cost",
  "stage_labor_cost",
  "stage_other_cost",
  "destage_mover_cost",
  "destage_labor_cost",
  "destage_other_cost",
] as const;

/** Sheet values destined for a job, before the "only fill blanks" filter. */
function sheetFields(row: SheetRow): Record<string, unknown> {
  const finalOffer = row.final_offer ?? row.initial_bid;
  // Discount: use the column, else derive it from bid − final offer.
  const discount =
    row.discount ??
    (row.initial_bid != null && row.final_offer != null && row.initial_bid > row.final_offer
      ? row.initial_bid - row.final_offer
      : null);
  const fields: Record<string, unknown> = {
    referred_by: row.referred_by,
    amount: finalOffer,
    discount: discount && discount > 0 ? discount : null,
  };
  for (const k of COST_KEYS) fields[k] = row[k];
  return fields;
}

function costNotes(row: SheetRow): string | null {
  const parts = [
    row.stage_notes ? `Staging day: ${row.stage_notes}` : null,
    row.destage_notes ? `Destaging day: ${row.destage_notes}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("\n") : null;
}

/** "8739 Arbor Trail, Missouri City, TX 77459" → street / city / state / zip (best effort). */
function splitAddress(full: string) {
  const zip = full.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? "";
  const rest = full.replace(/\b\d{5}(?:-\d{4})?\s*$/, "").replace(/[,\s]+$/, "");
  const state = /\bTX\b|\bTexas\b/i.test(rest) ? "TX" : "";
  const noState = rest.replace(/[,\s]*\b(TX|Texas)\b\.?\s*$/i, "");
  const commaParts = noState.split(",").map((p) => p.trim()).filter(Boolean);
  if (commaParts.length >= 2) {
    return { address: commaParts[0], city: titleCase(commaParts.slice(1).join(", ")), state, zip };
  }
  // No commas ("1302 Leigh Garden Dr. Sugar Land"): split after the last street suffix.
  const m = noState.match(STREET_THEN_CITY);
  if (m) return { address: m[1].trim(), city: titleCase(m[2].trim()), state, zip };
  return { address: noState.trim(), city: "", state, zip };
}

const STREET_THEN_CITY =
  /^(.*\b(?:dr|drive|ln|lane|ct|court|st|street|ave|rd|road|way|pl|place|trail|trl|crossing|pass|blvd|cir|circle|pkwy)\.?)\s+([a-z][a-z .]*)$/i;

function titleCase(s: string): string {
  return s.replace(/\b([a-z])([a-z]*)/gi, (_, a: string, b: string) => a.toUpperCase() + b.toLowerCase());
}

async function main() {
  const apply = process.argv.includes("--apply");
  const createMissing = process.argv.includes("--create-missing");
  const orgSlug = process.env.ORG_SLUG;
  if (!orgSlug) {
    console.error("Set ORG_SLUG to the organization to import into.");
    process.exit(1);
  }
  const jsonPath =
    process.env.TRACKING_SHEET_JSON ?? path.resolve(__dirname, "data/tracking_sheet_parsed.json");
  if (!fs.existsSync(jsonPath)) {
    console.error(`Parsed sheet JSON not found at ${jsonPath}. Run scripts/trackingSheetToJson.py first.`);
    process.exit(1);
  }
  const sheet = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as SheetRow[];

  const prisma = new PrismaClient();
  const org = await prisma.organization.findUnique({ where: { slug: orgSlug } });
  if (!org) {
    console.error(`No organization with slug "${orgSlug}".`);
    process.exit(1);
  }
  const manager = await prisma.user.findFirst({
    where: { org_id: org.id, role: "manager", is_active: true },
    orderBy: { created_at: "asc" },
  });

  const jobs = await prisma.job.findMany({
    where: { org_id: org.id, status: { not: "cancelled" } },
  });
  const jobsByStreet = new Map<string, typeof jobs>();
  for (const job of jobs) {
    const k = streetKey(job.address);
    jobsByStreet.set(k, [...(jobsByStreet.get(k) ?? []), job]);
  }

  let updated = 0;
  let created = 0;
  let skipped = 0;
  const tag = apply ? "" : "[dry-run] ";

  for (const row of sheet) {
    const label = `${row.client} — ${row.address ?? "(no address)"}`;
    // Match on street address; rows with no address fall back to client + staging
    // date, which also keeps re-runs from creating the same historical job twice.
    const candidates = row.address
      ? jobsByStreet.get(streetKey(splitAddress(row.address).address)) ?? []
      : jobs.filter(
          (j) =>
            j.client_name.trim().toLowerCase() === row.client.trim().toLowerCase() &&
            row.staging_date != null &&
            j.start_date.toISOString().slice(0, 10) === row.staging_date,
        );
    // Several jobs at one address (re-stagings): prefer the one starting nearest the sheet's staging date.
    const job = candidates.sort((a, b) => {
      if (!row.staging_date) return 0;
      const t = new Date(row.staging_date).getTime();
      return Math.abs(a.start_date.getTime() - t) - Math.abs(b.start_date.getTime() - t);
    })[0];

    if (job) {
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(sheetFields(row))) {
        if (v != null && (job as Record<string, unknown>)[k] == null) data[k] = v;
      }
      if (Object.keys(data).length === 0) {
        console.log(`${tag}up to date: ${label}`);
        continue;
      }
      console.log(`${tag}UPDATE ${job.address} ← ${label}: ${Object.keys(data).join(", ")}`);
      if (apply) await prisma.job.update({ where: { id: job.id }, data });
      updated += 1;
      continue;
    }

    if (!createMissing) {
      console.log(`no matching job: ${label}`);
      skipped += 1;
      continue;
    }
    if (!row.staging_date) {
      console.log(`skip (no staging date): ${label}`);
      skipped += 1;
      continue;
    }
    if (!manager) {
      console.error(`No active manager in "${orgSlug}" to set as the creator of imported jobs.`);
      process.exit(1);
    }

    const where = row.address ? splitAddress(row.address) : { address: "(address not recorded)", city: "", state: "TX", zip: "" };
    const date = new Date(row.staging_date);
    const fields = Object.fromEntries(
      Object.entries(sheetFields(row)).map(([k, v]) => [k, v ?? null]),
    );
    const data: Prisma.JobUncheckedCreateInput = {
      org_id: org.id,
      ...where,
      client_name: row.client,
      client_contact: "",
      status: "completed",
      start_date: date,
      expected_end_date: date,
      created_by: manager.id,
      notes: ["Imported from Project Tracking Sheet.", costNotes(row)].filter(Boolean).join("\n"),
      ...(fields as Partial<Prisma.JobUncheckedCreateInput>),
    };
    console.log(`${tag}CREATE completed job ${where.address} (${row.staging_date}) ← ${row.client}`);
    if (apply) await prisma.job.create({ data });
    created += 1;
  }

  console.log(
    `\n${tag}${sheet.length} sheet rows: ${updated} jobs updated, ${created} jobs created, ${skipped} unmatched/skipped.` +
      (!apply ? " Re-run with --apply to write." : ""),
  );
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
