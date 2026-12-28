/**
 * CollaborationEngine -- Real-time multi-user spreadsheet editing.
 *
 * Class-based engine with:
 * - Mock WebSocket for local simulation (no server needed)
 * - Operational Transformation (OT) for concurrent cell edits
 * - User presence with cursor positions and active cells
 * - Colored user cursors and cell highlights
 * - Change broadcasting to all peers
 * - Conflict resolution: last-write-wins with OT
 * - Session management: create/join/leave, session ID generation
 * - Offline mode: queue changes when disconnected, sync on reconnect
 *
 * Designed for future backend integration via real WebSocket.
 */

// ── Types ──

export type PermissionLevel = "owner" | "edit" | "comment" | "view";

export type ConnectionStatus = "connected" | "disconnected" | "offline" | "connecting";

export interface CollabUser {
  id: string;
  name: string;
  color: string;
  initials: string;
  cursor: { row: number; col: number } | null;
  selection: { sr: number; sc: number; er: number; ec: number } | null;
  activeSheetId: string | null;
  permission: PermissionLevel;
  lastActive: number;
  online: boolean;
}

export interface CellOperation {
  id: string;
  type: "set-cell";
  userId: string;
  sheetId: string;
  cellRef: string; // "row,col"
  value: string;
  previousValue: string | null;
  timestamp: number;
  version: number;
}

export interface StructuralOperation {
  id: string;
  type: "insert-row" | "delete-row" | "insert-col" | "delete-col" | "set-style" | "merge" | "unmerge";
  userId: string;
  sheetId: string;
  data: Record<string, unknown>;
  timestamp: number;
  version: number;
}

export type Operation = CellOperation | StructuralOperation;

export interface CollabSession {
  id: string;
  name: string;
  createdAt: number;
  createdBy: string;
  users: Map<string, CollabUser>;
  operations: Operation[];
  version: number;
}

export interface PresenceInfo {
  users: CollabUser[];
  localUserId: string | null;
}

export interface CollabChange {
  cellRef: string;
  sheetId: string;
  value: string;
  userId: string;
  userName: string;
  userColor: string;
  timestamp: number;
}

type RemoteChangeCallback = (change: CollabChange) => void;
type PresenceChangeCallback = (presence: PresenceInfo) => void;
type StatusChangeCallback = (status: ConnectionStatus) => void;

// ── Constants ──

const CURSOR_COLORS = [
  "#4285F4", // blue
  "#EA4335", // red
  "#34A853", // green
  "#FBBC04", // yellow
  "#FF6D01", // orange
  "#46BDC6", // teal
  "#7B1FA2", // purple
  "#E91E63", // pink
  "#00ACC1", // cyan
  "#8D6E63", // brown
  "#9E9D24", // lime
  "#5C6BC0", // indigo
];

function generateId(prefix: string): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  for (let i = 0; i < 8; i++) id += chars[bytes[i] % chars.length];
  return `${prefix}_${id}_${Date.now().toString(36)}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

// ── Mock WebSocket ──

type MockMessageHandler = (data: Record<string, unknown>) => void;

class MockWebSocket {
  private handlers = new Map<string, MockMessageHandler[]>();
  private _connected = false;
  private _latencyMs: number;

  constructor(latencyMs = 50) {
    this._latencyMs = latencyMs;
  }

  get connected(): boolean {
    return this._connected;
  }

  connect(): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(() => {
        this._connected = true;
        this.emit("open", {});
        resolve();
      }, this._latencyMs);
    });
  }

  disconnect(): void {
    this._connected = false;
    this.emit("close", {});
  }

  on(event: string, handler: MockMessageHandler): void {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event)!.push(handler);
  }

  off(event: string, handler: MockMessageHandler): void {
    const list = this.handlers.get(event);
    if (list) {
      const idx = list.indexOf(handler);
      if (idx >= 0) list.splice(idx, 1);
    }
  }

  emit(event: string, data: Record<string, unknown>): void {
    const list = this.handlers.get(event);
    if (list) {
      for (const handler of list) {
        handler(data);
      }
    }
  }

  /** Simulate receiving a message from "server" with latency */
  simulateRemoteMessage(event: string, data: Record<string, unknown>): void {
    setTimeout(() => {
      if (this._connected) {
        this.emit(event, data);
      }
    }, this._latencyMs);
  }

  send(event: string, data: Record<string, unknown>): void {
    if (!this._connected) return;
    // In mock mode, echo back with simulated acknowledgment
    this.simulateRemoteMessage(`${event}:ack`, { ...data, acknowledged: true });
  }
}

// ── Operational Transformation ──

function transformOperation(incoming: CellOperation, against: CellOperation): CellOperation {
  // If operations target different cells, no transformation needed
  if (incoming.cellRef !== against.cellRef || incoming.sheetId !== against.sheetId) {
    return incoming;
  }

  // Same cell conflict -- last-write-wins by timestamp, but adjust version
  if (incoming.timestamp >= against.timestamp) {
    // Incoming wins, keep it but update version
    return { ...incoming, version: Math.max(incoming.version, against.version) + 1 };
  }

  // Against wins -- incoming is superseded, but we still return it with a note
  // that the "against" value should be kept. The caller handles this.
  return {
    ...incoming,
    version: Math.max(incoming.version, against.version) + 1,
    // Keep the "against" value since it's newer
    value: against.value,
    previousValue: incoming.value,
  };
}

// ── CollaborationEngine ──

export class CollaborationEngine {
  private session: CollabSession | null = null;
  private localUser: CollabUser | null = null;
  private ws: MockWebSocket;
  private status: ConnectionStatus = "disconnected";
  private offlineQueue: Operation[] = [];
  private pendingOps: Operation[] = []; // sent but not yet acknowledged
  private colorIndex = 0;

  private remoteChangeCallbacks: RemoteChangeCallback[] = [];
  private presenceChangeCallbacks: PresenceChangeCallback[] = [];
  private statusChangeCallbacks: StatusChangeCallback[] = [];

  constructor() {
    this.ws = new MockWebSocket(50);
    this.setupWebSocketHandlers();
  }

  // ── Session Management ──

  createSession(userName?: string): string {
    const sessionId = generateId("ses");
    const userId = generateId("usr");
    const name = userName ?? `User ${crypto.getRandomValues(new Uint16Array(1))[0] % 1000}`;

    this.localUser = {
      id: userId,
      name,
      color: this.nextColor(),
      initials: getInitials(name),
      cursor: null,
      selection: null,
      activeSheetId: null,
      permission: "owner",
      lastActive: Date.now(),
      online: true,
    };

    this.session = {
      id: sessionId,
      name: `Session ${sessionId.slice(4, 12)}`,
      createdAt: Date.now(),
      createdBy: userId,
      users: new Map([[userId, this.localUser]]),
      operations: [],
      version: 0,
    };

    this.connectWebSocket();
    return sessionId;
  }

  joinSession(sessionId: string, userName?: string, permission: PermissionLevel = "edit"): boolean {
    if (!sessionId) return false;

    const userId = generateId("usr");
    const name = userName ?? `User ${crypto.getRandomValues(new Uint16Array(1))[0] % 1000}`;

    this.localUser = {
      id: userId,
      name,
      color: this.nextColor(),
      initials: getInitials(name),
      cursor: null,
      selection: null,
      activeSheetId: null,
      permission,
      lastActive: Date.now(),
      online: true,
    };

    // If session doesn't exist (mock mode), create it
    if (!this.session || this.session.id !== sessionId) {
      this.session = {
        id: sessionId,
        name: `Session ${sessionId.slice(0, 8)}`,
        createdAt: Date.now(),
        createdBy: userId,
        users: new Map(),
        operations: [],
        version: 0,
      };
    }

    this.session.users.set(userId, this.localUser);
    this.connectWebSocket();
    this.notifyPresence();
    return true;
  }

  leaveSession(): void {
    if (this.session && this.localUser) {
      this.session.users.delete(this.localUser.id);
      this.ws.send("user-leave", { userId: this.localUser.id, sessionId: this.session.id });
    }

    this.ws.disconnect();
    this.session = null;
    this.localUser = null;
    this.offlineQueue = [];
    this.pendingOps = [];
    this.setStatus("disconnected");
    this.notifyPresence();
  }

  getSessionId(): string | null {
    return this.session?.id ?? null;
  }

  // ── Change Broadcasting ──

  broadcastChange(cellRef: string, value: string, sheetId?: string): void {
    if (!this.session || !this.localUser) return;
    if (this.localUser.permission === "view") return;

    const op: CellOperation = {
      id: generateId("op"),
      type: "set-cell",
      userId: this.localUser.id,
      sheetId: sheetId ?? this.localUser.activeSheetId ?? "default",
      cellRef,
      value,
      previousValue: null,
      timestamp: Date.now(),
      version: ++this.session.version,
    };

    if (this.status === "connected") {
      // Apply OT against any pending operations
      let transformed = op;
      for (const pending of this.pendingOps) {
        if (pending.type === "set-cell") {
          transformed = transformOperation(transformed, pending);
        }
      }

      this.session.operations.push(transformed);
      this.pendingOps.push(transformed);
      this.ws.send("operation", { operation: transformed });

      // Broadcast to callbacks (simulating remote peers receiving this)
      const change: CollabChange = {
        cellRef,
        sheetId: op.sheetId,
        value,
        userId: this.localUser.id,
        userName: this.localUser.name,
        userColor: this.localUser.color,
        timestamp: op.timestamp,
      };

      // In mock mode, simulate the server acknowledging and broadcasting
      this.ws.simulateRemoteMessage("operation:broadcast", {
        operation: transformed,
        change,
      });
    } else {
      // Offline -- queue for later
      this.offlineQueue.push(op);
    }
  }

  // ── Remote Change Handling ──

  onRemoteChange(callback: RemoteChangeCallback): () => void {
    this.remoteChangeCallbacks.push(callback);
    return () => {
      this.remoteChangeCallbacks = this.remoteChangeCallbacks.filter((cb) => cb !== callback);
    };
  }

  onPresenceChange(callback: PresenceChangeCallback): () => void {
    this.presenceChangeCallbacks.push(callback);
    return () => {
      this.presenceChangeCallbacks = this.presenceChangeCallbacks.filter((cb) => cb !== callback);
    };
  }

  onStatusChange(callback: StatusChangeCallback): () => void {
    this.statusChangeCallbacks.push(callback);
    return () => {
      this.statusChangeCallbacks = this.statusChangeCallbacks.filter((cb) => cb !== callback);
    };
  }

  // ── Presence ──

  getPresence(): PresenceInfo {
    if (!this.session) {
      return { users: [], localUserId: null };
    }
    return {
      users: [...this.session.users.values()],
      localUserId: this.localUser?.id ?? null,
    };
  }

  setLocalCursor(cellRef: string, sheetId?: string): void {
    if (!this.localUser) return;
    const parts = cellRef.split(",");
    if (parts.length === 2) {
      this.localUser.cursor = { row: parseInt(parts[0], 10), col: parseInt(parts[1], 10) };
    }
    if (sheetId) {
      this.localUser.activeSheetId = sheetId;
    }
    this.localUser.lastActive = Date.now();
    this.ws.send("cursor-update", {
      userId: this.localUser.id,
      cursor: this.localUser.cursor,
      sheetId: this.localUser.activeSheetId,
    });
    this.notifyPresence();
  }

  setLocalSelection(sr: number, sc: number, er: number, ec: number): void {
    if (!this.localUser) return;
    this.localUser.selection = { sr, sc, er, ec };
    this.localUser.lastActive = Date.now();
    this.ws.send("selection-update", {
      userId: this.localUser.id,
      selection: this.localUser.selection,
    });
    this.notifyPresence();
  }

  setLocalName(name: string): void {
    if (!this.localUser) return;
    this.localUser.name = name;
    this.localUser.initials = getInitials(name);
    this.notifyPresence();
  }

  getLocalUser(): CollabUser | null {
    return this.localUser;
  }

  getConnectionStatus(): ConnectionStatus {
    return this.status;
  }

  getOfflineQueueSize(): number {
    return this.offlineQueue.length;
  }

  getOperationHistory(): Operation[] {
    return this.session?.operations ?? [];
  }

  // ── Offline Mode ──

  goOffline(): void {
    this.ws.disconnect();
    this.setStatus("offline");
  }

  goOnline(): void {
    this.setStatus("connecting");
    this.connectWebSocket().then(() => {
      this.syncOfflineQueue();
    });
  }

  // ── User Permission Management ──

  setUserPermission(userId: string, permission: PermissionLevel): boolean {
    if (!this.session || !this.localUser) return false;
    if (this.localUser.permission !== "owner") return false;

    const user = this.session.users.get(userId);
    if (!user) return false;
    user.permission = permission;
    this.notifyPresence();
    return true;
  }

  removeUser(userId: string): boolean {
    if (!this.session || !this.localUser) return false;
    if (this.localUser.permission !== "owner") return false;
    if (userId === this.localUser.id) return false;

    this.session.users.delete(userId);
    this.notifyPresence();
    return true;
  }

  // ── Cleanup ──

  destroy(): void {
    this.leaveSession();
    this.remoteChangeCallbacks = [];
    this.presenceChangeCallbacks = [];
    this.statusChangeCallbacks = [];
  }

  // ── Private Methods ──

  private async connectWebSocket(): Promise<void> {
    this.setStatus("connecting");
    try {
      await this.ws.connect();
      this.setStatus("connected");
    } catch {
      this.setStatus("disconnected");
    }
  }

  private setupWebSocketHandlers(): void {
    this.ws.on("open", () => {
      this.setStatus("connected");
    });

    this.ws.on("close", () => {
      if (this.status !== "offline") {
        this.setStatus("disconnected");
      }
    });

    this.ws.on("operation:broadcast", (data) => {
      const change = data.change as CollabChange | undefined;
      if (change && change.userId !== this.localUser?.id) {
        for (const cb of this.remoteChangeCallbacks) {
          cb(change);
        }
      }
    });

    this.ws.on("operation:ack", (data) => {
      const opId = (data as { id?: string }).id;
      if (opId) {
        this.pendingOps = this.pendingOps.filter((op) => op.id !== opId);
      }
    });

    this.ws.on("cursor-update:ack", () => {
      // Acknowledged -- no action needed
    });

    this.ws.on("user-join", (data) => {
      const user = data as unknown as CollabUser;
      if (this.session && user.id !== this.localUser?.id) {
        this.session.users.set(user.id, user);
        this.notifyPresence();
      }
    });

    this.ws.on("user-leave", (data) => {
      const userId = (data as { userId?: string }).userId;
      if (this.session && userId && userId !== this.localUser?.id) {
        this.session.users.delete(userId);
        this.notifyPresence();
      }
    });
  }

  private syncOfflineQueue(): void {
    if (this.offlineQueue.length === 0) return;
    if (this.status !== "connected" || !this.session) return;

    // Apply OT to queued operations against server state
    const toSync = [...this.offlineQueue];
    this.offlineQueue = [];

    for (const op of toSync) {
      // Transform against all operations that happened while we were offline
      if (op.type === "set-cell") {
        let transformed = op;
        for (const serverOp of this.session.operations) {
          if (serverOp.type === "set-cell" && serverOp.timestamp > op.timestamp) {
            transformed = transformOperation(transformed, serverOp);
          }
        }
        this.session.operations.push(transformed);
        this.ws.send("operation", { operation: transformed });
      } else {
        this.session.operations.push(op);
        this.ws.send("operation", { operation: op });
      }
    }
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    for (const cb of this.statusChangeCallbacks) {
      cb(status);
    }
  }

  private notifyPresence(): void {
    const presence = this.getPresence();
    for (const cb of this.presenceChangeCallbacks) {
      cb(presence);
    }
  }

  private nextColor(): string {
    const color = CURSOR_COLORS[this.colorIndex % CURSOR_COLORS.length];
    this.colorIndex++;
    return color;
  }
}

// ── Singleton Instance ──

let _engine: CollaborationEngine | null = null;

export function getCollaborationEngine(): CollaborationEngine {
  if (!_engine) {
    _engine = new CollaborationEngine();
  }
  return _engine;
}

export function resetCollaborationEngine(): void {
  if (_engine) {
    _engine.destroy();
    _engine = null;
  }
}
