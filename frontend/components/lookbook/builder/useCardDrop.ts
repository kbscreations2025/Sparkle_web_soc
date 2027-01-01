import { useState, type DragEvent } from "react";
import type { CardType } from "@/lib/lookbook/types";
import { CARD_DRAG_TYPE } from "./cardMeta";

/**
 * A card type dragged from the palette over a list of cards: `dropIndex` is where it would land
 * (null while nothing is over the list), and `dropTarget` goes on the list's own element.
 * `row` is the selector of one card's row in it.
 */
export function useCardDrop(row: string, count: number, onAdd: (type: CardType, index: number) => void) {
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  return {
    dropIndex,
    dropTarget: {
      onDragOver(event: DragEvent<HTMLDivElement>) {
        if (!event.dataTransfer.types.includes(CARD_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(row)];
        const index = rows.findIndex((element) => {
          const rect = element.getBoundingClientRect();
          return event.clientY < rect.top + rect.height / 2;
        });
        setDropIndex(index === -1 ? rows.length : index);
      },
      onDragLeave(event: DragEvent<HTMLDivElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropIndex(null);
      },
      onDrop(event: DragEvent<HTMLDivElement>) {
        const type = event.dataTransfer.getData(CARD_DRAG_TYPE) as CardType;
        setDropIndex(null);
        if (!type) return;
        event.preventDefault();
        onAdd(type, dropIndex ?? count);
      },
    },
  };
}
