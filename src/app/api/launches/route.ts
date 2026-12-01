import { NextResponse } from "next/server";
import { isAddress, verifyMessage, type Address } from "viem";
import { getKv } from "@/lib/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// Feed storage namespace. A fresh list for Elysium: records from the old
// Robinhood Chain (Pons) lists point at tokens on another chain, so they are
// left in place but no longer read.
const KEY = "vibz:launches:elysium";

/** A coin launched through Vibz (always on Montra). */
export interface LaunchRecord {
  token: string;
  /** The Montra pool id (Uniswap v4). */
  poolId?: string;
  version: "montra";
  name: string;
  symbol: string;
  logo: string;
  /** What was tokenized: a fomo.family profile or a feed. */
  kind?: "profile" | "feed";
  /** The fomo.family handle this coin represents. */
  handle?: string;
  twitter?: string;
  telegram?: string;
  website?: string;
  deployer: string;
  txHash: string;
  createdAt: number;
}

/** GET /api/launches?limit=48 - newest profile launches (from KV). */
export async function GET(req: Request) {
  const kv = getKv();
  if (!kv) return NextResponse.json({ items: [] });

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 48), 1), 100);
  const token = searchParams.get("token"); // optional: fetch one record
  const deployer = searchParams.get("deployer"); // optional: filter by creator

  const raw = (await kv.lrange<LaunchRecord | string>(KEY, 0, 199)) ?? [];
  const all = raw
    .map((r) => (typeof r === "string" ? safeParse(r) : r))
    .filter((r): r is LaunchRecord => !!r && isAddress(r.token));

  // Single-token lookup (used as an image/metadata fallback on the profile page).
  if (token && isAddress(token)) {
    const item = all.find((r) => r.token.toLowerCase() === token.toLowerCase()) ?? null;
    return NextResponse.json({ item });
  }

  const items = all
    .filter((r) => (deployer && isAddress(deployer) ? r.deployer.toLowerCase() === deployer.toLowerCase() : true))
    .slice(0, limit);

  return NextResponse.json({ items });
}

/** POST /api/launches - record a profile launch made through Vibz. */
export async function POST(req: Request) {
  const kv = getKv();
  if (!kv) return NextResponse.json({ error: "Storage not configured." }, { status: 503 });

  let body: Partial<LaunchRecord>;
  try {
    body = (await req.json()) as Partial<LaunchRecord>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.token || !isAddress(body.token)) {
    return NextResponse.json({ error: "Missing/invalid token address." }, { status: 400 });
  }

  const record: LaunchRecord = {
    token: body.token,
    poolId: typeof body.poolId === "string" && /^0x[0-9a-fA-F]{64}$/.test(body.poolId) ? body.poolId : undefined,
    version: "montra",
    name: String(body.name ?? "").slice(0, 80),
    symbol: String(body.symbol ?? "").slice(0, 16),
    logo: String(body.logo ?? "").slice(0, 2000),
    kind: body.kind === "feed" ? "feed" : "profile",
    handle: body.handle ? String(body.handle).slice(0, 80) : undefined,
    twitter: body.twitter ? String(body.twitter).slice(0, 200) : undefined,
    telegram: body.telegram ? String(body.telegram).slice(0, 200) : undefined,
    website: body.website ? String(body.website).slice(0, 200) : undefined,
    deployer:
      body.deployer && isAddress(body.deployer)
        ? body.deployer
        : "0x0000000000000000000000000000000000000000",
    txHash: String(body.txHash ?? "").slice(0, 80),
    createdAt: Date.now(),
  };

  await kv.lpush(KEY, JSON.stringify(record));
  await kv.ltrim(KEY, 0, 199); // cap the list

  return NextResponse.json({ ok: true });
}

/** The message a creator signs to remove one of their launches from the feed. */
function removeMessage(token: string): string {
  return `Remove ${token.toLowerCase()} from the Vibz feed`;
}

/**
 * DELETE /api/launches - remove a launch record from the feed.
 * Body: { token, address, signature }. Authorized only when the signature over
 * removeMessage(token) recovers to the record's deployer.
 */
export async function DELETE(req: Request) {
  const kv = getKv();
  if (!kv) return NextResponse.json({ error: "Storage not configured." }, { status: 503 });

  let body: { token?: string; address?: string; signature?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { token, address, signature } = body;
  if (!token || !isAddress(token) || !address || !isAddress(address) || !signature) {
    return NextResponse.json({ error: "token, address and signature are required." }, { status: 400 });
  }

  let validSig = false;
  try {
    validSig = await verifyMessage({
      address: address as Address,
      message: removeMessage(token),
      signature: signature as `0x${string}`,
    });
  } catch {
    validSig = false;
  }
  if (!validSig) return NextResponse.json({ error: "Bad signature." }, { status: 401 });

  const admin = (process.env.ADMIN_ADDRESS ?? "").toLowerCase();
  const raw = (await kv.lrange<LaunchRecord | string>(KEY, 0, 999)) ?? [];

  let removed = 0;
  for (const item of raw) {
    const rec = typeof item === "string" ? safeParse(item) : item;
    if (!rec || rec.token.toLowerCase() !== token.toLowerCase()) continue;
    const authorized =
      rec.deployer.toLowerCase() === address.toLowerCase() || (admin && admin === address.toLowerCase());
    if (!authorized) return NextResponse.json({ error: "Not your launch." }, { status: 403 });
    await kv.lrem(KEY, 0, item as string);
    removed++;
  }

  return NextResponse.json({ ok: true, removed });
}

function safeParse(s: string): LaunchRecord | null {
  try {
    return JSON.parse(s) as LaunchRecord;
  } catch {
    return null;
  }
}
