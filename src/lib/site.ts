/** Shared site constants (links, copy). */
export const SITE = {
  name: "Dime",
  shortName: "Dime",
  tagline: "Tokenize your fomo.family profile.",
  description:
    "Turn your fomo.family profile into a token. Dime drafts your profile coin and launches it on Montra, the launchpad on Elysium: its own Uniswap v4 pool with liquidity locked from block one, non-custodial. Your wallet signs every transaction.",
  x: "https://x.com/dimedotfamily",
  xHandle: "@dimedotfamily",
  company: "Dime",
  chain: "Elysium",
  chainLogo: "/elysium.jpg",
  poweredBy: "Montra",
  montraUrl: "https://montramarkets.xyz",
  fomoUrl: "https://fomo.family",
} as const;

export const NAV = [
  { href: "/", label: "Home" },
  { href: "/explore", label: "Explore" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/create", label: "Launch" },
  { href: "/profile", label: "Profile" },
] as const;
