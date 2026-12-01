import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Docs",
  description: "How Vibz tokenizes fomo.family profiles and feeds on Montra, the launchpad on Elysium.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card p-6">
      <h2 className="text-lg font-bold text-zinc-900">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-zinc-600">{children}</div>
    </section>
  );
}

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 sm:pt-14">
      <h1 className="font-display text-3xl font-black tracking-tight text-zinc-900 sm:text-4xl">Docs</h1>
      <p className="mt-2 text-sm text-zinc-600">
        {SITE.name} turns a fomo.family profile into a token and launches it on {SITE.poweredBy}, the
        launchpad on {SITE.chain}. Everything is non-custodial.
      </p>

      <div className="mt-6 space-y-4">
        <Section title="What is a profile coin?">
          <p>
            A profile coin is an ERC-20 that represents a fomo.family profile. It launches on{" "}
            {SITE.poweredBy} in its own Uniswap v4 pool, with the whole supply locked in it as
            liquidity from the first block. There is no bonding curve and nothing migrates: the pool
            is the coin&apos;s market for life. Graduation is a line in the pool at about 16.8× the
            opening price, shown as progress on the coin&apos;s page.
          </p>
        </Section>

        <Section title="How launching works">
          <ol className="list-decimal space-y-2 pl-5">
            <li>Enter your fomo.family handle (plus an optional name, bio and vibe).</li>
            <li>We draft a profile coin: name, ticker, one-line hook, lore, an X thread, and an avatar.</li>
            <li>Review and edit any field, upload your own avatar, and pick a paired asset.</li>
            <li>Pick a trading fee (1% to 10%) and, if you like, an anti-snipe window and a first buy.</li>
            <li>Connect your wallet on {SITE.chain} and sign one transaction. Token, pool and first buy land together.</li>
          </ol>
          <p>
            The launch is simulated on-chain before you sign, so a launch that would revert is caught
            first. Transactions reach {SITE.chain} through its inbox via the Montra RPC, usually
            within 30 seconds. Gas is paid in HYPE.
          </p>
        </Section>

        <Section title="Paired assets">
          <p>
            Profiles pair against native HYPE by default. {SITE.poweredBy} also lists other quote
            assets (such as KNTQ and tokenized stocks). Only pairs with an enabled launch tier on
            the factory are offered, so a launch can never settle on an unsupported pairing.
          </p>
        </Section>

        <Section title="Trading and graduation">
          <p>
            Buy and sell any profile coin from its page. Trades go through {SITE.poweredBy}&apos;s router
            into the coin&apos;s pool, and the estimate is quoted by the router itself, after every fee.
            If the creator chose an anti-snipe fee, buys in the first seconds pay more, falling to the
            normal fee. The coin also trades on any Uniswap v4 router and on {SITE.poweredBy}.
          </p>
        </Section>

        <Section title="Creator fees">
          <p>
            Every trade pays the pool&apos;s fee in the quote asset. The creator side goes to the
            fomo.family profile&apos;s wallet (or the launching wallet), which claims it from the
            coin&apos;s page. A creator can instead pay it to the coin&apos;s holders as rewards.
          </p>
        </Section>

        <Section title="Getting on Elysium">
          <p>
            {SITE.chain} is Kinetiq&apos;s Hyperliquid L2 (chain id 99901, gas in HYPE). Bridge HYPE in
            from HyperEVM, then connect your wallet here; the app adds the network for you.
          </p>
        </Section>

        <Section title="Non-custodial">
          <p>
            {SITE.name} never holds your funds or keys. Every launch, trade and claim is a transaction
            your own wallet signs on {SITE.chain}. This is a third-party interface to the{" "}
            {SITE.poweredBy} protocol, not an official {SITE.poweredBy} or fomo.family product.
          </p>
        </Section>
      </div>

      <div className="mt-8 flex gap-3">
        <Link href="/create" className="btn-brand">Launch my profile →</Link>
        <Link href="/" className="btn-ghost">Explore profiles</Link>
      </div>
    </div>
  );
}
