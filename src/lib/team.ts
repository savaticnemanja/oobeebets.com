/**
 * The people on the homepage's About us section.
 *
 * Headshots go in `public/team/` and are referenced here as `/team/<file>`;
 * until a `photo` is set, the card shows the person's initial instead. A
 * `role` or `bio` that isn't set is simply not rendered. Nothing here should be
 * filled in with a placeholder sentence: what isn't written yet stays out.
 */
export type TeamMember = {
  name: string;
  role?: string;
  /** Path under /public, e.g. "/team/anthony.jpg". Portrait, roughly 4:5. */
  photo?: string;
  bio?: string;
};

export const TEAM: TeamMember[] = [
  { name: "Anthony", role: "Founder" },
  { name: "Kashi", role: "Founder" },
  // Role and bio to come.
  { name: "Ben" },
];
