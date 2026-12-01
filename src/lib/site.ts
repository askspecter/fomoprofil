/** Shared site constants (links, copy). */
export const SITE = {
  name: "Vibz",
  shortName: "Vibz",
  tagline: "Tokenize your fomo.family profile & feed.",
  description:
    "Turn your fomo.family profile or feed into a token. Vibz drafts your coin and launches it on Montra, the launchpad on Elysium: its own Uniswap v4 pool with liquidity locked from block one, non-custodial. Your wallet signs every transaction.",
  company: "Vibz",
  chain: "Elysium",
  chainLogo: "/elysium.jpg",
  poweredBy: "Montra",
  montraUrl: "https://montramarkets.xyz",
  fomoUrl: "https://fomo.family",
  /** The profile-NFT (ERC-721) contract. Blank until NFT minting launches. */
  nftAddress: (process.env.NEXT_PUBLIC_VIBZ_NFT ?? "").trim(),
} as const;

export const NAV = [
  { href: "/", label: "Home" },
  { href: "/explore", label: "Explore" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/create", label: "Launch" },
  { href: "/profile", label: "Profile" },
] as const;
