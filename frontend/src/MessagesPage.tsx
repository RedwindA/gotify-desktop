import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack, Layout, LayoutContent, LayoutHeader, VStack } from "@astryxdesign/core/Layout";
import { MobileNavToggle } from "@astryxdesign/core/MobileNav";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { percent, pixel } from "@astryxdesign/core/Resizable/utils";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ArrowLeftIcon, CheckCheckIcon, InboxIcon, ListChecksIcon, SearchIcon, SearchXIcon, XIcon } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { openMessageLink } from "./MessageCard";
import { MessageRow, type SelectHow } from "./MessageRow";
import { MessageView } from "./MessageView";
import { cursorOf, emptySelection, pickedOf, reduceSelection, type Selection, type SelectionAction } from "./selection";
import { Desktop, type Message, type MessagePage, type MessageRef, type Server, type State } from "./mygo";
import { PermissionBanner, usePermissionProblem } from "./PermissionBanner";
import { FieldMenu } from "./FieldMenu";
import { useT } from "./i18n";
import { statusText } from "./Sidebar";
import { clearNavTarget, confirm, errorText, findServer, remembers, useNavTarget, useNow } from "./store";

const pageSize = 100;
const markReadDelay = 1200;
// Rows on screen, plus a few around them, so the page's memory does not grow
// with the messages it went through.
const estimatedRowHeight = 72;
const rowOverscan = 6;
// The next page loads when the rows rendered reach this close to the end.
const loadMoreAhead = 10;
// The list and the reading pane share the page once it is at least this wide.
const splitAt = 720;
// The list's width beside the reading pane, which a drag of its edge changes:
// at first 36% of the page within 300–420px, and at most 60% of it.
const listWidth = {
  defaultSize: percent(36, { max: pixel(420) }),
  minSize: 300,
} as const;
// The room the reading pane keeps beside the list, its divider included: what it
// has beside the narrowest list at the split breakpoint, where its message actions
// (under the Windows caption buttons) and the bulk actions fit.
const readerMin = 420;

/** The widest the list may be on a page this wide, with the reading pane beside it. */
function listMax(pageWidth: number): number {
  return Math.max(listWidth.minSize, Math.min(pageWidth * 0.6, pageWidth - readerMin));
}

const isMac = /Mac/.test(navigator.userAgent);

const keyOf = (m: { serverId: number; id: number }) => `${m.serverId}/${m.id}`;

/** What can be done to several messages selected: in the reading pane, or in a bar over a narrow list. */
function SelectionActions({
  count,
  compact,
  onRead,
  onDelete,
  onClear,
}: {
  count: number;
  compact: boolean;
  onRead(): void;
  onDelete(): void;
  onClear(): void;
}) {
  const t = useT();
  const read = <Button label={t.markRead} size="sm" onClick={onRead} />;
  const del = <Button label={t.delete} size="sm" variant="destructive" onClick={onDelete} />;
  if (compact)
    return (
      <HStack gap={2} vAlign="center" padding={2} className="msg-selection-bar">
        <Text weight="medium" maxLines={1} className="grow">
          {t.selectedCount(count)}
        </Text>
        {read}
        {del}
        <Button label={t.clearSelection} size="sm" variant="ghost" isIconOnly icon={<XIcon size={16} />} tooltip={t.clearSelection} onClick={onClear} />
      </HStack>
    );
  return (
    <div className="msg-read-empty">
      <EmptyState
        icon={<ListChecksIcon size={40} />}
        title={t.selectedCount(count)}
        headingLevel={2}
        actions={
          <HStack gap={2}>
            {read}
            {del}
            <Button label={t.clearSelection} size="sm" variant="ghost" onClick={onClear} />
          </HStack>
        }
      />
    </div>
  );
}

/** Keeps the objects of messages that did not change, so their rows do not render again. */
function reconcile(prev: Message[], next: Message[]): Message[] {
  const old = new Map(prev.map((m) => [keyOf(m), m]));
  return next.map((m) => {
    const o = old.get(keyOf(m));
    return o && o.read === m.read && o.title === m.title && o.body === m.body && o.date === m.date ? o : m;
  });
}

/** The window's height, kept up to date. */
function useViewportHeight(): number {
  const [h, setH] = useState(innerHeight);
  useEffect(() => {
    const on = () => setH(innerHeight);
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return h;
}

/**
 * Marks an unread message read once its row stayed on screen for a moment in
 * a focused window. A row counts as on screen once any of it reaches the
 * upper three quarters of the window. shown names the rows rendered, which
 * change as the list scrolls.
 */
function useMarkVisibleRead(list: HTMLElement | null, messages: Message[], shown: string, onError: (message: string) => void) {
  const latest = useRef(messages);
  latest.current = messages;
  const observer = useRef<IntersectionObserver | null>(null);
  // When each row on screen came into view, while the window had the focus.
  const since = useRef(new Map<string, number>());
  const observed = useRef(new Set<HTMLElement>());
  const height = useViewportHeight();
  useEffect(() => {
    if (!list) return;
    const seen = since.current;
    const marked = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const k = (e.target as HTMLElement).dataset.key!;
          if (!e.isIntersecting) seen.delete(k);
          else if (!seen.has(k)) seen.set(k, performance.now());
        }
      },
      { rootMargin: `0px 0px -${Math.round(height / 4)}px 0px` },
    );
    observer.current = io;
    for (const el of observed.current) io.observe(el);
    // Time in the background does not count, even when the webview suspended the tick.
    const restart = () => {
      const now = performance.now();
      for (const k of seen.keys()) seen.set(k, now);
    };
    addEventListener("focus", restart);
    document.addEventListener("visibilitychange", restart);
    const tick = setInterval(() => {
      const now = performance.now();
      if (!document.hasFocus() || document.hidden) {
        for (const k of seen.keys()) seen.set(k, now);
        return;
      }
      const byServer = new Map<number, number[]>();
      for (const m of latest.current) {
        const k = keyOf(m);
        const t = seen.get(k);
        if (m.read || marked.has(k) || t === undefined || now - t < markReadDelay) continue;
        marked.add(k);
        byServer.set(m.serverId, [...(byServer.get(m.serverId) ?? []), m.id]);
      }
      for (const [server, ids] of byServer) {
        void Desktop.markRead(server, ids).catch((err) => {
          for (const id of ids) {
            const key = keyOf({ serverId: server, id });
            marked.delete(key);
            seen.set(key, performance.now() + 5000);
          }
          onError(errorText(err));
        });
      }
    }, 200);
    return () => {
      io.disconnect();
      observer.current = null;
      seen.clear();
      clearInterval(tick);
      removeEventListener("focus", restart);
      document.removeEventListener("visibilitychange", restart);
    };
  }, [list, height, onError]);
  // Observes the unread rows shown now and lets go of the others, keeping the
  // clocks of the rows that stay.
  useEffect(() => {
    const now = new Set(list?.querySelectorAll<HTMLElement>("[data-unread]") ?? []);
    for (const el of observed.current) {
      if (now.has(el)) continue;
      observer.current?.unobserve(el);
      observed.current.delete(el);
      since.current.delete(el.dataset.key!);
    }
    for (const el of now) {
      if (observed.current.has(el)) continue;
      observed.current.add(el);
      observer.current?.observe(el);
    }
  }, [list, messages, shown]);
}

function troubled(servers: Server[]) {
  return servers.some((sv) => sv.state === "authFailed" || sv.state === "backoff" || (sv.state === "disconnected" && sv.error));
}

function ServerBanners({ servers, onRelogin }: { servers: Server[]; onRelogin(sv: Server): void }) {
  const now = useNow(1000);
  const t = useT();
  const down = servers.filter((sv) => sv.state === "authFailed" || sv.state === "backoff" || (sv.state === "disconnected" && sv.error));
  if (down.length === 0) return null;
  return (
    <VStack gap={2}>
      {down.map((sv) =>
        sv.state === "authFailed" ? (
          <Banner
            key={sv.id}
            status="error"
            title={t.signInTo(sv.name)}
            description={sv.error || t.sessionEnded}
            endContent={<Button label={t.signIn} size="sm" onClick={() => onRelogin(sv)} />}
          />
        ) : sv.state === "backoff" ? (
          <Banner key={sv.id} status="warning" title={t.cantReach(sv.name)} description={statusText(t, sv, now)} />
        ) : (
          <Banner key={sv.id} status="error" title={t.notConnected(sv.name)} description={sv.error} />
        ),
      )}
    </VStack>
  );
}

function MessageSkeletons() {
  return (
    <div className="msg-skeletons" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="msg-skel">
          <Skeleton width={32} height={32} radius={2} index={i} />
          <div className="msg-skel-lines">
            <Skeleton width="62%" height={12} radius={2} index={i} />
            <Skeleton width="36%" height={10} radius={2} index={i} />
            <Skeleton width="84%" height={10} radius={2} index={i} />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface MessagesPageProps {
  state: State;
  serverId: number;
  appId: number;
  onRelogin(sv: Server): void;
  onError(msg: string): void;
}

export function MessagesPage({ state, serverId, appId, onRelogin, onError }: MessagesPageProps) {
  const t = useT();
  const [pageEl, setPageEl] = useState<HTMLDivElement | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  // The limit of the last load that settled: below limit, the next page is loading.
  const [settledLimit, setSettledLimit] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [historical, setHistorical] = useState(false);
  const [page, setPage] = useState<MessagePage | null>(null);
  const loaded = useRef<{ scope: string; gen: number; page: MessagePage; anchor: MessageRef | null } | null>(null);
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());
  const [readNow, setReadNow] = useState<ReadonlySet<string>>(new Set());
  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [highlight, setHighlight] = useState("");
  const [scrollTo, setScrollTo] = useState("");
  const [focusKey, setFocusKey] = useState("");
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [list, setList] = useState<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const shownQuery = useRef(query);
  const messagesRef = useRef<Message[]>([]);
  const selectionRef = useRef(selection);
  const wideRef = useRef(false);
  const deletingRef = useRef(deleting);
  const target = useNavTarget(serverId, appId);

  useLayoutEffect(() => {
    if (!pageEl) return;
    const apply = () => {
      const w = pageEl.clientWidth;
      setPageWidth((prev) => (prev === w ? prev : w));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(pageEl);
    return () => ro.disconnect();
  }, [pageEl]);
  const wide = pageWidth >= splitAt;
  wideRef.current = wide;
  // Without the reading pane beside it (or before the page is measured), the
  // list has no bound, so that the width chosen stays for when it is back.
  const listSize = useResizable({
    ...listWidth,
    maxSize: wide ? listMax(pageWidth) : Infinity,
    containerRef: splitRef,
    autoSaveId: remembers ? "message-list-width" : undefined,
  });
  deletingRef.current = deleting;
  const { reading } = selection;
  const selected = cursorOf(selection.selected);
  // The messages selected together, when there are several; selected is then the cursor among them.
  const picked = pickedOf(selection.selected);

  // Every change of the selection goes through here, and the effects that
  // follow one (focus, marking read) read the selection it returns.
  const updateSelection = useCallback((action: SelectionAction) => {
    const next = reduceSelection(selectionRef.current, action);
    if (next !== selectionRef.current) {
      selectionRef.current = next;
      setSelection(next);
    }
    return next;
  }, []);

  // A new search starts again from the first page.
  useEffect(() => {
    const handle = setTimeout(() => {
      if (search === shownQuery.current) return;
      shownQuery.current = search;
      setQuery(search);
      setLimit(pageSize);
      scroller?.scrollTo({ top: 0 });
    }, 200);
    return () => clearTimeout(handle);
  }, [search, scroller]);

  // A notification's message shows whatever the search was, and alone.
  useEffect(() => {
    if (!target) return;
    updateSelection({ type: "notified" });
    shownQuery.current = "";
    setSearch("");
    setQuery("");
  }, [target, updateSelection]);

  // Refreshes the loaded window when messages change; scrolling requests only
  // the next bounded page. Notification navigation starts at its target.
  useEffect(() => {
    let live = true;
    const include = target && target.messageId !== 0 ? { serverId: target.serverId, id: target.messageId } : null;
    const scope = `${serverId}/${appId}/${target ? "" : query}`;
    const previous = loaded.current;
    const anchor = include ?? (previous?.scope === scope ? previous.anchor : null);
    const load = async () => {
      // Growing an unchanged list reads only its next page. After a mutation,
      // refresh the loaded window using bounded cursor queries.
      const reuse = !target && previous?.scope === scope && previous.gen === state.msgGen;
      let result = reuse ? previous.page : await Desktop.messages({ serverId, appId, search: target ? "" : query, limit: pageSize, include: anchor, before: null });
      const hasNewer = result.hasNewer;
      const all = [...result.messages];
      while (live && result.hasMore && result.next && all.length < limit) {
        result = await Desktop.messages({ serverId, appId, search: target ? "" : query, limit: pageSize, include: null, before: result.next });
        all.push(...result.messages);
      }
      if (!live) return;
      // A message can move into a refreshed page while queries are in flight.
      const unique = [...new Map(all.map((m) => [keyOf(m), m])).values()];
      const p = { ...result, hasNewer, messages: unique };
      // A target that is the newest message leaves the list at the latest, where new messages show.
      const effectiveAnchor = anchor && hasNewer && unique.some((m) => keyOf(m) === keyOf(anchor)) ? anchor : null;
      loaded.current = { scope, gen: state.msgGen, page: p, anchor: effectiveAnchor };
      setHistorical(effectiveAnchor !== null);
      setPage((prev) => ({ ...p, messages: reconcile(prev?.messages ?? [], p.messages) }));
      if (!target) return;
      const key = keyOf({ serverId: target.serverId, id: target.messageId });
      if (target.messageId !== 0 && p.messages.some((m) => keyOf(m) === key)) {
        setScrollTo(key);
        setHighlight(key);
        updateSelection({ type: "show", key });
        const hit = p.messages.find((m) => keyOf(m) === key);
        if (hit && !hit.read) {
          setReadNow((s) => (s.has(key) ? s : new Set(s).add(key)));
          void Desktop.markRead(hit.serverId, [hit.id]).catch((err) => {
            setReadNow((s) => {
              if (!s.has(key)) return s;
              const n = new Set(s);
              n.delete(key);
              return n;
            });
            onError(errorText(err));
          });
        }
      }
      clearNavTarget();
    };
    void load()
      .catch((err) => live && onError(t.couldNotLoad(errorText(err))))
      .finally(() => live && setSettledLimit(limit));
    return () => {
      live = false;
    };
  }, [serverId, appId, query, limit, state.msgGen, target, onError, t, refresh, updateSelection]);

  const messages = page?.messages ?? [];
  messagesRef.current = messages;
  // Messages that arrive or go above the row read keep it where it is on
  // screen (the virtualizer anchors to a row when anchoring to the end); at
  // the top, new messages show.
  const keepReading = (scroller?.scrollTop ?? 0) > 0;
  const getItemKey = useCallback((i: number) => keyOf(messages[i]!), [messages]);
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scroller,
    estimateSize: () => estimatedRowHeight,
    getItemKey,
    overscan: rowOverscan,
    anchorTo: keepReading ? "end" : "start",
  });
  const virtualizerRef = useRef(virtualizer);
  virtualizerRef.current = virtualizer;
  const rows = virtualizer.getVirtualItems();

  useEffect(() => {
    if (!scrollTo) return;
    const i = messages.findIndex((m) => keyOf(m) === scrollTo);
    if (i < 0) {
      if (page) setScrollTo("");
      return;
    }
    if (!list || (!wide && reading)) return;
    virtualizer.scrollToIndex(i, { align: "center" });
    setScrollTo("");
  }, [scrollTo, messages, list, wide, reading, virtualizer, page]);

  useEffect(() => {
    if (!focusKey) return;
    if (page && !messages.some((m) => keyOf(m) === focusKey)) {
      setFocusKey("");
      return;
    }
    if ((!wide && reading) || !list) return;
    const i = messages.findIndex((m) => keyOf(m) === focusKey);
    if (i >= 0) virtualizer.scrollToIndex(i, { align: "auto" });
    const el = list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`);
    if (!el) return;
    el.focus({ preventScroll: true });
    setFocusKey("");
  }, [focusKey, messages, list, wide, reading, rows, virtualizer, page]);

  useEffect(() => {
    if (!highlight) return;
    const handle = setTimeout(() => setHighlight(""), 4000);
    return () => clearTimeout(handle);
  }, [highlight]);

  // Messages that went away leave the selection, also when the selection
  // changed to one of them (a failed delete selects its message again).
  useEffect(() => {
    if (page) updateSelection({ type: "prune", present: new Set(page.messages.map(keyOf)) });
  }, [page, selection, updateSelection]);

  // Loads more when the end of the list comes near.
  const hasMore = page?.hasMore ?? false;
  const count = messages.length;
  const lastShown = rows.at(-1)?.index ?? -1;
  useEffect(() => {
    if (hasMore && lastShown >= count - loadMoreAhead) setLimit(count + pageSize);
  }, [hasMore, lastShown, count]);

  useMarkVisibleRead(list, messages, rows.map((r) => r.key).join(), onError);

  const markReadNow = useCallback(
    (m: Message) => {
      if (m.read) return;
      const k = keyOf(m);
      setReadNow((s) => (s.has(k) ? s : new Set(s).add(k)));
      void Desktop.markRead(m.serverId, [m.id]).catch((err) => {
        setReadNow((s) => {
          if (!s.has(k)) return s;
          const n = new Set(s);
          n.delete(k);
          return n;
        });
        onError(errorText(err));
      });
    },
    [onError],
  );

  const selectMessage = useCallback(
    (m: Message, focus: boolean, how: SelectHow = "only") => {
      const k = keyOf(m);
      const msgs = messagesRef.current;
      const wide = wideRef.current;
      const next = updateSelection({ type: "select", key: k, how, order: msgs.map(keyOf), wide });
      if (how === "only") {
        markReadNow(m);
        if (focus && wide) setFocusKey(k);
        return;
      }
      if (focus) setFocusKey(k);
      // One left is read where the pane shows it.
      const only = next.selected.kind === "one" ? next.selected.key : "";
      const read = wide && msgs.find((x) => keyOf(x) === only);
      if (read) markReadNow(read);
    },
    [markReadNow, updateSelection],
  );

  const onRowSelect = useCallback((m: Message, how: SelectHow) => selectMessage(m, true, how), [selectMessage]);

  const clearPicked = useCallback(() => void updateSelection({ type: "clear" }), [updateSelection]);

  const pickedMessages = () => {
    const keys = pickedOf(selectionRef.current.selected);
    return messagesRef.current.filter((m) => keys.has(keyOf(m)));
  };

  const bulkRead = useCallback(() => {
    const unread = pickedMessages().filter((m) => !m.read);
    if (unread.length === 0) return;
    const keys = unread.map(keyOf);
    setReadNow((s) => new Set([...s, ...keys]));
    const byServer = new Map<number, number[]>();
    for (const m of unread) byServer.set(m.serverId, [...(byServer.get(m.serverId) ?? []), m.id]);
    for (const [server, ids] of byServer) {
      void Desktop.markRead(server, ids).catch((err) => {
        setReadNow((s) => {
          const n = new Set(s);
          for (const id of ids) n.delete(keyOf({ serverId: server, id }));
          return n;
        });
        onError(errorText(err));
      });
    }
  }, [onError]);

  const bulkDelete = useCallback(() => {
    const msgs = pickedMessages();
    if (msgs.length === 0) return;
    void (async () => {
      const yes = await confirm({
        title: t.deleteSelectedTitle(msgs.length),
        message: t.deleteSelectedText,
        confirmLabel: t.delete,
        cancelLabel: t.cancel,
        destructive: true,
      });
      if (!yes) return;
      const keys = new Set(msgs.map(keyOf));
      // By key: a refresh while the question was open replaced the messages.
      const next = cursorOf(updateSelection({ type: "deleteMany", keys, order: messagesRef.current.map(keyOf) }).selected);
      if (next) setFocusKey(next);
      setDeleting((s) => new Set([...s, ...keys]));
      Desktop.deleteMessages(msgs.map((m) => ({ serverId: m.serverId, id: m.id })))
        .catch((err) => onError(t.couldNotDelete(errorText(err))))
        .finally(() =>
          setDeleting((s) => {
            const n = new Set(s);
            for (const k of keys) n.delete(k);
            return n;
          }),
        );
    })();
  }, [onError, t, updateSelection]);

  const onDelete = useCallback(
    (m: Message) => {
      const k = keyOf(m);
      if (deletingRef.current.has(k)) return;
      const wasSelected = cursorOf(selectionRef.current.selected) === k;
      const nextKey = cursorOf(updateSelection({ type: "deleteOne", key: k, order: messagesRef.current.map(keyOf) }).selected);
      // The deleted row, or the reading pane's button, is about to leave the
      // page: the focus would fall to the body.
      const active = document.activeElement;
      const hadFocus = active instanceof Element && active.closest(".msg-list-pane, .msg-read-pane") !== null;
      if (wasSelected && hadFocus && nextKey) setFocusKey(nextKey);
      setDeleting((s) => new Set(s).add(k));
      Desktop.deleteMessage(m.serverId, m.id)
        .catch((err) => {
          if (wasSelected) updateSelection({ type: "restore", key: k, from: nextKey });
          onError(t.couldNotDelete(errorText(err)));
        })
        .finally(() =>
          setDeleting((s) => {
            if (!s.has(k)) return s;
            const n = new Set(s);
            n.delete(k);
            return n;
          }),
        );
    },
    [onError, t, updateSelection],
  );

  const focusSearch = useCallback(() => {
    const input = searchRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const focusList = useCallback(() => {
    updateSelection({ type: "back" });
    const msgs = messagesRef.current;
    const current = cursorOf(selectionRef.current.selected);
    const key = current && msgs.some((m) => keyOf(m) === current) ? current : msgs[0] ? keyOf(msgs[0]) : "";
    if (!key) {
      scroller?.focus();
      return;
    }
    setFocusKey(key);
  }, [scroller, updateSelection]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const targetEl = e.target;
      if (!(targetEl instanceof Element)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        if (targetEl.closest("[role='dialog']")) return;
        e.preventDefault();
        focusSearch();
        return;
      }
      if (targetEl.closest("input, textarea, select, [contenteditable='true']")) return;
      // An open menu or dialog owns Escape and the arrows. Closed popovers stay
      // in the tree, so only a box that is actually showing counts.
      const overlayOpen = [...document.querySelectorAll("[role='menu'], [role='dialog']")].some((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
      });
      if (targetEl.closest("[role='menu'], [role='dialog']") || overlayOpen) return;
      if (e.defaultPrevented) return;
      const inPage = !!pageEl && pageEl.contains(targetEl);
      const bare = targetEl === document.body || targetEl === document.documentElement;
      if (!inPage && !bare) return;

      if (e.key === "Escape") {
        const before = selectionRef.current;
        const after = updateSelection({ type: "escape", wide: wideRef.current });
        if (after === before) return;
        e.preventDefault();
        // Leaving a narrow reading pane, the focus goes to its message in the list.
        const k = cursorOf(after.selected);
        if (before.reading && !after.reading && k) setFocusKey(k);
        return;
      }

      const msgs = messagesRef.current;
      const selectedKey = cursorOf(selectionRef.current.selected);
      const current = () => msgs.find((m) => keyOf(m) === selectedKey);
      const selectAll = (isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "a";
      if (selectAll && (bare || targetEl.closest(".msg-list-pane"))) {
        e.preventDefault();
        updateSelection({ type: "selectAll", order: msgs.map(keyOf), wide: wideRef.current });
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (msgs.length === 0) return;
        e.preventDefault();
        const i = selectedKey ? msgs.findIndex((m) => keyOf(m) === selectedKey) : -1;
        let n = 0;
        if (e.key === "Home") n = 0;
        else if (e.key === "End") n = msgs.length - 1;
        else if (e.key === "ArrowDown") n = i < 0 ? 0 : Math.min(msgs.length - 1, i + 1);
        else n = i < 0 ? msgs.length - 1 : Math.max(0, i - 1);
        const m = msgs[n];
        if (m) selectMessage(m, true, e.shiftKey ? "range" : "only");
        return;
      }
      const macDelete = isMac && e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey && e.key === "Backspace";
      if (e.key === "Delete" || macDelete) {
        if (e.key === "Delete" && (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)) return;
        if (selectionRef.current.selected.kind === "many") {
          e.preventDefault();
          bulkDelete();
          return;
        }
        const m = current();
        if (!m) return;
        e.preventDefault();
        onDelete(m);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (targetEl.closest("button, a")) return;
        const m = current();
        if (!m?.clickUrl) return;
        e.preventDefault();
        openMessageLink(m.clickUrl);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bulkDelete, focusSearch, onDelete, pageEl, selectMessage, updateSelection]);

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (search) setSearch("");
      else focusList();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      focusList();
    }
  };

  const server = serverId ? findServer(state, serverId) : undefined;
  const scopeApp = server && appId ? server.apps.find((a) => a.id === appId) : undefined;
  const title = scopeApp ? scopeApp.name : server ? server.name : t.allMessages;
  const scopeLine = scopeApp ? server!.name : server ? server.url : t.servers(state.servers.length);
  const unreadCount = scopeApp ? scopeApp.unread : server ? server.unread : state.unread;
  const subtitle = unreadCount > 0 ? `${t.unreadCount(unreadCount)} · ${scopeLine}` : scopeLine;
  const scoped = server ? [server] : state.servers;
  const multi = selection.selected.kind === "many";
  // Several messages selected keep a narrow window on the list, with their bar.
  const showList = wide || !reading || multi;
  const showReading = wide || (reading && !multi);
  const permissionProblem = usePermissionProblem(false);
  const showBanners = historical || troubled(scoped) || permissionProblem;
  const selectedMsg = messages.find((m) => keyOf(m) === selected);
  const selectedServer = selectedMsg ? findServer(state, selectedMsg.serverId) : undefined;
  const selectedApp = selectedServer?.apps.find((a) => a.id === selectedMsg!.appId);
  const cursor = selected || (messages[0] ? keyOf(messages[0]) : "");
  const cursorShown = rows.some((r) => String(r.key) === cursor);

  const heading = (
    <div className="msg-toolbar-text">
      <h1 className="toolbar-title">{title}</h1>
      <div className="toolbar-subtitle">{subtitle}</div>
    </div>
  );
  const markAll = unreadCount > 0 && (
    <Button
      label={t.markAllRead}
      size="sm"
      variant="ghost"
      isIconOnly
      icon={<CheckCheckIcon size={16} />}
      tooltip={t.markAllRead}
      className="no-shrink"
      onClick={() => void Desktop.markAllRead(serverId, appId).catch((err) => onError(errorText(err)))}
    />
  );
  const searchInput = (
    <FieldMenu>
      <TextInput
        ref={searchRef}
        label={t.searchMessages}
        isLabelHidden
        placeholder={t.search}
        startIcon={SearchIcon}
        value={search}
        onChange={setSearch}
        onKeyDown={onSearchKey}
        hasClear
        size="sm"
        width="100%"
        autoComplete="off"
      />
    </FieldMenu>
  );

  // A wide page gives each pane its own bar in the title-bar row, the way mail
  // apps do: the list's carries the title and the search under it, the reading
  // pane's the message actions. A narrow page shows one pane under one toolbar.
  return (
    <Layout
      ref={setPageEl}
      className="msg-page"
      padding={0}
      header={
        wide ? undefined : (
          <LayoutHeader padding={0} hasDivider height="var(--toolbar-height, 48px)" className="titlebar">
            <HStack gap={2} vAlign="center" className="msg-toolbar">
              <MobileNavToggle label={t.openSidebar} />
              {reading && (
                <Button
                  label={t.back}
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  icon={<ArrowLeftIcon size={16} />}
                  tooltip={t.back}
                  className="no-shrink"
                  onClick={() => {
                    updateSelection({ type: "back" });
                    if (selected) setFocusKey(selected);
                  }}
                />
              )}
              {heading}
              {markAll}
              <div className="msg-search">{searchInput}</div>
            </HStack>
          </LayoutHeader>
        )
      }
      content={
        <LayoutContent padding={0} isScrollable={false} className="msg-body">
          <div ref={splitRef} className={"msg-split" + (wide ? " is-wide" : "")}>
            {showList && (
              <div className="msg-list-pane" style={wide ? { width: listSize.size } : undefined}>
                {wide && (
                  <>
                    <HStack gap={2} vAlign="center" className="msg-toolbar msg-pane-bar titlebar">
                      <MobileNavToggle label={t.openSidebar} />
                      {heading}
                      {markAll}
                    </HStack>
                    <div className="msg-list-search">{searchInput}</div>
                  </>
                )}
                {multi && !wide && (
                  <SelectionActions compact count={picked.size} onRead={bulkRead} onDelete={bulkDelete} onClear={clearPicked} />
                )}
                {showBanners && (
                  <div className="msg-banners">
                    <PermissionBanner withQuiet={false} onError={onError} />
                    <ServerBanners servers={scoped} onRelogin={onRelogin} />
                    {historical && (
                      <Banner
                        status="info"
                        title={t.viewingOlder}
                        endContent={
                          <Button
                            label={t.showLatest}
                            size="sm"
                            onClick={() => {
                              loaded.current = null;
                              setHistorical(false);
                              setLimit(pageSize);
                              setRefresh((n) => n + 1);
                              scroller?.scrollTo({ top: 0 });
                            }}
                          />
                        }
                      />
                    )}
                  </div>
                )}
                <div ref={setScroller} className={"msg-list-scroll" + (page && messages.length === 0 ? " is-empty" : "")} tabIndex={-1}>
                  {page === null ? (
                    <MessageSkeletons />
                  ) : messages.length === 0 ? (
                    <div className="msg-list-empty">
                      {query ? (
                        <EmptyState icon={<SearchXIcon size={40} />} title={t.noMatchTitle(query)} description={t.noMatchText} headingLevel={2} />
                      ) : (
                        <EmptyState icon={<InboxIcon size={40} />} title={t.noMessagesTitle} description={t.noMessagesText} headingLevel={2} />
                      )}
                    </div>
                  ) : (
                    <>
                      <div
                        ref={setList}
                        role="listbox"
                        aria-label={title}
                        aria-multiselectable
                        tabIndex={cursorShown ? -1 : 0}
                        className="msg-list"
                        style={{ height: virtualizer.getTotalSize() }}>
                        {rows.map((r) => {
                          const m = messages[r.index];
                          if (!m) return null;
                          const sv = findServer(state, m.serverId);
                          const k = keyOf(m);
                          return (
                            <div key={r.key} data-index={r.index} ref={virtualizer.measureElement} className="msg-row" style={{ top: r.start }}>
                              <MessageRow
                                msg={m}
                                app={sv?.apps.find((a) => a.id === m.appId)}
                                serverName={state.servers.length > 1 && serverId === 0 ? sv?.name : undefined}
                                highlighted={highlight === k}
                                deleting={deleting.has(k)}
                                selected={multi ? picked.has(k) : selected === k}
                                unread={!m.read && !readNow.has(k)}
                                tabIndex={k === cursor ? 0 : -1}
                                bulkCount={multi && picked.has(k) ? picked.size : 0}
                                onSelect={onRowSelect}
                                onDelete={onDelete}
                                onBulkRead={bulkRead}
                                onBulkDelete={bulkDelete}
                              />
                            </div>
                          );
                        })}
                      </div>
                      {/* Only while it loads: an endless animation recalculates styles every frame, even out of sight. */}
                      {hasMore && settledLimit < limit && (
                        <HStack hAlign="center" padding={4}>
                          <Spinner />
                        </HStack>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
            {wide && <ResizeHandle direction="horizontal" hasDivider isAlwaysVisible={false} label={t.resizeMessageList} resizable={listSize.props} />}
            {showReading && (
              <div className="msg-read-pane">
                {wide && !(selectedMsg && !multi) && <div className="msg-view-bar" />}
                {multi ? (
                  <SelectionActions count={picked.size} compact={false} onRead={bulkRead} onDelete={bulkDelete} onClear={clearPicked} />
                ) : selectedMsg ? (
                  <MessageView
                    key={keyOf(selectedMsg)}
                    msg={selectedMsg}
                    app={selectedApp}
                    serverName={selectedServer?.name}
                    deleting={deleting.has(keyOf(selectedMsg))}
                    onDelete={onDelete}
                  />
                ) : (
                  <div className="msg-read-empty">
                    <EmptyState icon={<InboxIcon size={40} />} title={t.selectMessage} description={t.selectHint(isMac)} headingLevel={2} />
                  </div>
                )}
              </div>
            )}
          </div>
        </LayoutContent>
      }
    />
  );
}
