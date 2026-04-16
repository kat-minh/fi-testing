import { useEffect, useRef, useState } from "react";
import { messaging } from "../services/messaging";
import { VirtualizedList } from "./VirtualizedList";
import "../styles/App.css";

function App() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [logs, setLogs] = useState<
    { msg: string; type: "info" | "error" | "success" }[]
  >([]);
  const [searchIds, setSearchIds] = useState<string[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [activeSearchQuery, setActiveSearchQuery] = useState<string>("");
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  // Initialize theme from localStorage
  useEffect(() => {
    const savedTheme = localStorage.getItem("theme") as "dark" | "light" | null;
    const prefersDark = window.matchMedia(
      "(prefers-color-scheme: dark)",
    ).matches;
    const initialTheme = savedTheme || (prefersDark ? "dark" : "light");

    setTheme(initialTheme);
    document.documentElement.setAttribute("data-theme", initialTheme);
  }, []);

  // Toggle theme
  const toggleTheme = () => {
    const newTheme = theme === "dark" ? "light" : "dark";
    setTheme(newTheme);
    localStorage.setItem("theme", newTheme);
    document.documentElement.setAttribute("data-theme", newTheme);
  };

  const addLog = (msg: string, type: "info" | "error" | "success" = "info") => {
    setLogs((prev) => [{ msg, type }, ...prev].slice(0, 5));
  };

  // Auto-initialize handshake when iframe loads
  const handleIframeLoad = async () => {
    if (!iframeRef.current) return;

    setIsInitialLoading(true);
    addLog("Auto-connecting to Vault...");
    try {
      messaging.setIframe(iframeRef.current);
      await messaging.handshake();
      addLog("PONG received! Connected automatically.", "success");

      // Get total count
      const count = await messaging.send("GET_COUNT", {});
      setTotalCount(count);
      addLog(`Total records in IndexDB: ${count}`, "success");

      // Load all records (use longer timeout for large dataset)
      const ids = await messaging.send("GET_ALL", {}, 30000);
      if (ids.length > 0) {
        setSearchIds(ids);
        addLog(`Loaded ${ids.length} records from IndexDB`, "success");
      } else {
        addLog("No records found in IndexDB", "info");
      }
    } catch (err: any) {
      addLog(err.message, "error");
    } finally {
      setIsInitialLoading(false);
    }
  };

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === "PROGRESS") {
        addLog(`Bulk Progress: ${event.data.progress}%`, "info");
      }
    };
    window.addEventListener("message", handler);

    return () => window.removeEventListener("message", handler);
  }, []);

  const searchTimeoutRef = useRef<number | null>(null);
  const handleSearch = (query: string) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    searchTimeoutRef.current = window.setTimeout(async () => {
      if (!query.trim()) {
        // When search is cleared, show all records again
        setActiveSearchQuery("");
        try {
          const ids = await messaging.send("GET_ALL", {}, 30000);
          setSearchIds(ids);
        } catch (err: any) {
          addLog(`Error loading all records: ${err.message}`, "error");
        }
        return;
      }
      setActiveSearchQuery(query);
      setIsSearching(true);
      addLog(`Searching: "${query}"...`);
      try {
        const ids = await messaging.send("SEARCH", { query });
        setSearchIds(ids);
        addLog(`Found ${ids.length} stable matches`, "success");
      } catch (err: any) {
        addLog(`Search Error: ${err.message}`, "error");
      } finally {
        setIsSearching(false);
      }
    }, 150);
  };

  const runBulkInsert = async () => {
    addLog("Queuing 50,000 records for insertion...");
    try {
      // Note: We don't wait for completion here if we want to allow
      // multiple clicks to queue up without blocking the main thread await
      messaging
        .send("BULK_INSERT", {}, 0)
        .then(async () => {
          addLog("Bulk Insert Successful!", "success");

          // Refresh data after bulk insert completes
          addLog("Refreshing data...");
          try {
            const newCount = await messaging.send("GET_COUNT", {});
            setTotalCount(newCount);
            addLog(`Updated total: ${newCount} records`, "success");

            const newIds = await messaging.send("GET_ALL", {}, 30000);
            setSearchIds(newIds);
            addLog(`Reloaded ${newIds.length} records`, "success");
          } catch (err: any) {
            addLog(`Refresh failed: ${err.message}`, "error");
          }
        })
        .catch((err) => {
          addLog(`Bulk Insert Failed: ${err.message}`, "error");
        });
      addLog("Job queued in Worker. Button remains active.");
    } catch (err: any) {
      addLog(err.message, "error");
    }
  };

  return (
    <div className="container">
      <header>
        <h1>
          Data Vault <span>Architecture</span>
        </h1>
        <button
          onClick={toggleTheme}
          className="theme-toggle"
          title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
        >
          {theme === "dark" ? "Light" : "Dark"}
        </button>
      </header>

      <main>
        <div className="workspace">
          <div className="list-section">
            <div className="section-header">
              <h2>Records</h2>
              {searchIds.length > 0 && (
                <span className="record-count">
                  {searchIds.length} / {totalCount}
                </span>
              )}
            </div>

            <div className="search-section">
              <input
                type="text"
                placeholder="Search records by title(ex: Record #123)"
                onChange={(e) => handleSearch(e.target.value)}
                className="search-input"
              />
              <button onClick={runBulkInsert} className="primary-btn bulk-btn">
                Insert 50K Records
              </button>
            </div>

            <div className="list-container">
              {searchIds.length > 0 ? (
                <VirtualizedList ids={searchIds} rowHeight={50} />
              ) : (
                <div className="empty-state">
                  {isInitialLoading
                    ? " Loading records..."
                    : isSearching
                      ? " Scanning Vault Index..."
                      : activeSearchQuery
                        ? " No matches found"
                        : totalCount === 0
                          ? " No records in IndexDB"
                          : ""}
                </div>
              )}
            </div>
          </div>

          <div className="log-section">
            <div className="section-header">
              <h2>System Logs</h2>
            </div>
            <div className="logs">
              {logs.map((log, i) => (
                <div key={i} className={`log-item ${log.type}`}>
                  <span className="timestamp">
                    [{new Date().toLocaleTimeString()}]
                  </span>
                  <span className="log-msg">{log.msg}</span>
                </div>
              ))}
              {logs.length === 0 && (
                <div className="placeholder">
                  No logs yet. Waiting for handshake...
                </div>
              )}
            </div>
          </div>
        </div>

        <iframe
          ref={iframeRef}
          src="/vault/vault.html"
          title="Data Vault"
          sandbox="allow-scripts allow-same-origin"
          style={{ display: "none" }}
          onLoad={handleIframeLoad}
        />
      </main>
    </div>
  );
}

export default App;
