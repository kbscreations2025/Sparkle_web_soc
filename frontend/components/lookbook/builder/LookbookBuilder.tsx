"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, BarChart3, Check, CloudOff, Eye, EyeOff, ExternalLink, Copy, ChevronDown, Maximize2, Minimize2, FilePlus2, Globe, Layers, Loader2, Monitor, MousePointerClick, Palette, PanelRightClose, Play, Redo2, Share2, SlidersHorizontal, Smartphone, Tablet, Undo2 } from "lucide-react";
import type { Lookbook } from "@/lib/api";
import { cloneCard, newCard, uid } from "@/lib/lookbook/defaults";
import { move } from "@/lib/lookbook/edit";
import { resolveTheme } from "@/lib/lookbook/theme";
import { thumbOf } from "@/lib/lookbook/media";
import { CARD_HINTS, CARD_LABELS, ORBIT_MAX_CARDS, type CardType, type LookbookCard, type LookbookMeta, type LookbookTheme, type Media } from "@/lib/lookbook/types";
import { useLookbookEditor, type SaveState } from "@/lib/lookbook/useLookbookEditor";
import { cn } from "@/lib/utils";
import type { EditorBridge, MediaRequest } from "../context";
import { BLANK_START, CreateLookbookDialog } from "../CreateLookbookDialog";
import { usePageActions } from "@/lib/page-toolbar-context";
import { publicUrl } from "@/lib/lookbook/slug";
import { useDismissable } from "@/lib/useEscapeKey";
import { LookbookRenderer } from "../LookbookRenderer";
import { Preloader } from "../Preloader";
import { AddCardPrompt } from "./AddCardPrompt";
import { CARD_DRAG_TYPE, CARD_ICONS } from "./cardMeta";
import { Hint } from "./controls";
import { CardList } from "./CardList";
import { CardRail } from "./CardRail";
import { Inspector } from "./Inspector";
import { useMediaPicker, type PickTarget } from "./MediaPickers";
import { PageSettings } from "./PageSettings";
import { SharePanel } from "./SharePanel";

const SETTINGS_TABS = [
  { id: "card", label: "Card", icon: SlidersHorizontal },
  { id: "page", label: "Page", icon: Palette },
  { id: "share", label: "Share", icon: Share2 },
] as const;

/** Every view the drawer can show below a large screen: the card list, then the settings tabs. */
const PANEL_TABS = [{ id: "cards" as const, label: "Cards", icon: Layers }, ...SETTINGS_TABS];
type PanelTabId = (typeof PANEL_TABS)[number]["id"];

type Device = "desktop" | "tablet" | "phone";
type PanelTab = "card" | "page" | "share";
/** On a narrow screen one panel shows at a time. */
type MobilePanel = "cards" | "preview" | "settings";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 768, height: 1024 };
/** The phone with its 10px bezel. */
const SCREENS = { phone: PHONE, tablet: TABLET };

/**
 * The Live Lookbook builder: the page's cards on the left, the page itself in
 * the middle (live, edited in place), and settings on the right.
 */
export function LookbookBuilder({ initial }: { initial: Lookbook }) {
  const editor = useLookbookEditor(initial);
  const { design, commit } = editor;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop");
  const [previewing, setPreviewing] = useState(false);
  const [tab, setTab] = useState<PanelTab>("page");
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("preview");
  // The drawer's height below a large screen, as a share of the screen; the user drags it.
  const [drawerVh, setDrawerVh] = useState(DRAWER_DEFAULT_VH);
  // A phone gets a lower ceiling, so at least half its small screen always shows the page.
  const isPhone = useIsPhone();
  const drawerMax = isPhone ? DRAWER_MAX_VH_PHONE : DRAWER_MAX_VH;
  const drawerHeight = Math.min(drawerVh, drawerMax);

  /** Whether the drawer is showing this view. */
  const isTabOpen = (id: PanelTabId) => (id === "cards" ? mobilePanel === "cards" : mobilePanel === "settings" && tab === id);
  /** Opens the drawer on this view, or closes it when that view is the one already open. */
  const toggleTab = (id: PanelTabId) => {
    if (isTabOpen(id)) return setMobilePanel("preview");
    if (id === "cards") return setMobilePanel("cards");
    setTab(id);
    setMobilePanel("settings");
  };
  // The same four, as small icons in the drawer's strip on a phone, so the bottom bar can step aside.
  const stripTabs = (
    // A small toggle bar: the four views in one rounded track, the open one filled.
    <div role="group" aria-label="Drawer view" className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-white/[0.04] p-0.5">
      {PANEL_TABS.map(({ id, label, icon: Icon }) => {
        const active = isTabOpen(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            aria-label={id === "share" ? "Link & share" : label}
            title={id === "share" ? "Link & share" : label}
            onClick={() => (active ? undefined : toggleTab(id))}
            className={cn(
              "flex h-6 w-7 items-center justify-center rounded-full transition-colors",
              active ? "bg-gold text-black shadow-sm" : "text-muted hover:bg-white/[0.06] hover:text-cream"
            )}
          >
            <Icon size={13} />
          </button>
        );
      })}
    </div>
  );
  const [replay, setReplay] = useState(0);
  /** The opening, playing over the preview. A new number each time, so it starts afresh; null when it isn't. */
  const [opening, setOpening] = useState<number | null>(null);
  const [busy, setBusy] = useState<"publish" | "unpublish" | null>(null);
  /** A card type being dragged over the preview: where it would land. */
  const [drop, setDrop] = useState<{ index: number; top: number } | null>(null);
  /** The "New" dialog: a blank lookbook, made without leaving the builder. */
  const [creatingNew, setCreatingNew] = useState(false);
  /** The full card list on a large screen. Folded to a rail until someone opens it. */
  const [outlineOpen, setOutlineOpen] = useState(false);
  /** The settings panel on a large screen. Folded to icons until opened. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Focus mode: the builder covers the whole window, like a design tool, with the app's own menus out of the way. */
  const [fullscreen, setFullscreen] = useState(false);
  /** The "Live" button's menu: unpublish, copy the link, open the page. */
  const [liveMenu, setLiveMenu] = useState(false);
  const liveMenuRef = useRef<HTMLDivElement>(null);
  const closeLiveMenu = useCallback(() => setLiveMenu(false), []);
  useDismissable(liveMenuRef, liveMenu, closeLiveMenu);

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [screenHeight, setScreenHeight] = useState<number>(PHONE.height);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  // The column the preview sits in, to fit the phone frame into it.
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  /** Never larger than life, never so small it can't be edited (it scrolls instead). */
  const screen = device === "desktop" ? null : SCREENS[device];
  const frame = screen ? { width: screen.width + 20, height: screen.height + 20 } : null;
  const phoneScale = frame && stageSize.width ? Math.max(0.4, Math.min(1, stageSize.width / frame.width, stageSize.height / frame.height)) : 1;

  const resolved = useMemo(() => resolveTheme(design.theme), [design.theme]);
  const selected = design.cards.find((card) => card.id === selectedId) ?? null;

  // "One screen" in the preview is the preview's own height, so a full-screen hero fills it.
  // Below a large screen, though, the drawer takes part of that height, and a hero sized to what's
  // left would look squashed. There the page is shown at this device's real screen height, as a
  // client on it would see it, and the preview scrolls under the drawer instead.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const narrow = window.matchMedia("(max-width: 1023.98px)");
    const measure = () =>
      setScreenHeight(Math.round(narrow.matches && device === "desktop" ? window.innerHeight : element.clientHeight));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [device]);

  /* ── Card operations ─────────────────────────────────────────────── */

  const updateCard = useCallback(
    (id: string, update: (card: LookbookCard) => LookbookCard, coalesce?: string) =>
      commit((current) => ({ ...current, cards: current.cards.map((card) => (card.id === id ? update(card) : card)) }), coalesce),
    [commit]
  );

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setTab("card");
  }, []);

  const revealCard = useCallback((id: string) => {
    // After the card renders, bring it into view in the preview.
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`lb-${id}`);
      const root = scroller.current;
      if (!target || !root) return;
      // Layout offsets, not screen rectangles: the phone preview may be scaled.
      root.scrollTo({ top: offsetWithin(target, root) - 24, behavior: "smooth" });
    });
  }, []);

  const addCard = useCallback(
    (type: CardType, index?: number) => {
      const card = newCard(type);
      commit((current) => {
        const selectedIndex = current.cards.findIndex((entry) => entry.id === selectedId);
        const at = index ?? (selectedIndex >= 0 ? selectedIndex + 1 : current.cards.length);
        const cards = [...current.cards];
        cards.splice(Math.min(Math.max(0, at), cards.length), 0, card);
        return { ...current, cards };
      });
      select(card.id);
      revealCard(card.id);
    },
    [commit, revealCard, select, selectedId]
  );

  const moveCard = useCallback(
    (id: string, by: -1 | 1) =>
      commit((current) => {
        const from = current.cards.findIndex((card) => card.id === id);
        return { ...current, cards: move(current.cards, from, from + by) };
      }),
    [commit]
  );

  const duplicateCard = useCallback(
    (id: string) => {
      const source = design.cards.find((card) => card.id === id);
      if (!source) return;
      const copy = cloneCard(source);
      commit((current) => {
        const at = current.cards.findIndex((card) => card.id === id);
        const cards = [...current.cards];
        cards.splice(at + 1, 0, copy);
        return { ...current, cards };
      });
      select(copy.id);
    },
    [commit, design.cards, select]
  );

  const removeCard = useCallback(
    (id: string) => {
      const index = design.cards.findIndex((card) => card.id === id);
      commit((current) => ({ ...current, cards: current.cards.filter((card) => card.id !== id) }));
      if (selectedId === id) {
        const neighbour = design.cards[index + 1] ?? design.cards[index - 1] ?? null;
        setSelectedId(neighbour && neighbour.id !== id ? neighbour.id : null);
      }
    },
    [commit, design.cards, selectedId]
  );

  const toggleHidden = useCallback((id: string) => updateCard(id, (card) => ({ ...card, hidden: !card.hidden })), [updateCard]);

  const setTheme = useCallback(
    (patch: Partial<LookbookTheme>, coalesce?: string) =>
      commit((current) => ({ ...current, theme: { ...current.theme, ...patch } }), coalesce && `theme:${coalesce}`),
    [commit]
  );

  const setMeta = useCallback((patch: Partial<LookbookMeta>) => commit((current) => ({ ...current, meta: { ...current.meta, ...patch } }), "meta"), [commit]);

  /* ── Pictures ─────────────────────────────────────────────────────── */

  const onPicked = useCallback(
    (target: PickTarget, media: Media[]) => {
      if (media.length === 0) return;
      if (target.key === "logo") {
        setTheme({ logo: media[0] });
        return;
      }
      const [, cardId, ...rest] = target.key.split(":");
      const slot = rest.join(":");
      updateCard(cardId, (card) => placeMedia(card, slot, media));
    },
    [setTheme, updateCard]
  );

  const picker = useMediaPicker({ lookbookId: editor.id, onPicked });

  const pickMedia = useCallback(
    (request: MediaRequest) => {
      // An Orbit holds only so many cards: the picker offers just the room that's left.
      const card = design.cards.find((entry) => entry.id === request.cardId);
      const orbitRoom =
        request.slot === "orbit:add" && card?.type === "orbit" ? ORBIT_MAX_CARDS - card.items.filter((item) => item.media).length : null;
      if (orbitRoom !== null && orbitRoom <= 0) return;
      picker.open({
        kind: request.kind,
        // A gallery (an infinite one too) takes several at once; so do new stories, stack, orbit and passage cards.
        multiple:
          request.slot.startsWith("gallery:") ||
          request.slot.startsWith("infinite:") ||
          request.slot === "stories:add" ||
          request.slot === "stack:add" ||
          request.slot === "orbit:add" ||
          request.slot === "passage:add" ||
          request.slot === "reel:add",
        key: `card:${request.cardId}:${request.slot}`,
        ...(orbitRoom !== null ? { room: orbitRoom } : {}),
      });
    },
    [picker, design.cards]
  );

  /* ── The renderer's bridge into the editor ───────────────────────── */

  /**
   * Words on the page were clicked into. When the card's settings are already showing, they jump
   * to the controls for those words (title colour, button, price…). Nothing opens on its own: the
   * page stays the place to type, the settings follow only if the person has them open.
   */
  const [textFocus, setTextFocus] = useState<{ cardId: string; field: string; n: number } | null>(null);
  const isLarge = useMedia("(min-width: 1024px)");
  const cardSettingsShowing = tab === "card" && (isLarge ? settingsOpen : mobilePanel === "settings");
  const focusText = useCallback(
    (cardId: string, path: readonly (string | number)[]) => {
      if (!cardSettingsShowing) return;
      setTextFocus({ cardId, field: String(path[0] ?? ""), n: Date.now() });
    },
    [cardSettingsShowing]
  );

  /** Puts the cards in the order given, by id: the list they came from may be a keystroke behind. */
  const reorder = (order: LookbookCard[]) =>
    commit((current) => {
      const place = new Map(order.map((card, index) => [card.id, index]));
      return { ...current, cards: [...current.cards].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity)) };
    }, "reorder");

  // The cards and the card lists are handed one set of functions that never changes, each calling the
  // latest of its kind. Handed the functions themselves, everything would be drawn again on every edit.
  const actions = { select, updateCard, pickMedia, moveCard, duplicateCard, toggleHidden, removeCard, focusText, addCard, revealCard, reorder };
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  const bridge = useMemo<EditorBridge>(
    () => ({
      select: (...args) => latest.current.select(...args),
      updateCard: (...args) => latest.current.updateCard(...args),
      pickMedia: (...args) => latest.current.pickMedia(...args),
      moveCard: (...args) => latest.current.moveCard(...args),
      duplicateCard: (...args) => latest.current.duplicateCard(...args),
      toggleHidden: (...args) => latest.current.toggleHidden(...args),
      removeCard: (...args) => latest.current.removeCard(...args),
      focusText: (...args) => latest.current.focusText(...args),
    }),
    []
  );
  /** For the card lists, which can follow a moment behind the typing. */
  const listCards = useDeferredValue(design.cards);

  /* ── Keys ─────────────────────────────────────────────────────────── */

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      // A dialog on top (the photo picker, "New") has the keyboard, not the page behind it.
      if (target?.closest("[role=dialog]")) return;
      const inField = target?.closest("input, textarea, select");
      const mod = event.metaKey || event.ctrlKey;
      // Undo inside the page's own text is ours, so it walks the same history as everything else.
      if (mod && !inField && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) editor.redo();
        else editor.undo();
        return;
      }
      if (mod && !inField && event.key.toLowerCase() === "y") {
        event.preventDefault();
        editor.redo();
        return;
      }
      if (inField || target?.isContentEditable) return;
      if (event.key === "Escape") {
        // Out of the preview first, then out of full screen, then off the selection.
        if (previewing) setPreviewing(false);
        else if (fullscreen) setFullscreen(false);
        else setSelectedId(null);
      }
      if (event.key === "Delete" && selectedId) removeCard(selectedId);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editor, removeCard, selectedId, previewing, fullscreen]);

  /* ── Dropping a palette card onto the preview ─────────────────────── */

  function previewDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes(CARD_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const sections = [...(content.current?.querySelectorAll<HTMLElement>("section[data-card]") ?? [])];
    const found = sections.findIndex((section) => {
      const rect = section.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2;
    });
    const index = found === -1 ? sections.length : found;
    // Where the drop line sits, in the preview's own coordinates.
    const last = sections[sections.length - 1];
    const top = sections[index] ? sections[index].offsetTop : last ? last.offsetTop + last.offsetHeight : 0;
    setDrop((current) => (current?.index === index && current.top === top ? current : { index, top }));
  }

  function previewDrop(event: DragEvent<HTMLDivElement>) {
    const type = event.dataTransfer.getData(CARD_DRAG_TYPE) as CardType;
    const index = drop?.index ?? design.cards.length;
    setDrop(null);
    if (!type) return;
    event.preventDefault();
    addCard(type, index);
  }

  /* ── Publishing ───────────────────────────────────────────────────── */

  const publish = async () => {
    setBusy("publish");
    const result = await editor.publish();
    setBusy(null);
    return result;
  };
  const unpublish = async () => {
    setBusy("unpublish");
    const result = await editor.unpublish();
    setBusy(null);
    return result;
  };

  const shareImage = leadPicture(design.cards);

  const live = editor.summary.status === "published";

  /* ── Layout ───────────────────────────────────────────────────────── */

  // "New" lives in the app's main header, beside the credits, so the builder's own bar stays slim.
  usePageActions(
    <button
      type="button"
      onClick={() => setCreatingNew(true)}
      title="Start a new blank lookbook. This one stays saved as it is."
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-surface-raised px-3 text-[11px] font-medium text-cream transition-colors hover:border-gold/40 md:h-8"
    >
      <FilePlus2 size={13} className="text-faint" /> New
    </button>
  );

  const outline = useMemo(
    () => (
      <CardList
        cards={listCards}
        selectedId={selectedId}
        onSelect={(id) => {
          latest.current.select(id);
          latest.current.revealCard(id);
          setMobilePanel("settings");
        }}
        onReorder={(cards) => latest.current.reorder(cards)}
        onAdd={(type, index) => {
          latest.current.addCard(type, index);
          setMobilePanel("preview");
        }}
        onDuplicate={(id) => latest.current.duplicateCard(id)}
        onRemove={(id) => latest.current.removeCard(id)}
        onCollapse={() => setOutlineOpen(false)}
      />
    ),
    [listCards, selectedId]
  );

  const rail = useMemo(
    () => (
      <CardRail
        cards={listCards}
        selectedId={selectedId}
        onSelect={(id) => {
          latest.current.select(id);
          latest.current.revealCard(id);
        }}
        onExpand={() => setOutlineOpen(true)}
        onReorder={(cards) => latest.current.reorder(cards)}
        onAdd={(type, index) => latest.current.addCard(type, index)}
      />
    ),
    [listCards, selectedId]
  );

  const settingsRail = (
    <div className="flex w-full flex-col items-center gap-1 py-2">
      {SETTINGS_TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            setTab(id);
            setSettingsOpen(true);
          }}
          title={id === "share" ? "Link & share" : label}
          aria-label={label}
          className={cn(
            "flex w-10 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[8.5px] font-medium transition-colors",
            tab === id ? "text-gold" : "text-muted hover:bg-white/[0.05] hover:text-cream"
          )}
        >
          <Icon size={15} strokeWidth={1.6} />
          {label}
        </button>
      ))}
    </div>
  );

  const panel = (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Below a large screen the bottom bar picks the tab, so the drawer doesn't repeat it. */}
      <div className="hidden shrink-0 items-center gap-0.5 border-b border-white/[0.06] p-1 lg:flex">
        {SETTINGS_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            title={id === "share" ? "Link & share" : label}
            className={cn(
              "flex flex-1 items-center justify-center gap-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors",
              tab === id ? "bg-gold/12 text-gold" : "text-muted hover:text-cream"
            )}
          >
            <Icon size={12} /> {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setSettingsOpen(false)}
          title="Collapse the settings"
          aria-label="Collapse the settings"
          className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-white/[0.05] hover:text-cream lg:flex"
        >
          <PanelRightClose size={14} />
        </button>
      </div>
      <div className="slim-scrollbar min-h-0 flex-1 overflow-y-auto">
        {tab === "card" &&
          (selected ? (
            <Inspector
              key={selected.id}
              card={selected}
              theme={resolved}
              update={(update, coalesce) => updateCard(selected.id, update, coalesce)}
              pickMedia={(slot, kind) => pickMedia({ cardId: selected.id, slot, kind })}
              onReplay={() => setReplay((n) => n + 1)}
              reveal={textFocus?.cardId === selected.id ? textFocus : null}
            />
          ) : (
            <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
              <MousePointerClick size={18} className="text-faint" />
              <p className="text-[12px] font-medium text-cream">Select a card</p>
              <p className="text-[10.5px] leading-snug text-faint">Click a card on the page to edit it. Click any words to type over them.</p>
            </div>
          ))}
        {tab === "page" && (
          <PageSettings
            theme={design.theme}
            resolved={resolved}
            setTheme={setTheme}
            pickLogo={() => picker.open({ kind: "image", multiple: false, key: "logo" })}
            playOpening={() => setOpening((n) => (n ?? 0) + 1)}
          />
        )}
        {tab === "share" && (
          <SharePanel
            lookbookId={editor.id}
            summary={editor.summary}
            title={editor.title}
            meta={design.meta}
            setMeta={setMeta}
            shareImage={shareImage}
            renameSlug={editor.renameSlug}
            setAccess={editor.setAccess}
            publish={publish}
            unpublish={unpublish}
            busy={busy}
          />
        )}
      </div>
    </div>
  );

  const preview = (
    <div className="relative flex min-h-0 flex-1 flex-col bg-surface-deep">
      {editor.saveState === "conflict" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[12px] text-cream">
          <AlertTriangle size={14} className="text-amber-500" />
          <span className="min-w-0 flex-1">This lookbook was changed in another tab or on another device.</span>
          <button type="button" onClick={() => editor.resolveConflict("theirs")} className="rounded-md border border-white/15 px-2.5 py-1 font-medium hover:border-gold/40">
            Load that version
          </button>
          <button type="button" onClick={() => editor.resolveConflict("mine")} className="rounded-md bg-gold px-2.5 py-1 font-semibold text-black">
            Keep mine
          </button>
        </div>
      )}
      <div ref={stage} className={cn("flex min-h-0 flex-1 justify-center", frame ? "items-center overflow-auto p-4" : "")}>
        {/* A real phone's screen, 390 × 844, scaled down whole when the column is smaller, so
            what's laid out is exactly a phone's page and only its size on screen changes. */}
        <div style={frame ? { width: frame.width * phoneScale, height: frame.height * phoneScale, flexShrink: 0 } : { display: "contents" }}>
          <div
            className={cn(
              "relative flex min-h-0 flex-col overflow-hidden",
              frame ? (device === "tablet" ? "rounded-[28px] border-[10px]" : "rounded-[44px] border-[10px] border-[#121212] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.6)]") : "w-full flex-1"
            )}
            style={frame ? { width: frame.width, height: frame.height, transform: `scale(${phoneScale})`, transformOrigin: "top left" } : undefined}
          >
            <div
              ref={scroller}
              className="slim-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
              onDragOver={previewDragOver}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null);
              }}
              onDrop={previewDrop}
              onClick={(event) => {
                // A click on the page's background, not on a card, clears the selection.
                if (!(event.target as Element).closest("section[data-card], .lb-ui")) setSelectedId(null);
              }}
            >
              <div ref={content} className="relative min-h-full">
                <LookbookRenderer
                  key={replay}
                  design={design}
                  mode={previewing ? "preview" : "edit"}
                  editor={previewing ? null : bridge}
                  selectedId={selectedId}
                  scrollRoot={scroller}
                  screenHeight={screenHeight}
                  footer={previewing ? undefined : <AddCardPrompt count={design.cards.length} onAdd={(type) => addCard(type, design.cards.length)} />}
                  className="min-h-full"
                />
                {drop && (
                  <div className="pointer-events-none absolute inset-x-4 z-40 h-1 -translate-y-1/2 rounded-full bg-gold shadow-[0_0_0_3px_rgba(196,168,106,0.25)]" style={{ top: drop.top }} />
                )}
              </div>
            </div>
            {opening !== null && <Preloader key={opening} theme={resolved} onDone={() => setOpening(null)} />}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", fullscreen && "fixed inset-0 z-[50] bg-void")}>
      {/* Top bar */}
      <div className="flex shrink-0 flex-nowrap items-center gap-1.5 border-b border-white/[0.06] bg-surface px-2 py-0.5 md:px-3">
        <Link href="/live-lookbook" title="All lookbooks" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-white/[0.05] hover:text-cream">
          <ArrowLeft size={16} />
        </Link>
        <span className="shrink-0">
          <SaveBadge state={editor.saveState} />
        </span>
        <input
          value={editor.title}
          onChange={(event) => editor.setTitle(event.target.value)}
          aria-label="Lookbook name"
          title="Click to rename"
          className="h-6 w-56 min-w-0 shrink cursor-text truncate border-0 border-b border-transparent bg-transparent px-1 text-[12px] font-semibold text-cream outline-none focus:border-gold/50"
        />
        {/* Never wraps: the name above gives way first, so the bar stays one row at any width. */}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <IconButton title="Undo (Ctrl+Z)" disabled={!editor.canUndo} onClick={editor.undo}>
            <Undo2 size={15} />
          </IconButton>
          <IconButton title="Redo (Ctrl+Shift+Z)" disabled={!editor.canRedo} onClick={editor.redo}>
            <Redo2 size={15} />
          </IconButton>
          <span className="mx-1 hidden h-5 w-px bg-white/[0.08] sm:block" />
          <div className="hidden items-center rounded-lg border border-white/[0.08] p-0.5 sm:flex">
            <IconButton title="Computer view" active={device === "desktop"} onClick={() => setDevice("desktop")}>
              <Monitor size={15} />
            </IconButton>
            <IconButton title="Tablet view" active={device === "tablet"} onClick={() => setDevice("tablet")}>
              <Tablet size={15} />
            </IconButton>
            <IconButton title="Phone view" active={device === "phone"} onClick={() => setDevice("phone")}>
              <Smartphone size={15} />
            </IconButton>
          </div>
          {/* An icon like the rest of the bar; the tooltip says what it does. Highlighted while previewing. */}
          <IconButton title={previewing ? "Back to editing" : "Preview: try the page as a client would"} active={previewing} onClick={() => setPreviewing((value) => !value)}>
            {previewing ? <EyeOff size={15} /> : <Eye size={15} />}
          </IconButton>
          <IconButton title={fullscreen ? "Exit full screen (Esc)" : "Full screen: hide the app's menus"} active={fullscreen} onClick={() => setFullscreen((value) => !value)}>
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
          <IconButton title="Play the animations again" onClick={() => setReplay((n) => n + 1)}>
            <Play size={14} />
          </IconButton>
          {/* The same icon as on the lookbooks list. Only once there is a live page to count visits on. */}
          {live && (
            <Link
              href={`/live-lookbook/${editor.id}/analytics`}
              title="Analytics: visits, taps and visitors"
              aria-label="Analytics"
              className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.05] hover:text-cream"
            >
              <BarChart3 size={15} />
            </Link>
          )}
          <div ref={liveMenuRef} className="relative ml-1 flex items-center">
            <button
              type="button"
              disabled={busy !== null || (live && !editor.summary.hasUnpublishedChanges)}
              onClick={async () => {
                setTab("share");
                setSettingsOpen(true);
                setMobilePanel("settings");
                await publish();
              }}
              className={cn(
                "flex h-6 items-center gap-1.5 bg-gold px-2.5 text-[11px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50",
                live ? "rounded-l-lg" : "rounded-lg"
              )}
            >
              {busy === "publish" ? <Loader2 size={14} className="animate-spin" /> : live && !editor.summary.hasUnpublishedChanges ? <Check size={14} /> : <Globe size={14} />}
              {live ? (editor.summary.hasUnpublishedChanges ? "Update" : "Live") : "Publish"}
            </button>
            {live && (
              <>
                {/* While it's live: unpublish, copy the link or open the page, right from the header. */}
                <button
                  type="button"
                  aria-label="Live page options"
                  aria-expanded={liveMenu}
                  title="Unpublish, copy the link or open the page"
                  onClick={() => setLiveMenu((open) => !open)}
                  className="flex h-6 w-5 items-center justify-center rounded-r-lg border-l border-black/20 bg-gold text-black transition-opacity hover:opacity-90"
                >
                  <ChevronDown size={13} />
                </button>
                {liveMenu && (
                  <div className="absolute right-0 top-full z-[60] mt-1 w-44 overflow-hidden rounded-lg border border-white/[0.1] bg-surface-raised py-1 shadow-xl">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={async () => {
                        setLiveMenu(false);
                        await unpublish();
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-red-500 hover:bg-white/[0.05] disabled:opacity-50"
                    >
                      {busy === "unpublish" ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />} Unpublish
                    </button>
                    {editor.summary.slug && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setLiveMenu(false);
                            void navigator.clipboard?.writeText(publicUrl(editor.summary.slug!)).catch(() => { });
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-cream hover:bg-white/[0.05]"
                        >
                          <Copy size={13} /> Copy link
                        </button>
                        <a
                          href={publicUrl(editor.summary.slug)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setLiveMenu(false)}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-cream hover:bg-white/[0.05]"
                        >
                          <ExternalLink size={13} /> Open page
                        </a>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {(picker.uploads.length > 0 || picker.error) && (
        <div className="flex shrink-0 items-center gap-3 border-b border-white/[0.06] bg-surface px-4 py-1.5 text-[12px]">
          {picker.uploads.length > 0 && (
            <span className="flex items-center gap-2 text-muted">
              <Loader2 size={13} className="animate-spin" />
              Uploading {picker.uploads.length === 1 ? picker.uploads[0].name : `${picker.uploads.length} files`} · {Math.round((picker.uploads.reduce((sum, upload) => sum + upload.fraction, 0) / picker.uploads.length) * 100)}%
            </span>
          )}
          {picker.error && (
            <span className="flex items-center gap-2 text-red-400">
              <CloudOff size={13} /> {picker.error}
              <button type="button" onClick={picker.clearError} className="text-faint underline">
                Dismiss
              </button>
            </span>
          )}
        </div>
      )}

      {/* Three columns on a large screen; one at a time below that. */}
      {/* Three columns on a large screen. Below that the page always stays in view, and Cards or
          Settings open as a drawer under it, never taller than the user lets it be. */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row" style={{ ["--lb-drawer" as string]: `${drawerHeight}dvh` }}>
        {/* On a large screen the card list starts folded to a slim rail and opens on demand, so
            the page gets the width. */}
        {!previewing && (
          <aside
            className={cn(
              "relative order-last shrink-0 flex-col bg-surface lg:order-none lg:flex lg:h-auto lg:border-r lg:border-white/[0.06]",
              DRAWER,
              outlineOpen ? "lg:w-52 xl:w-60" : "lg:w-12",
              mobilePanel === "cards" ? "flex" : "hidden"
            )}
          >
            <DrawerHandle overlay tabs={stripTabs} max={drawerMax} onResize={setDrawerVh} height={drawerHeight} onClose={() => setMobilePanel("preview")} />
            <div className={cn("min-h-0 flex-1 flex-col", outlineOpen ? "flex" : "flex lg:hidden")}>
              <WhileShown shown={isLarge ? outlineOpen : mobilePanel === "cards"}>{outline}</WhileShown>
            </div>
            {!outlineOpen && <div className="hidden min-h-0 flex-1 lg:flex">{rail}</div>}
          </aside>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{preview}</div>
        {!previewing && (
          <aside
            className={cn(
              "order-last shrink-0 flex-col bg-surface lg:order-none lg:flex lg:h-auto lg:border-l lg:border-white/[0.06]",
              DRAWER,
              settingsOpen ? "lg:w-[230px] xl:w-[250px]" : "lg:w-12",
              mobilePanel === "settings" ? "flex" : "hidden"
            )}
          >
            <DrawerHandle
              label={tab === "card" && selected ? <CardTitle card={selected} /> : undefined}
              tabs={stripTabs}
              max={drawerMax}
              onResize={setDrawerVh}
              height={drawerHeight}
              onClose={() => setMobilePanel("preview")}
            />
            <div className={cn("min-h-0 flex-1 flex-col", settingsOpen ? "flex" : "flex lg:hidden")}>
              <WhileShown shown={isLarge ? settingsOpen : mobilePanel === "settings"}>{panel}</WhileShown>
            </div>
            {!settingsOpen && <div className="hidden lg:flex">{settingsRail}</div>}
          </aside>
        )}
      </div>

      {/* One slim bar for everything below a large screen: each button opens the drawer on its
          view, and tapping the open one again closes it. The page itself is always in view. On a
          phone it steps aside while a drawer is open: the same buttons sit in the drawer's strip. */}
      <nav className={cn("flex h-9 shrink-0 border-t border-white/[0.06] bg-surface max-sm:h-8 lg:hidden", mobilePanel !== "preview" && "max-sm:hidden")}>
        {PANEL_TABS.map(({ id, label, icon: Icon }) => {
          const active = isTabOpen(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              title={id === "share" ? "Link & share" : label}
              onClick={() => toggleTab(id)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 text-[10.5px] font-medium transition-colors max-sm:gap-1 max-sm:text-[9.5px]",
                active ? "text-gold" : "text-muted hover:text-cream"
              )}
            >
              <Icon size={13} className="max-sm:h-3 max-sm:w-3" /> {label}
            </button>
          );
        })}
      </nav>

      {picker.element}

      {creatingNew && (
        <CreateLookbookDialog
          start={BLANK_START}
          heading="Start a new blank lookbook"
          // Saved first, so leaving for the new one never drops an edit.
          beforeCreate={editor.flush}
          note={
            <>
              <span className="text-cream">{editor.title.trim() || "This lookbook"}</span> stays saved exactly as it is. You can reopen it from the list of
              lookbooks.
            </>
          }
          onClose={() => setCreatingNew(false)}
        />
      )}
    </div>
  );
}

/** The page's first photo, as link previews will show it (the server picks the same one). */
function leadPicture(cards: LookbookCard[]): string | null {
  for (const card of cards) {
    if (card.hidden) continue;
    let media: Media | null | undefined = null;
    if (card.type === "hero" || card.type === "spotlight") media = card.media;
    else if (card.type === "gallery") media = card.items.find((item) => item.media)?.media;
    else if (card.type === "before_after") media = card.after ?? card.before;
    else if (
      card.type === "showcase" ||
      card.type === "stories" ||
      card.type === "stack" ||
      card.type === "infinite" ||
      card.type === "orbit" ||
      card.type === "passage" ||
      card.type === "reel"
    )
      media = card.items.find((item) => item.media)?.media;
    if (media && media.kind === "image") return thumbOf(media);
  }
  return null;
}

/** How far down `root`'s content `element` sits, in layout pixels (unaffected by a scaled preview). */
function offsetWithin(element: HTMLElement, root: HTMLElement) {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node && node !== root) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

/** A picked picture into the slot it was picked for. Gallery picks fill empty slots first. */
function placeMedia(card: LookbookCard, slot: string, media: Media[]): LookbookCard {
  const [first] = media;
  if (slot === "media" && (card.type === "hero" || card.type === "spotlight" || card.type === "video")) return { ...card, media: first };
  if (card.type === "showcase" && slot.startsWith("showcase:")) {
    const target = slot.slice("showcase:".length);
    // The photo picked for a name goes to that name; extra photos picked with it fill the empty names after it.
    const queue = [...media];
    const items = card.items.map((item) => (item.id === target && queue.length ? { ...item, media: queue.shift()! } : item));
    return { ...card, items: items.map((item) => (!item.media && queue.length ? { ...item, media: queue.shift()! } : item)) };
  }
  if (
    (card.type === "stories" && slot.startsWith("stories:")) ||
    (card.type === "stack" && slot.startsWith("stack:")) ||
    (card.type === "orbit" && slot.startsWith("orbit:")) ||
    (card.type === "passage" && slot.startsWith("passage:")) ||
    (card.type === "reel" && slot.startsWith("reel:"))
  ) {
    const target = slot.slice(slot.indexOf(":") + 1);
    // A story's own pick replaces its picture; "add" fills the empty stories first, then adds the rest as new ones.
    const queue = [...media];
    let items = card.items;
    if (target !== "add") items = items.map((item) => (item.id === target && queue.length ? { ...item, media: queue.shift()! } : item));
    else items = items.map((item) => (!item.media && queue.length ? { ...item, media: queue.shift()! } : item));
    // An Orbit stops at its limit: anything picked past it is left out.
    const extra = card.type === "orbit" ? queue.slice(0, Math.max(0, ORBIT_MAX_CARDS - items.filter((item) => item.media).length)) : queue;
    return { ...card, items: [...items, ...extra.map((entry) => ({ id: uid(), media: entry, caption: "" }))] };
  }
  if (slot === "before" && card.type === "before_after") return { ...card, before: first };
  if (slot === "after" && card.type === "before_after") return { ...card, after: first };
  if ((card.type === "gallery" && slot.startsWith("gallery:")) || (card.type === "infinite" && slot.startsWith("infinite:"))) {
    const target = slot.slice(slot.indexOf(":") + 1);
    const queue = [...media];
    let items = card.items;
    if (target !== "add") {
      items = items.map((item) => (item.id === target && queue.length ? { ...item, media: queue.shift()! } : item));
    }
    // Empty slots take the rest first; anything left joins the end.
    items = items.map((item) => (!item.media && queue.length ? { ...item, media: queue.shift()! } : item));
    return { ...card, items: [...items, ...queue.map((entry) => ({ id: uid(), media: entry, caption: "" }))] };
  }
  return card;
}

/* ── The drawer below a large screen ─────────────────────────────────── */

const DRAWER_DEFAULT_VH = 42;
// Never so tall that the page above it is lost, never so short that nothing fits.
const DRAWER_MIN_VH = 22;
const DRAWER_MAX_VH = 62;
/** On a phone the drawer stops at 40% of the screen, so most of the small screen always shows the page. */
const DRAWER_MAX_VH_PHONE = 40;

/** How a side panel looks as a drawer: rounded top, lifted off the page. Undone from lg up. */
// It rides up over the page's bottom edge (the page shows past its rounded corners), so it reads
// as a sheet lying on top of the website rather than a panel below it, with a slight shadow.
const DRAWER =
  "relative z-20 -mt-4 h-[var(--lb-drawer)] w-full rounded-t-2xl border-t border-white/[0.12] shadow-[0_-12px_32px_-12px_rgba(0,0,0,0.25)] lg:z-auto lg:mt-0 lg:rounded-none lg:border-t-0 lg:shadow-none";

/** The drawer's top: a grip to drag it taller or shorter, and a close button. Its name is in the bottom bar. Hidden from lg up. */
function DrawerHandle({
  height,
  onResize,
  onClose,
  overlay = false,
  label,
  tabs,
  max = DRAWER_MAX_VH,
}: {
  height: number;
  onResize: (vh: number) => void;
  onClose: () => void;
  /** Lies over the content (which leaves room for it), so a column divider can run to the top. */
  overlay?: boolean;
  /** Shown at the left of the strip, e.g. the card being edited. */
  label?: React.ReactNode;
  /** The drawer's views as small icons, at the right of the strip on a phone. */
  tabs?: React.ReactNode;
  /** The tallest it may be dragged, as a share of the screen. */
  max?: number;
}) {
  const start = useRef<{ y: number; vh: number } | null>(null);
  return (
    // Phone: one row — the name on the left, the grip in the space between, the views and close on
    // the right — so nothing overlaps. From `sm` up: the grip across the whole strip, as before.
    <div className={cn("shrink-0 lg:hidden", overlay ? "absolute inset-x-0 top-0 z-10" : "relative")}>
      <div className="flex h-6 items-center max-sm:h-9 max-sm:gap-1.5 max-sm:px-2">
        {label && <div className="flex h-6 min-w-0 shrink-0 items-center max-sm:max-w-[38%] sm:absolute sm:left-3 sm:top-0 sm:max-w-[70%]">{label}</div>}
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Drag to resize"
          aria-valuenow={Math.round(height)}
          aria-valuemin={DRAWER_MIN_VH}
          aria-valuemax={max}
          tabIndex={0}
          title="Drag to resize"
          className="flex h-full min-w-[2.5rem] flex-1 cursor-row-resize touch-none items-center justify-center"
          onPointerDown={(event) => {
            start.current = { y: event.clientY, vh: height };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!start.current) return;
            const moved = ((start.current.y - event.clientY) / window.innerHeight) * 100;
            onResize(Math.min(max, Math.max(DRAWER_MIN_VH, start.current.vh + moved)));
          }}
          onPointerUp={() => (start.current = null)}
          onPointerCancel={() => (start.current = null)}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") onResize(Math.min(max, height + 5));
            if (event.key === "ArrowDown") onResize(Math.max(DRAWER_MIN_VH, height - 5));
          }}
        >
          <span className="h-1 w-9 rounded-full bg-white/20" />
        </div>
        <div className="flex h-6 shrink-0 items-center gap-1 sm:absolute sm:right-2 sm:top-0">
          {tabs && <div className="sm:hidden">{tabs}</div>}
          <button type="button" onClick={onClose} aria-label="Close" title="Close" className="flex h-6 w-6 items-center justify-center rounded-md text-faint hover:bg-white/[0.05] hover:text-cream">
            <ChevronDown size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Whether a media query matches, kept in step as the window is resized. */
/** A folded-away panel: it keeps its place and what was open in it, and is brought up to date when it is shown again. */
const WhileShown = memo(
  function WhileShown({ children }: { shown: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => !next.shown
);

function useMedia(query: string) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** True on a phone-sized screen (below Tailwind's `sm`). */
const useIsPhone = () => useMedia("(max-width: 639.98px)");

/** The card being edited, in the drawer's top strip: its icon, its name, and what it is beside the name. */
function CardTitle({ card }: { card: LookbookCard }) {
  const Icon = CARD_ICONS[card.type];
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gold/10 text-gold">
        <Icon size={11} />
      </span>
      <span className="truncate text-[12px] font-semibold text-cream">{CARD_LABELS[card.type]}</span>
      <Hint text={`${CARD_HINTS[card.type]}. Click any text on the page to change it.`} />
    </span>
  );
}

function SaveBadge({ state }: { state: SaveState }) {
  const content: Record<SaveState, { icon: React.ReactNode; text: string; tone: string }> = {
    saved: { icon: <Check size={12} />, text: "Saved", tone: "text-faint" },
    pending: { icon: <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />, text: "Unsaved", tone: "text-faint" },
    saving: { icon: <Loader2 size={12} className="animate-spin" />, text: "Saving…", tone: "text-faint" },
    error: { icon: <CloudOff size={12} />, text: "Not saved, retrying", tone: "text-red-400" },
    conflict: { icon: <AlertTriangle size={12} />, text: "Changed elsewhere", tone: "text-amber-500" },
  };
  const { icon, text, tone } = content[state];
  return (
    <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center", tone)} title={text} role="status" aria-label={text}>
      {icon}
    </span>
  );
}

function IconButton({ title, onClick, disabled, active, children }: { title: string; onClick: () => void; disabled?: boolean; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-6 w-6 items-center justify-center rounded-md transition-colors disabled:opacity-30",
        active ? "bg-gold/15 text-gold" : "text-muted hover:bg-white/[0.05] hover:text-cream"
      )}
    >
      {children}
    </button>
  );
}
