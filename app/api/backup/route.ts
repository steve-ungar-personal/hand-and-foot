import { NextResponse } from "next/server";
import { store } from "@/lib/db";

export const dynamic = "force-dynamic";

const PREFIX = "backups/hand-and-foot-";
const KEEP_DAYS = 90;
const cutoff = () => Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;

/** Where backups are written. Vercel: private Blob. Cloudflare: the BACKUPS R2 bucket binding. */
interface Target {
  save(name: string, body: string): Promise<string>;
  /** Deletes backups older than KEEP_DAYS; returns how many. */
  prune(): Promise<number>;
}

async function vercelBlobTarget(): Promise<Target> {
  const { del, list, put } = await import("@vercel/blob");
  return {
    async save(name, body) {
      const { pathname } = await put(name, body, { access: "private", contentType: "application/json" });
      return pathname;
    },
    async prune() {
      const old: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await list({ prefix: PREFIX, cursor });
        for (const b of page.blobs) if (b.uploadedAt.getTime() < cutoff()) old.push(b.url);
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      if (old.length) await del(old);
      return old.length;
    },
  };
}

// Minimal shape of the Cloudflare R2 binding that is used here.
interface R2Bucket {
  put(key: string, value: string, opts?: unknown): Promise<unknown>;
  list(opts: { prefix: string; cursor?: string }): Promise<{
    objects: { key: string; uploaded: Date }[];
    truncated: boolean;
    cursor?: string;
  }>;
  delete(keys: string[]): Promise<void>;
}

async function r2Target(bucket: R2Bucket): Promise<Target> {
  return {
    async save(name, body) {
      await bucket.put(name, body, { httpMetadata: { contentType: "application/json" } });
      return name;
    },
    async prune() {
      const old: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await bucket.list({ prefix: PREFIX, cursor });
        for (const o of page.objects) if (o.uploaded.getTime() < cutoff()) old.push(o.key);
        if (!page.truncated) break;
        cursor = page.cursor;
      }
      for (let i = 0; i < old.length; i += 1000) await bucket.delete(old.slice(i, i + 1000));
      return old.length;
    },
  };
}

async function backupTarget(): Promise<Target> {
  if (process.env.BLOB_READ_WRITE_TOKEN) return vercelBlobTarget();
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const bucket = (getCloudflareContext().env as { BACKUPS?: R2Bucket }).BACKUPS;
    if (bucket) return r2Target(bucket);
  } catch {
    // Not running on Cloudflare.
  }
  throw new Error("No backup storage: set BLOB_READ_WRITE_TOKEN (Vercel) or bind an R2 bucket named BACKUPS (Cloudflare).");
}

/** Daily backup. Run by the Vercel cron in vercel.json or the GitHub Actions schedule (backup.yml). */
export async function GET(req: Request) {
  // Both schedulers send "Authorization: Bearer <CRON_SECRET>". Without a secret configured, nobody gets in.
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const [games, leagues, teams] = await Promise.all([store.listGames(), store.listLeagues(), store.listTeams()]);
    const target = await backupTarget();
    const savedAt = new Date().toISOString();
    // The time is part of the name, so a later run never overwrites an earlier backup.
    const pathname = await target.save(
      `${PREFIX}${savedAt.replace(/:/g, "-")}.json`,
      JSON.stringify({ savedAt, games, leagues, teams }),
    );
    const counts = { games: games.length, leagues: leagues.length, teams: teams.length };
    console.log("Backup saved", pathname, counts);
    // Only reached once today's backup is saved, so a failed save never removes older ones.
    const deleted = await target.prune();
    console.log("Old backups deleted:", deleted);
    return NextResponse.json({ pathname, ...counts, deleted });
  } catch (e) {
    console.error("Backup failed", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
