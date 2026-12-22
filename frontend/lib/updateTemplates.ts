/**
 * Ready-made updates a super admin can pick in "Send update" and then edit.
 * `pages` are the paths of the pages that changed (see lib/updatePages.ts).
 * Add a line here whenever something worth telling users ships.
 */
export const UPDATE_TEMPLATES = [
  {
    label: "Line Sheet: set up the pages",
    title: "Line Sheet now lets you set up your pages",
    pages: ["/marketing-kit/line-sheet"],
    message:
      "After uploading your Excel in Line Sheet you can now choose which columns go on the cards, how many products to show per page (1 to 12), the photo size and the page size (16:9, 4:3, A4, Letter, 9:16 or square), with a live preview. A sample Excel is available to download on the upload screen.",
  },
  {
    label: "Nano Banana 2.1 is now Sparkle Nano Image 2.1",
    title: "Nano Banana 2.1 is now Sparkle Nano Image 2.1",
    pages: ["/cleaning/studio", "/chat-to-edit"],
    message: "The Nano Banana 2.1 image model now appears as Sparkle Nano Image 2.1 in Cleaning and Chat to Edit. It works the same as before.",
  },
] as const;
