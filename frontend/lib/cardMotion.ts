/**
 * How a grid of tool cards arrives: each card rising into place a moment after
 * the one before it. For a `motion` grid and the cards in it, as `variants`.
 *
 * Kept brisk on purpose: with a dozen cards, a slower stagger means the last
 * one is still arriving most of a second after the page is otherwise ready.
 */
export const gridMotion = {
  hidden: {},
  show: { transition: { staggerChildren: 0.035, delayChildren: 0.05 } },
};

export const cardMotion = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } },
};
