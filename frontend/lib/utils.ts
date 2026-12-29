import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * For results that stay on screen while a new search or filter is fetched:
 * dimmed until the answer swaps in, never blanked. Waits a moment first, so a
 * quick answer doesn't flicker.
 */
export const dimWhile = (updating: boolean) => cn("transition-opacity duration-200", updating && "opacity-50 delay-150");
