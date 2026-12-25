/**
 * CommentThreadPanel — Threaded discussion panel wired to commentThreadEngine.
 * Supports @mentions, reactions, resolve/reopen, assign, and reply.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  MessageSquare, X, Check, RotateCcw, Trash2, User,
  AtSign, SmilePlus, ChevronDown, ChevronUp, Clock, Send,
} from "../lib/icons";
import {
  getSheetThreads, createThread, addReply, resolveThread, reopenThread,
  deleteThread, toggleReaction, assignThread, findUsersByName,
  registerUser, type CommentThread, type CommentUser,
} from '../lib/commentThreadEngine';
import { useSheetStore } from '../store/sheetStore';
import { useAppStore } from '../store/appStore';

// ── Local user seed (single-user desktop app) ──────────────
const LOCAL_USER: CommentUser = {
  id: 'local-user-1',
  name: 'You',
  email: 'user@fluxsheets.app',
  avatarColor: '#16a06d',
};

const COMMON_REACTIONS = ['👍', '👎', '❤️', '🎉', '😮', '🤔'];

export function confirmThreadDelete(confirm: () => boolean): boolean {
  return confirm();
}

export function nextMentionSelection(key: string, selectedIndex: number, count: number): number {
  if (!count) return -1;
  if (key === 'ArrowDown') return (selectedIndex + 1) % count;
  if (key === 'ArrowUp') return (selectedIndex - 1 + count) % count;
  return selectedIndex;
}

export function mentionInputAria(expanded: boolean) {
  return { role: 'combobox' as const, ariaAutocomplete: 'list' as const, ariaExpanded: expanded };
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ts).toLocaleDateString();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderBody(body: string): string {
  // Escape HTML first to prevent XSS, then highlight @mentions
  const safe = escapeHtml(body);
  return safe.replace(/@(\w+(?:\.\w+)*)/g, '<span class="text-[var(--fs-accent)] font-medium">@$1</span>');
}

// ── MentionInput ───────────────────────────────────────────

interface MentionInputProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  placeholder: string;
  dark: boolean;
}

function MentionInput({ value, onChange, onSubmit, placeholder, dark }: MentionInputProps) {
  const [suggestions, setSuggestions] = useState<CommentUser[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState(0);
  const [selectedSuggestion, setSelectedSuggestion] = useState(-1);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    onChange(val);

    // Detect @mention typing
    const cursor = e.target.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const mentionMatch = beforeCursor.match(/@(\w*)$/);
    if (mentionMatch) {
      const query = mentionMatch[1];
      setMentionQuery(query);
      setMentionStart(cursor - query.length - 1);
      setSuggestions(findUsersByName(query, 5));
      setSelectedSuggestion(-1);
    } else {
      setMentionQuery(null);
      setSuggestions([]);
      setSelectedSuggestion(-1);
    }
  }, [onChange]);

  const insertMention = useCallback((user: CommentUser) => {
    const before = value.slice(0, mentionStart);
    const after = value.slice(mentionStart + (mentionQuery?.length ?? 0) + 1);
    const mention = `@${user.name.replace(/\s+/g, '.')} `;
    onChange(before + mention + after);
    setSuggestions([]);
    setSelectedSuggestion(-1);
    setMentionQuery(null);
  }, [value, mentionStart, mentionQuery, onChange]);

  const inputBg = dark ? 'bg-gray-700 border-gray-600 text-gray-100' : 'bg-white border-gray-300 text-gray-900';

  return (
    <div className="relative">
      <textarea
        role={mentionInputAria(suggestions.length > 0).role}
        aria-autocomplete={mentionInputAria(suggestions.length > 0).ariaAutocomplete}
        aria-expanded={mentionInputAria(suggestions.length > 0).ariaExpanded}
        aria-controls={suggestions.length > 0 ? 'mention-suggestions' : undefined}
        aria-activedescendant={selectedSuggestion >= 0 ? `mention-option-${suggestions[selectedSuggestion]?.id}` : undefined}
        value={value}
        onChange={handleChange}
        onKeyDown={(e) => {
          if (suggestions.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setSelectedSuggestion(index => nextMentionSelection(e.key, index, suggestions.length));
            return;
          }
          if (suggestions.length > 0 && e.key === 'Enter' && selectedSuggestion >= 0) {
            e.preventDefault();
            insertMention(suggestions[selectedSuggestion]);
            return;
          }
          if (e.key === 'Escape' && suggestions.length > 0) {
            setSuggestions([]);
            setMentionQuery(null);
            setSelectedSuggestion(-1);
            return;
          }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSubmit(); }
        }}
        placeholder={placeholder}
        rows={2}
        className={`w-full px-3 py-2 border rounded text-sm resize-none ${inputBg}`}
      />
      {suggestions.length > 0 && (
        <div id="mention-suggestions" role="listbox" className={`absolute z-20 w-full mt-1 border rounded shadow-lg overflow-hidden ${dark ? 'bg-gray-800 border-gray-600' : 'bg-white border-gray-200'}`}>
          {suggestions.map(u => (
            <button
              key={u.id}
              id={`mention-option-${u.id}`}
              role="option"
              aria-selected={selectedSuggestion === suggestions.indexOf(u)}
              onClick={() => insertMention(u)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left ${selectedSuggestion === suggestions.indexOf(u) ? 'bg-[var(--fs-accent-glow)]/30' : ''} ${dark ? 'hover:bg-gray-700' : 'hover:bg-gray-100'}`}
            >
              <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs" style={{ backgroundColor: u.avatarColor }}>
                {u.name[0]}
              </div>
              <span>{u.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── ThreadCard ─────────────────────────────────────────────

interface ThreadCardProps {
  thread: CommentThread;
  dark: boolean;
  onUpdate: () => void;
  selectedCell: string | null;
}

function ThreadCard({ thread, dark, onUpdate, selectedCell: _sc }: ThreadCardProps) {
  const [expanded, setExpanded] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [showReactions, setShowReactions] = useState<string | null>(null);

  const cardBg = dark ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200';
  const headerBg = dark ? 'bg-gray-750' : 'bg-gray-50';
  const textMuted = dark ? 'text-gray-400' : 'text-gray-500';

  const handleResolve = useCallback(() => {
    resolveThread(thread.id, LOCAL_USER.id);
    onUpdate();
  }, [thread.id, onUpdate]);

  const handleReopen = useCallback(() => {
    reopenThread(thread.id, LOCAL_USER.id);
    onUpdate();
  }, [thread.id, onUpdate]);

  const handleDelete = useCallback(() => {
    if (!confirmThreadDelete(() => window.confirm('Delete this comment thread? This cannot be undone.'))) return;
    deleteThread(thread.id);
    onUpdate();
  }, [thread.id, onUpdate]);

  const handleReply = useCallback(() => {
    if (!replyText.trim()) return;
    addReply(thread.id, LOCAL_USER, replyText.trim());
    setReplyText('');
    onUpdate();
  }, [thread.id, replyText, onUpdate]);

  const handleReaction = useCallback((commentId: string, emoji: string) => {
    toggleReaction(thread.id, commentId, emoji, LOCAL_USER.id);
    setShowReactions(null);
    onUpdate();
  }, [thread.id, onUpdate]);

  const visibleComments = thread.comments.filter(c => !c.deleted);
  const isResolved = thread.status === 'resolved';

  return (
    <div className={`border rounded mb-3 overflow-hidden ${cardBg} ${isResolved ? 'opacity-70' : ''}`}>
      {/* Thread header */}
      <div className={`flex items-center justify-between px-3 py-2 ${headerBg} border-b ${dark ? 'border-gray-700' : 'border-gray-200'}`}>
        <div className="flex items-center gap-2">
          <span className={`text-xs font-mono ${textMuted}`}>{thread.cellKey.split(',').map((v, i) => i === 0 ? `R${Number(v)+1}` : `C${Number(v)+1}`).join('')}</span>
          {isResolved && <span className="text-xs px-1.5 py-0.5 bg-green-600 text-white rounded-full">resolved</span>}
          {thread.priority !== 'none' && (
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${
              thread.priority === 'critical' ? 'bg-red-600 text-white' :
              thread.priority === 'high' ? 'bg-orange-500 text-white' :
              thread.priority === 'medium' ? 'bg-yellow-500 text-black' :
              'bg-gray-500 text-white'
            }`}>{thread.priority}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!isResolved ? (
            <button onClick={handleResolve} title="Resolve" className="p-1 hover:bg-green-100 rounded">
              <Check size={14} className="text-green-600" />
            </button>
          ) : (
            <button onClick={handleReopen} title="Reopen" className="p-1 hover:bg-[var(--fs-accent-glow)]/30 rounded">
              <RotateCcw size={14} className="text-[var(--fs-accent)]" />
            </button>
          )}
          <button onClick={handleDelete} title="Delete thread" className="p-1 hover:bg-red-100 rounded">
            <Trash2 size={14} className="text-red-500" />
          </button>
          <button onClick={() => setExpanded(v => !v)} className="p-1 rounded hover:bg-gray-200">
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {expanded && (
        <>
          {/* Comments */}
          <div className="px-3 py-2 space-y-3">
            {visibleComments.map((comment, idx) => (
              <div key={comment.id} className={`relative ${idx > 0 ? `pt-3 border-t ${dark ? 'border-gray-700' : 'border-gray-100'}` : ''}`}>
                <div className="flex items-start gap-2">
                  <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs shrink-0"
                    style={{ backgroundColor: comment.author.avatarColor }}>
                    {comment.author.name[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium text-sm">{comment.author.name}</span>
                      <div className={`flex items-center gap-1 text-xs ${textMuted}`}>
                        <Clock size={11} />
                        <span>{timeAgo(comment.createdAt)}</span>
                      </div>
                      {comment.editedAt && <span className={`text-xs ${textMuted}`}>(edited)</span>}
                    </div>
                    <p
                      className="text-sm leading-relaxed"
                      dangerouslySetInnerHTML={{ __html: renderBody(comment.body) }}
                    />

                    {/* Reactions display */}
                    {comment.reactions.size > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {[...comment.reactions.entries()].map(([emoji, users]) => (
                          <button
                            key={emoji}
                            onClick={() => handleReaction(comment.id, emoji)}
                            className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border ${
                              users.has(LOCAL_USER.id)
                                ? 'bg-[var(--fs-accent-glow)]/30 border-[var(--fs-accent)] text-[var(--fs-accent)]'
                                : dark ? 'bg-gray-700 border-gray-600' : 'bg-gray-100 border-gray-200'
                            }`}
                          >
                            {emoji} <span>{users.size}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Reaction picker */}
                    <div className="flex items-center gap-1 mt-1.5">
                      <button
                        onClick={() => setShowReactions(showReactions === comment.id ? null : comment.id)}
                        className={`p-1 rounded hover:bg-gray-200 ${textMuted}`}
                        title="Add reaction"
                      >
                        <SmilePlus size={13} />
                      </button>
                      {showReactions === comment.id && (
                        <div className={`flex gap-1 p-1 border rounded shadow-sm ${dark ? 'bg-gray-700 border-gray-600' : 'bg-white border-gray-200'}`}>
                          {COMMON_REACTIONS.map(emoji => (
                            <button key={emoji} onClick={() => handleReaction(comment.id, emoji)}
                              className="text-base hover:scale-125 transition-transform">
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Reply box */}
          {!isResolved && (
            <div className={`px-3 pb-3 pt-1 border-t ${dark ? 'border-gray-700' : 'border-gray-100'}`}>
              <MentionInput
                value={replyText}
                onChange={setReplyText}
                onSubmit={handleReply}
                placeholder="Reply... (Ctrl+Enter to send)"
                dark={dark}
              />
              <div className="flex justify-end mt-1.5">
                <button
                  onClick={handleReply}
                  disabled={!replyText.trim()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded text-sm hover:bg-[var(--fs-accent-hover)] disabled:opacity-40"
                >
                  <Send size={13} /> Reply
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Main Panel ─────────────────────────────────────────────

export function CommentThreadPanel({ onClose }: { onClose: () => void }) {
  const theme = useAppStore(s => s.settings.theme);
  const dark = theme === 'dark';

  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const selection = useSheetStore(s => s.selection);
  const setActive = useSheetStore(s => s.setActive);

  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [newText, setNewText] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const [filterCell, setFilterCell] = useState(false);
  const refreshKey = useRef(0);

  // Seed local user
  useEffect(() => { registerUser(LOCAL_USER); }, []);

  const selectedCellKey = `${selection.active.row},${selection.active.col}`;

  const refresh = useCallback(() => {
    refreshKey.current++;
    setThreads(getSheetThreads(activeSheetId));
  }, [activeSheetId]);

  useEffect(() => { refresh(); }, [refresh]);

  const handleNewThread = useCallback(() => {
    if (!newText.trim()) return;
    createThread(activeSheetId, selectedCellKey, LOCAL_USER, newText.trim());
    setNewText('');
    refresh();
  }, [activeSheetId, selectedCellKey, newText, refresh]);

  const displayThreads = threads.filter(t => {
    if (!showResolved && t.status === 'resolved') return false;
    if (filterCell && t.cellKey !== selectedCellKey) return false;
    return true;
  });

  const panelBg = dark ? 'bg-gray-900 text-gray-100' : 'bg-white text-gray-900';
  const border = dark ? 'border-gray-700' : 'border-gray-200';
  const inputBg = dark ? 'bg-gray-700 border-gray-600 text-gray-100' : 'bg-white border-gray-300 text-gray-900';
  const mutedText = dark ? 'text-gray-400' : 'text-gray-500';

  return (
    <div role="complementary" aria-label="Comments" className={`w-80 flex flex-col h-full border-l ${panelBg} ${border}`}>
      {/* Header */}
      <div className={`flex items-center justify-between px-4 py-3 border-b ${border}`}>
        <div className="flex items-center gap-2">
          <MessageSquare size={18} className="text-[var(--fs-accent)]" />
          <span className="font-semibold">Comments</span>
          {threads.filter(t => t.status !== 'resolved').length > 0 && (
            <span className="text-xs bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] px-1.5 py-0.5 rounded-full">
              {threads.filter(t => t.status !== 'resolved').length}
            </span>
          )}
        </div>
        <button onClick={onClose} aria-label="Close" className="p-1 hover:bg-gray-600 rounded">
          <X size={16} />
        </button>
      </div>

      {/* Controls */}
      <div className={`px-3 py-2 border-b ${border} flex flex-wrap gap-3 text-xs ${mutedText}`}>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} className="rounded" />
          Show resolved
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={filterCell} onChange={e => setFilterCell(e.target.checked)} className="rounded" />
          <AtSign size={11} /> Cell only
        </label>
      </div>

      {/* New thread composer */}
      <div className={`px-3 py-3 border-b ${border}`}>
        <div className={`text-xs mb-1.5 ${mutedText}`}>
          Cell <span className="font-mono text-[var(--fs-accent)]">{selectedCellKey.split(',').map((v,i) => i===0?`R${Number(v)+1}`:`C${Number(v)+1}`).join('')}</span>
          <button
            onClick={() => {
              const [row, col] = selectedCellKey.split(',').map(Number);
              setActive(row, col);
            }}
            className="ml-1 underline text-[var(--fs-accent)] hover:text-[var(--fs-accent-hover)]"
          >
            Go
          </button>
        </div>
        <MentionInput
          value={newText}
          onChange={setNewText}
          onSubmit={handleNewThread}
          placeholder="Start a thread on this cell... (Ctrl+Enter)"
          dark={dark}
        />
        <div className="flex justify-end mt-1.5">
          <button
            onClick={handleNewThread}
            disabled={!newText.trim()}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded text-sm hover:bg-[var(--fs-accent-hover)] disabled:opacity-40"
          >
            <Send size={13} /> Post
          </button>
        </div>
      </div>

      {/* Thread list */}
      <div className="flex-1 overflow-y-auto p-3">
        {displayThreads.length === 0 ? (
          <div className={`text-center py-12 ${mutedText}`}>
            <MessageSquare size={40} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">No threads yet</p>
            {!showResolved && threads.some(t => t.status === 'resolved') && (
              <button onClick={() => setShowResolved(true)} className="mt-2 text-xs text-[var(--fs-accent)] underline">
                Show {threads.filter(t => t.status === 'resolved').length} resolved
              </button>
            )}
          </div>
        ) : (
          displayThreads.map(t => (
            <ThreadCard
              key={`${t.id}-${t.lastActivityAt}`}
              thread={t}
              dark={dark}
              onUpdate={refresh}
              selectedCell={selectedCellKey}
            />
          ))
        )}
      </div>

      {/* Footer stats */}
      {threads.length > 0 && (
        <div className={`px-3 py-2 border-t ${border} text-xs ${mutedText} flex gap-3`}>
          <div className="flex items-center gap-1">
            <User size={11} />
            <span>{threads.reduce((a, t) => a + t.comments.filter(c => !c.deleted).length, 0)} comments</span>
          </div>
          <div className="flex items-center gap-1">
            <Check size={11} className="text-green-500" />
            <span>{threads.filter(t => t.status === 'resolved').length} resolved</span>
          </div>
        </div>
      )}
    </div>
  );
}
