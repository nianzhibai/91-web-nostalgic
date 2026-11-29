import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, Plus, Search, Tag, X } from "lucide-react";
import { useDocumentScrollLock } from "@/lib/useDocumentScrollLock";
import { useNativeBackHandler } from "@/lib/useNativeBack";
import type { TagItem, VideoDetail } from "@/types";
import "@/styles/video-detail-dialogs.css";

type Props = {
  video: VideoDetail;
  availableTags?: TagItem[];
  availableTagsLoading?: boolean;
  availableTagsError?: string;
  onOpenTagEditor?: () => void;
  onRetryAvailableTags?: () => void;
  onCreateTag?: (label: string) => Promise<string>;
  tagSaving?: boolean;
  onTagsChange?: (tags: string[]) => Promise<void>;
};

function normalizeTagLabel(label: string) {
  return label.trim().toLowerCase();
}

function hasTagLabel(labels: readonly string[], target: string) {
  const normalizedTarget = normalizeTagLabel(target);
  return labels.some((label) => normalizeTagLabel(label) === normalizedTarget);
}

function toggleTagLabel(labels: readonly string[], target: string) {
  const normalizedTarget = normalizeTagLabel(target);
  return hasTagLabel(labels, target)
    ? labels.filter((label) => normalizeTagLabel(label) !== normalizedTarget)
    : [...labels, target];
}

/** 视频标签卡，管理员可通过弹窗编辑标签。 */
export function VideoInfoPanel({
  video,
  availableTags = [],
  availableTagsLoading = false,
  availableTagsError = "",
  onOpenTagEditor,
  onRetryAvailableTags,
  onCreateTag,
  tagSaving = false,
  onTagsChange,
}: Props) {
  const [editingTags, setEditingTags] = useState(false);
  const [draftTags, setDraftTags] = useState<string[]>(video.tags ?? []);
  const [tagQuery, setTagQuery] = useState("");
  const [creatingTag, setCreatingTag] = useState(false);
  const [createdInSession, setCreatedInSession] = useState<string[]>([]);
  const [tagError, setTagError] = useState("");
  const tagEditorTitleId = useId();
  const tagEditorRef = useRef<HTMLDivElement | null>(null);
  const busy = tagSaving || creatingTag;

  useDocumentScrollLock(editingTags);
  useNativeBackHandler(editingTags, () => {
    if (!busy) closeTagEditor();
  });

  const tags = video.tags ?? [];

  const sortedAvailable = useMemo(() => {
    const createdRank = new Map(
      createdInSession.map((label, index) => [normalizeTagLabel(label), index])
    );
    return [...availableTags].sort((a, b) => {
      const ar = createdRank.get(normalizeTagLabel(a.label));
      const br = createdRank.get(normalizeTagLabel(b.label));
      if (ar !== undefined || br !== undefined) {
        if (ar === undefined) return 1;
        if (br === undefined) return -1;
        return ar - br;
      }
      const ac = a.count ?? 0;
      const bc = b.count ?? 0;
      if (bc !== ac) return bc - ac;
      return a.label.localeCompare(b.label, "zh-Hans-CN");
    });
  }, [availableTags, createdInSession]);

  const cleanQuery = tagQuery.trim();
  const normalizedQuery = normalizeTagLabel(cleanQuery);
  const exactMatchExists =
    normalizedQuery !== "" &&
    availableTags.some((tag) => normalizeTagLabel(tag.label) === normalizedQuery);
  const canCreateTag =
    Boolean(onCreateTag) &&
    cleanQuery !== "" &&
    !exactMatchExists &&
    !availableTagsLoading;
  const filteredAvailable = useMemo(() => {
    if (!normalizedQuery) return sortedAvailable;
    return sortedAvailable.filter((tag) =>
      tag.label.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery, sortedAvailable]);

  useEffect(() => {
    if (!editingTags) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || busy) return;
      e.preventDefault();
      closeTagEditor();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [editingTags, busy]);

  // Move focus into the dialog when it opens, or back into it when a busy
  // phase disabled the focused control. Focus that is still inside stays put.
  useEffect(() => {
    if (!editingTags || busy) return;

    const focusTimer = window.setTimeout(() => {
      const dialog = tagEditorRef.current;
      if (!dialog || dialog.contains(document.activeElement)) return;
      const firstButton = dialog.querySelector<HTMLButtonElement>(
        "button:not(:disabled)"
      );
      (firstButton ?? dialog).focus();
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [editingTags, busy]);

  function openTagEditor() {
    setDraftTags(tags);
    setTagQuery("");
    setCreatedInSession([]);
    setTagError("");
    setEditingTags(true);
    onOpenTagEditor?.();
  }

  function closeTagEditor() {
    setEditingTags(false);
    setTagQuery("");
    setCreatedInSession([]);
    setTagError("");
  }

  async function handleCreateTag() {
    if (!onCreateTag || !canCreateTag || busy) return;
    setCreatingTag(true);
    setTagError("");
    try {
      const createdLabel = await onCreateTag(cleanQuery);
      setCreatedInSession((prev) =>
        hasTagLabel(prev, createdLabel) ? prev : [createdLabel, ...prev]
      );
      setDraftTags((prev) =>
        hasTagLabel(prev, createdLabel) ? prev : [...prev, createdLabel]
      );
      setTagQuery("");
    } catch (e) {
      setTagError(e instanceof Error ? e.message : "新建标签失败");
    } finally {
      setCreatingTag(false);
    }
  }

  async function saveTags() {
    if (!onTagsChange || busy) return;
    setTagError("");
    try {
      await onTagsChange(draftTags);
      setEditingTags(false);
      setTagQuery("");
      setCreatedInSession([]);
    } catch (e) {
      setTagError(e instanceof Error ? e.message : "保存标签失败");
    }
  }

  const tagEditor = editingTags
    ? createPortal(
        <div className="vd-tag-editor-modal" role="presentation">
          <div
            ref={tagEditorRef}
            className="vd-tag-editor"
            role="dialog"
            aria-modal="true"
            aria-labelledby={tagEditorTitleId}
            tabIndex={-1}
          >
            <header className="vd-tag-editor__head">
              <span id={tagEditorTitleId}>选择适用的标签</span>
              <button
                type="button"
                className="vd-tag-editor__close"
                onClick={closeTagEditor}
                disabled={busy}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </header>

            <div className="vd-tag-editor__search">
              <div className="vd-tag-editor__search-box">
                <Search
                  size={14}
                  className="vd-tag-editor__search-icon"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  className="vd-tag-editor__search-input"
                  value={tagQuery}
                  onChange={(e) => {
                    setTagQuery(e.target.value);
                    if (tagError) setTagError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && canCreateTag && !busy) {
                      e.preventDefault();
                      void handleCreateTag();
                    }
                  }}
                  placeholder={onCreateTag ? "搜索或新建标签" : "搜索标签"}
                  aria-label={onCreateTag ? "搜索或新建标签" : "搜索标签"}
                  // Read-only while creating keeps focus for consecutive entries.
                  readOnly={creatingTag}
                  disabled={tagSaving}
                />
                {tagQuery && (
                  <button
                    type="button"
                    className="vd-tag-editor__search-clear"
                    onClick={() => setTagQuery("")}
                    disabled={busy}
                    aria-label="清空搜索"
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
              {canCreateTag && (
                <button
                  type="button"
                  className="vd-tag-editor__create"
                  onClick={() => void handleCreateTag()}
                  disabled={busy}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>{creatingTag ? "新建中..." : "新建"}</span>
                </button>
              )}
            </div>

            <div className="vd-tag-editor__grid">
              {availableTagsLoading ? (
                <div className="vd-tag-editor__empty" role="status">
                  正在加载标签…
                </div>
              ) : availableTagsError ? (
                <div className="vd-tag-editor__empty" role="alert">
                  <span>{availableTagsError}</span>
                  {onRetryAvailableTags && (
                    <button
                      type="button"
                      className="vd-tag-editor__retry"
                      onClick={onRetryAvailableTags}
                    >
                      重新加载
                    </button>
                  )}
                </div>
              ) : filteredAvailable.length === 0 ? (
                <div className="vd-tag-editor__empty">
                  {cleanQuery
                    ? canCreateTag
                      ? "未找到匹配标签，可新建对应标签"
                      : "未找到匹配标签"
                    : "暂无可用标签"}
                </div>
              ) : (
                filteredAvailable.map((tag) => {
                  const checked = hasTagLabel(draftTags, tag.label);
                  return (
                    <button
                      type="button"
                      key={tag.id}
                      className={`vd-tag-editor__chip${
                        checked ? " is-active" : ""
                      }`}
                      onClick={() =>
                        setDraftTags((prev) => toggleTagLabel(prev, tag.label))
                      }
                      disabled={busy}
                      aria-pressed={checked}
                    >
                      <span>{tag.label}</span>
                    </button>
                  );
                })
              )}
            </div>

            {tagError && <div className="vd-tag-editor__error">{tagError}</div>}

            <div className="vd-tag-editor__actions">
              <button
                type="button"
                className="vd-tag-editor__btn"
                onClick={closeTagEditor}
                disabled={busy}
              >
                取消
              </button>
              <button
                type="button"
                className="vd-tag-editor__btn is-primary"
                onClick={saveTags}
                disabled={
                  busy || availableTagsLoading || !!availableTagsError
                }
              >
                {tagSaving ? "保存中..." : "保存"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <section className="vd-info" aria-label="视频信息">
      <div className="vd-info__tags">
        <div className="vd-info__section-head">
          <span className="vd-info__section-title">
            <Tag size={15} strokeWidth={2} aria-hidden="true" />
            标签
          </span>
          {onTagsChange && (
            <button
              type="button"
              className="vd-info__tags-edit"
              onClick={openTagEditor}
              aria-label="编辑标签"
            >
              <Pencil size={13} />
              <span>编辑</span>
            </button>
          )}
        </div>
        <div className="vd-info__tags-list">
          {tags.length === 0 ? (
            <span className="vd-info__tags-empty">暂无标签</span>
          ) : (
            tags.map((t) => (
              <span key={t} className="vd-tag">
                {t}
              </span>
            ))
          )}
        </div>
      </div>

      {tagEditor}
    </section>
  );
}
