import { MONTRA_API } from "./registry";

/**
 * Store a launch's image and metadata document with Montra, the way Montra's
 * own site does (browser-side, no key). Both are pinned to IPFS once the launch
 * is seen, and the token then shows its picture on Montra, wallets and
 * terminals. Spec: https://montramarkets.xyz/docs/build#upload-its-image-and-metadata
 *
 * Best-effort: if Montra's API is unreachable or rate-limited, returns null and
 * the launch goes ahead with the hosted image URL as the on-chain logo.
 */
export async function storeMontraMetadata(input: {
  imageUrl: string;
  name: string;
  symbol: string;
  description: string;
  website?: string;
  twitter?: string;
  telegram?: string;
}): Promise<{ imageUri: string; metadataUri: string } | null> {
  try {
    if (!input.imageUrl) return null;
    const img = await fetch(input.imageUrl, { signal: AbortSignal.timeout(15_000) });
    if (!img.ok) return null;
    const blob = await img.blob();
    const type = /^image\/(png|jpeg|webp|gif)$/.test(blob.type) ? blob.type : "image/png";
    if (blob.size > 2 * 1024 * 1024) return null; // Montra's cap is 2 MB

    const imageRes = await fetch(`${MONTRA_API}/api/metadata/image`, {
      method: "POST",
      headers: { "content-type": type },
      body: blob,
      signal: AbortSignal.timeout(20_000),
    });
    if (!imageRes.ok) return null;
    const image = (await imageRes.json()) as { uri?: string };
    if (!image.uri) return null;

    const doc: Record<string, string> = {
      name: input.name,
      symbol: input.symbol,
      description: input.description,
      image: image.uri,
    };
    if (input.website) doc.website = input.website;
    if (input.twitter) doc.twitter = input.twitter;
    if (input.telegram) doc.telegram = input.telegram;

    const metaRes = await fetch(`${MONTRA_API}/api/metadata`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(doc),
      signal: AbortSignal.timeout(20_000),
    });
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as { uri?: string };
    if (!meta.uri) return null;

    return { imageUri: image.uri, metadataUri: meta.uri };
  } catch {
    return null;
  }
}

/** Turn an ipfs:// URI into a gateway URL a browser can load. */
export function displayImage(uri: string | null | undefined): string {
  const v = (uri ?? "").trim();
  if (v.startsWith("ipfs://")) return `https://ipfs.filebase.io/ipfs/${v.slice("ipfs://".length)}`;
  return v;
}
