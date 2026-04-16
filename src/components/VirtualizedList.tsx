import { useState, useEffect, useRef, useMemo } from "react";
import { messaging } from "../services/messaging";

interface VaultRecord {
  id: string;
  title: string;
  content: string;
  timestamp: string;
}

interface VirtualizedListProps {
  ids: string[];
  rowHeight: number;
}

export function VirtualizedList({ ids, rowHeight }: VirtualizedListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visibleRange, setVisibleRange] = useState({ start: 0, end: 20 });
  const [data, setData] = useState<Record<string, VaultRecord>>({});
  const accessTimesRef = useRef<Map<string, number>>(new Map()); // Track LRU access times
  const scrollTimeoutRef = useRef<number | null>(null); // Batch scroll updates
  const totalHeight = ids.length * rowHeight;

  const MAX_CACHE_SIZE = 500;
  const PRUNE_THRESHOLD = 0.6; // Prune when reaching 60% of max
  const BUFFER_SIZE = 20; // Prefetch 20 rows ahead/behind (increased from 5)
  const SCROLL_BATCH_DELAY = 16; // ~60fps update batching

  // Prune least recently used records when cache exceeds threshold
  const pruneCache = (
    currentData: Record<string, VaultRecord>,
    accessTimes: Map<string, number>,
  ) => {
    const cacheSize = Object.keys(currentData).length;
    if (cacheSize < MAX_CACHE_SIZE * PRUNE_THRESHOLD) return currentData;

    // Sort by access time and remove oldest 50%
    const entries = Array.from(accessTimes.entries())
      .sort((a, b) => a[1] - b[1])
      .slice(0, Math.floor(cacheSize * 0.5)); // Remove oldest 50%

    const prunedData = { ...currentData };
    const prunedTimes = new Map(accessTimes);

    entries.forEach(([id]) => {
      delete prunedData[id];
      prunedTimes.delete(id);
    });

    accessTimesRef.current = prunedTimes;
    return prunedData;
  };

  // 1. Calculate Visible Range on Scroll (batched updates to prevent lag)
  const handleScroll = () => {
    if (!containerRef.current) return;

    // Clear previous timeout to batch multiple scroll events
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }

    scrollTimeoutRef.current = window.setTimeout(() => {
      const { scrollTop, clientHeight } = containerRef.current!;
      const start = Math.floor(scrollTop / rowHeight);
      const end = Math.min(
        ids.length,
        Math.ceil((scrollTop + clientHeight) / rowHeight),
      );

      if (start !== visibleRange.start || end !== visibleRange.end) {
        setVisibleRange({ start, end });
      }
    }, SCROLL_BATCH_DELAY);
  };

  // Setup passive scroll listener for better performance on fast scrolling
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Use passive listener to not block scroll performance
    const passiveOptions = { passive: true };
    container.addEventListener("scroll", handleScroll, passiveOptions as any);

    // Cleanup
    return () => {
      container.removeEventListener(
        "scroll",
        handleScroll,
        passiveOptions as any,
      );
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, [handleScroll]);

  // 2. Fetch data for visible range (aggressive prefetch)
  useEffect(() => {
    // Prefetch with larger buffer to avoid blank rows on fast scroll
    const prefetchStart = Math.max(0, visibleRange.start - BUFFER_SIZE);
    const prefetchEnd = Math.min(ids.length, visibleRange.end + BUFFER_SIZE);
    const visibleIds = ids.slice(prefetchStart, prefetchEnd);
    const missingIds = visibleIds.filter((id) => !data[id]);

    if (missingIds.length > 0) {
      messaging
        .send("GET_BY_IDS", { ids: missingIds })
        .then((newItems: VaultRecord[]) => {
          const newData = { ...data };
          const now = Date.now();

          newItems.forEach((item: VaultRecord) => {
            if (item) {
              newData[item.id] = item;
              accessTimesRef.current.set(item.id, now); // Track access time
            }
          });

          // Prune cache if needed (LRU eviction)
          const prunedData = pruneCache(newData, accessTimesRef.current);
          setData(prunedData);
        });
    }

    // Update access times for currently visible items
    if (visibleIds.length > 0) {
      const now = Date.now();
      visibleIds.forEach((id) => {
        if (data[id]) {
          accessTimesRef.current.set(id, now);
        }
      });
    }
  }, [visibleRange, ids, data]);

  const visibleRows = useMemo(() => {
    const rows = [];
    for (let i = visibleRange.start; i <= visibleRange.end; i++) {
      const id = ids[i];
      if (!id) continue;
      const item = data[id];

      rows.push(
        <div
          key={id}
          className="list-item"
          style={{
            position: "absolute",
            top: i * rowHeight,
            height: rowHeight,
            width: "100%",
          }}
        >
          {item ? (
            <div className="item-content">
              <div className="cell cell-id">{item.id}</div>
              <div className="cell cell-title">{item.title}</div>
              <div className="cell cell-content">
                {item.content?.substring(0, 50)}...
              </div>
              <div className="cell cell-timestamp">
                {new Date(item.timestamp).toLocaleString()}
              </div>
            </div>
          ) : (
            <div className="item-skeleton">Loading...</div>
          )}
        </div>,
      );
    }
    return rows;
  }, [visibleRange, ids, data, rowHeight]);

  return (
    <div className="table-container">
      <div className="table-header">
        <div className="header-cell cell-id">ID</div>
        <div className="header-cell cell-title">Title</div>
        <div className="header-cell cell-content">Content</div>
        <div className="header-cell cell-timestamp">Timestamp</div>
      </div>
      <div
        ref={containerRef}
        className="virtual-viewport"
        style={{ overflowY: "auto", position: "relative" }}
      >
        <div
          className="virtual-canvas"
          style={{ height: totalHeight, width: "100%", position: "relative" }}
        >
          {visibleRows}
        </div>
      </div>
    </div>
  );
}
