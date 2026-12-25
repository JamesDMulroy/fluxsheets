import { useState, useEffect, useCallback, useRef } from "react";
import {
  getCollaborationEngine,
  type ConnectionStatus,
  type PresenceInfo,
  type PermissionLevel,
} from "../lib/collaborationEngine";

interface ShareDialogState {
  visible: boolean;
  tab: "create" | "join";
}

/**
 * Collaboration toolbar -- shows session status, user avatars, share button.
 * Renders inline above the spreadsheet grid. Dark theme (zinc-900 bg).
 */
export default function CollaborationBar() {
  const engine = getCollaborationEngine();

  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [presence, setPresence] = useState<PresenceInfo>({ users: [], localUserId: null });
  const [shareDialog, setShareDialog] = useState<ShareDialogState>({ visible: false, tab: "create" });
  const [userListOpen, setUserListOpen] = useState(false);
  const [nameInput, setNameInput] = useState(() => localStorage.getItem("fs-collab-name") ?? "");
  const [roomInput, setRoomInput] = useState("");
  const [permissionInput, setPermissionInput] = useState<PermissionLevel>("edit");

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const userListRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to engine events
  useEffect(() => {
    const unsubStatus = engine.onStatusChange(setStatus);
    const unsubPresence = engine.onPresenceChange(setPresence);
    // Sync initial state
    setStatus(engine.getConnectionStatus());
    setPresence(engine.getPresence());
    return () => {
      unsubStatus();
      unsubPresence();
    };
  }, [engine]);

  // Close dialogs on outside click
  useEffect(() => {
    if (!shareDialog.visible && !userListOpen) return;
    const handler = (e: MouseEvent) => {
      if (shareDialog.visible && dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
        setShareDialog({ visible: false, tab: "create" });
      }
      if (userListOpen && userListRef.current && !userListRef.current.contains(e.target as Node)) {
        setUserListOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [shareDialog.visible, userListOpen]);

  const handleCreate = useCallback(() => {
    const name = nameInput.trim() || `User ${Math.floor(Math.random() * 1000)}`;
    localStorage.setItem("fs-collab-name", name);
    engine.setLocalName(name);
    const sessionId = engine.createSession(name);
    setRoomInput(sessionId);
    setShareDialog({ visible: false, tab: "create" });
  }, [engine, nameInput]);

  const handleJoin = useCallback(() => {
    if (!roomInput.trim()) return;
    const name = nameInput.trim() || `User ${Math.floor(Math.random() * 1000)}`;
    localStorage.setItem("fs-collab-name", name);
    engine.joinSession(roomInput.trim(), name, permissionInput);
    setShareDialog({ visible: false, tab: "join" });
  }, [engine, roomInput, nameInput, permissionInput]);

  const handleDisconnect = useCallback(() => {
    engine.leaveSession();
  }, [engine]);

  const handleToggleOffline = useCallback(() => {
    if (status === "offline") {
      engine.goOnline();
    } else if (status === "connected") {
      engine.goOffline();
    }
  }, [engine, status]);

  const generateRoom = useCallback(() => {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let id = "";
    for (let i = 0; i < 8; i++) id += chars[Math.floor(Math.random() * chars.length)];
    setRoomInput(id);
  }, []);

  // Derived state
  const isActive = status === "connected" || status === "offline";
  const remoteUsers = presence.users.filter((u) => u.id !== presence.localUserId);
  const localUser = presence.users.find((u) => u.id === presence.localUserId) ?? null;
  const onlineCount = presence.users.filter((u) => u.online).length;
  const offlineQueueSize = engine.getOfflineQueueSize();

  const statusDotColor =
    status === "connected"
      ? "#34A853"
      : status === "offline"
        ? "#FBBC04"
        : status === "connecting"
          ? "#4285F4"
          : "#9CA3AF";

  const statusLabel =
    status === "connected"
      ? `Connected (${onlineCount} online)`
      : status === "offline"
        ? `Offline (${offlineQueueSize} queued)`
        : status === "connecting"
          ? "Connecting..."
          : "Not connected";

  return (
    <div
      data-testid="collaboration-bar"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        backgroundColor: "#18181b", // zinc-900
        borderBottom: "1px solid #27272a", // zinc-800
        minHeight: 36,
        fontSize: 12,
        color: "#d4d4d8", // zinc-300
        position: "relative",
        flexShrink: 0,
      }}
    >
      {/* Status indicator */}
      <div
        style={{ display: "flex", alignItems: "center", gap: 6, cursor: isActive ? "pointer" : "default" }}
        onClick={isActive ? handleToggleOffline : undefined}
        title={isActive ? (status === "offline" ? "Click to go online" : "Click to go offline") : statusLabel}
      >
        <div
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            backgroundColor: statusDotColor,
            flexShrink: 0,
            boxShadow: status === "connected" ? `0 0 6px ${statusDotColor}` : undefined,
          }}
        />
        <span style={{ color: "#a1a1aa", whiteSpace: "nowrap" }}>{statusLabel}</span>
      </div>

      {/* Separator */}
      {isActive && <div style={{ width: 1, height: 16, backgroundColor: "#3f3f46", flexShrink: 0 }} />}

      {/* User avatars */}
      {isActive && remoteUsers.length > 0 && (
        <div
          style={{ display: "flex", alignItems: "center", cursor: "pointer", position: "relative" }}
          onClick={() => setUserListOpen((v) => !v)}
          title="View collaborators"
        >
          {remoteUsers.slice(0, 5).map((user, i) => (
            <div
              key={user.id}
              style={{
                width: 26,
                height: 26,
                borderRadius: "50%",
                backgroundColor: user.color,
                color: "#fff",
                fontSize: 11,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "2px solid #18181b",
                marginLeft: i === 0 ? 0 : -6,
                zIndex: 10 - i,
                position: "relative",
              }}
              title={`${user.name} (${user.permission})`}
            >
              {user.initials}
              {/* Online indicator */}
              <div
                style={{
                  position: "absolute",
                  bottom: -1,
                  right: -1,
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  backgroundColor: user.online ? "#34A853" : "#6b7280",
                  border: "1.5px solid #18181b",
                }}
              />
            </div>
          ))}
          {remoteUsers.length > 5 && (
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: "50%",
                backgroundColor: "#3f3f46",
                color: "#a1a1aa",
                fontSize: 10,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "2px solid #18181b",
                marginLeft: -6,
              }}
            >
              +{remoteUsers.length - 5}
            </div>
          )}

          {/* User list dropdown */}
          {userListOpen && (
            <div
              ref={userListRef}
              style={{
                position: "absolute",
                top: "100%",
                left: 0,
                marginTop: 8,
                width: 240,
                backgroundColor: "#27272a",
                border: "1px solid #3f3f46",
                borderRadius: 8,
                padding: 8,
                boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
                zIndex: 200,
              }}
            >
              <div style={{ fontSize: 11, color: "#71717a", fontWeight: 600, marginBottom: 6, padding: "0 4px" }}>
                COLLABORATORS ({presence.users.length})
              </div>
              {presence.users.map((user) => (
                <div
                  key={user.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 4px",
                    borderRadius: 4,
                  }}
                >
                  {/* Colored dot */}
                  <div
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      backgroundColor: user.color,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: "#e4e4e7", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {user.name} {user.id === presence.localUserId ? "(you)" : ""}
                    </div>
                    <div style={{ fontSize: 10, color: "#71717a" }}>
                      {user.permission} {user.cursor ? `-- cell ${user.cursor.row},${user.cursor.col}` : ""}
                    </div>
                  </div>
                  <div
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      backgroundColor: user.online ? "#34A853" : "#6b7280",
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Local user avatar when connected */}
      {isActive && localUser && (
        <div
          style={{
            width: 26,
            height: 26,
            borderRadius: "50%",
            backgroundColor: localUser.color,
            color: "#fff",
            fontSize: 11,
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            border: "2px solid #18181b",
          }}
          title={`${localUser.name} (you, ${localUser.permission})`}
        >
          {localUser.initials}
        </div>
      )}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Offline queue badge */}
      {status === "offline" && offlineQueueSize > 0 && (
        <div
          style={{
            padding: "2px 8px",
            backgroundColor: "#422006",
            color: "#FBBC04",
            fontSize: 11,
            borderRadius: 4,
            whiteSpace: "nowrap",
          }}
        >
          {offlineQueueSize} pending
        </div>
      )}

      {/* Share / Connect / Disconnect button */}
      <button
        onClick={() => {
          if (isActive) {
            handleDisconnect();
          } else {
            setShareDialog({ visible: !shareDialog.visible, tab: "create" });
          }
        }}
        style={{
          padding: "4px 14px",
          fontSize: 12,
          fontWeight: 600,
          borderRadius: 6,
          border: "none",
          backgroundColor: isActive ? "#3f3f46" : "var(--fs-accent)",
          color: isActive ? "#d4d4d8" : "var(--fs-accent-foreground)",
          cursor: "pointer",
          whiteSpace: "nowrap",
          transition: "background-color 0.15s",
        }}
        title={isActive ? "Stop collaboration" : "Start collaboration"}
      >
        {isActive ? "Stop Collab" : "Share"}
      </button>

      {/* Share dialog popover */}
      {shareDialog.visible && (
        <div
          ref={dialogRef}
          style={{
            position: "absolute",
            top: "100%",
            right: 12,
            marginTop: 4,
            width: 320,
            backgroundColor: "#27272a",
            border: "1px solid #3f3f46",
            borderRadius: 10,
            padding: 0,
            boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
            zIndex: 200,
            overflow: "hidden",
          }}
        >
          {/* Tab header */}
          <div style={{ display: "flex", borderBottom: "1px solid #3f3f46" }}>
            <button
              onClick={() => setShareDialog({ ...shareDialog, tab: "create" })}
              style={{
                flex: 1,
                padding: "10px 0",
                fontSize: 12,
                fontWeight: 600,
                border: "none",
                backgroundColor: shareDialog.tab === "create" ? "#3f3f46" : "transparent",
                color: shareDialog.tab === "create" ? "#e4e4e7" : "#71717a",
                cursor: "pointer",
              }}
            >
              Create Session
            </button>
            <button
              onClick={() => setShareDialog({ ...shareDialog, tab: "join" })}
              style={{
                flex: 1,
                padding: "10px 0",
                fontSize: 12,
                fontWeight: 600,
                border: "none",
                backgroundColor: shareDialog.tab === "join" ? "#3f3f46" : "transparent",
                color: shareDialog.tab === "join" ? "#e4e4e7" : "#71717a",
                cursor: "pointer",
              }}
            >
              Join Session
            </button>
          </div>

          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Name input (both tabs) */}
            <label style={{ fontSize: 11, color: "#71717a", fontWeight: 600 }}>
              YOUR NAME
              <input
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Enter your name"
                style={{
                  width: "100%",
                  marginTop: 4,
                  padding: "7px 10px",
                  fontSize: 13,
                  backgroundColor: "#18181b",
                  color: "#e4e4e7",
                  border: "1px solid #3f3f46",
                  borderRadius: 6,
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            </label>

            {shareDialog.tab === "join" && (
              <>
                {/* Room ID */}
                <label style={{ fontSize: 11, color: "#71717a", fontWeight: 600 }}>
                  SESSION ID
                  <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                    <input
                      value={roomInput}
                      onChange={(e) => setRoomInput(e.target.value)}
                      placeholder="Paste session ID"
                      style={{
                        flex: 1,
                        padding: "7px 10px",
                        fontSize: 13,
                        backgroundColor: "#18181b",
                        color: "#e4e4e7",
                        border: "1px solid #3f3f46",
                        borderRadius: 6,
                        outline: "none",
                      }}
                      onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                    />
                    <button
                      onClick={generateRoom}
                      style={{
                        padding: "7px 10px",
                        fontSize: 11,
                        borderRadius: 6,
                        border: "1px solid #3f3f46",
                        backgroundColor: "#18181b",
                        color: "#a1a1aa",
                        cursor: "pointer",
                      }}
                      title="Generate random ID"
                    >
                      New
                    </button>
                  </div>
                </label>

                {/* Permission level */}
                <label style={{ fontSize: 11, color: "#71717a", fontWeight: 600 }}>
                  PERMISSION LEVEL
                  <select
                    value={permissionInput}
                    onChange={(e) => setPermissionInput(e.target.value as PermissionLevel)}
                    style={{
                      width: "100%",
                      marginTop: 4,
                      padding: "7px 10px",
                      fontSize: 13,
                      backgroundColor: "#18181b",
                      color: "#e4e4e7",
                      border: "1px solid #3f3f46",
                      borderRadius: 6,
                      outline: "none",
                      boxSizing: "border-box",
                    }}
                  >
                    <option value="edit">Can Edit</option>
                    <option value="comment">Can Comment</option>
                    <option value="view">View Only</option>
                  </select>
                </label>
              </>
            )}

            {/* Action button */}
            <button
              onClick={shareDialog.tab === "create" ? handleCreate : handleJoin}
              disabled={shareDialog.tab === "join" && !roomInput.trim()}
              style={{
                padding: "9px 16px",
                fontSize: 13,
                fontWeight: 600,
                borderRadius: 6,
                border: "none",
                backgroundColor:
                  shareDialog.tab === "join" && !roomInput.trim() ? "#3f3f46" : "var(--fs-accent)",
                color:
                  shareDialog.tab === "join" && !roomInput.trim() ? "#d4d4d8" : "var(--fs-accent-foreground)",
                cursor:
                  shareDialog.tab === "join" && !roomInput.trim() ? "not-allowed" : "pointer",
                marginTop: 4,
                transition: "background-color 0.15s",
              }}
            >
              {shareDialog.tab === "create" ? "Start Collaboration" : "Join Session"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
