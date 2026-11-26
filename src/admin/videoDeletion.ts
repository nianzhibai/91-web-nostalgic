import * as api from "./api";
import { markVideoDeleted } from "../lib/videoDeletions";

export type VideoDeletionPreview = api.VideoDeletionPreview;

/** Deletes a video and hides it from every list cached in this document. */
export async function deleteVideo(id: string, options: api.DeleteVideoInput = {}) {
  const result = await api.deleteVideo(id, options);
  markVideoDeleted(id);
  return result;
}

function isDeletionScopeChangedError(error: unknown): boolean {
  return api.hasAPIErrorCode<api.VideoDeletionErrorCode>(error, "deletion_scope_changed", 409);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Source deletion always runs against a preview's revision. A video backed by
 * several distinct files additionally needs an explicit duplicates choice.
 */
function sourceDeletionOptions(
  preview: VideoDeletionPreview,
  includeDuplicates: boolean | undefined
): api.DeleteVideoInput {
  if (!preview.requiresConfirmation) {
    return { deleteSource: true, groupRevision: preview.groupRevision };
  }
  if (includeDuplicates === undefined) {
    throw new Error("该视频有多个源文件，需要先选择删除范围");
  }
  return { deleteSource: true, groupRevision: preview.groupRevision, includeDuplicates };
}

export type SourceDeletionOutcome =
  | { status: "deleted"; deletedSource: boolean }
  /** Several distinct source files: the administrator must choose a scope. */
  | { status: "choose"; preview: VideoDeletionPreview; scopeChanged: boolean }
  /** The files changed after confirmation and one file remains: confirm again. */
  | { status: "scope-changed" };

/**
 * Deletes a video together with its source files. Without a choice it first
 * previews the scope and stops when duplicates need a decision; with one it
 * deletes against that preview. When the scope changed in between, nothing is
 * deleted and the fresh state comes back for the administrator to confirm.
 */
export async function deleteVideoWithSources(
  id: string,
  choice?: { preview: VideoDeletionPreview; includeDuplicates: boolean }
): Promise<SourceDeletionOutcome> {
  const preview = choice?.preview ?? (await api.previewVideoDeletion(id));
  if (!choice && preview.requiresConfirmation) {
    return { status: "choose", preview, scopeChanged: false };
  }
  try {
    const result = await deleteVideo(id, sourceDeletionOptions(preview, choice?.includeDuplicates));
    return { status: "deleted", deletedSource: result.deletedSource };
  } catch (error) {
    if (!isDeletionScopeChangedError(error)) throw error;
    const fresh = await api.previewVideoDeletion(id);
    return fresh.requiresConfirmation
      ? { status: "choose", preview: fresh, scopeChanged: true }
      : { status: "scope-changed" };
  }
}

export function deletionScopeSummary(title: string, preview: VideoDeletionPreview): string {
  return `「${title}」关联了 ${preview.sources.length} 个独立源文件。仅删除当前文件会保留其余副本；删除全部重复文件会清理下列文件并继续拦截同内容入库。`;
}

export type BatchDeletionProgress = {
  completed: number;
  total: number;
};

export type SourceDeletionPlan = {
  previews: Map<string, VideoDeletionPreview>;
  /** Videos whose scope could not be read. They are skipped, never deleted blind. */
  unreadable: Map<string, string>;
};

/** Reads every video's source scope before a batch deletes any source file. */
export async function planSourceDeletions(
  ids: readonly string[],
  onProgress?: (progress: BatchDeletionProgress) => void
): Promise<SourceDeletionPlan> {
  const previews = new Map<string, VideoDeletionPreview>();
  const unreadable = new Map<string, string>();
  const total = ids.length;
  let completed = 0;
  if (total > 0) onProgress?.({ completed: 0, total });
  for (const id of ids) {
    try {
      previews.set(id, await api.previewVideoDeletion(id));
    } catch (error) {
      unreadable.set(id, `无法读取源文件范围：${errorMessage(error, "请求失败")}`);
    }
    completed++;
    onProgress?.({ completed, total });
  }
  return { previews, unreadable };
}

/** Videos in the plan that need the duplicates choice, in selection order. */
export function duplicateSourceEntries(plan: SourceDeletionPlan): Array<[string, VideoDeletionPreview]> {
  return [...plan.previews].filter(([, preview]) => preview.requiresConfirmation);
}

export type BatchDeletionFailure = { id: string; reason: string };

export type BatchDeletionResult = {
  deleted: Set<string>;
  deletedSources: number;
  failures: BatchDeletionFailure[];
};

/**
 * Deletes videos one at a time and collects why each failure happened, so one
 * bad video never stops the rest and none fails silently.
 */
export async function deleteVideos(
  ids: readonly string[],
  mode:
    | { deleteSource: false }
    | { deleteSource: true; plan: SourceDeletionPlan; includeDuplicates?: boolean },
  onProgress?: (progress: BatchDeletionProgress) => void
): Promise<BatchDeletionResult> {
  const deleted = new Set<string>();
  const failures: BatchDeletionFailure[] = [];
  let deletedSources = 0;
  const total = ids.length;
  let completed = 0;
  if (total > 0) onProgress?.({ completed: 0, total });
  for (const id of ids) {
    try {
      let options: api.DeleteVideoInput = { deleteSource: false };
      if (mode.deleteSource) {
        const preview = mode.plan.previews.get(id);
        if (!preview) {
          failures.push({ id, reason: mode.plan.unreadable.get(id) ?? "无法读取源文件范围" });
          continue;
        }
        options = sourceDeletionOptions(preview, mode.includeDuplicates);
      }
      const result = await deleteVideo(id, options);
      deleted.add(id);
      if (result.deletedSource) deletedSources++;
    } catch (error) {
      failures.push({
        id,
        reason: isDeletionScopeChangedError(error)
          ? "源文件范围已变化，未删除，请重新操作"
          : errorMessage(error, "删除失败"),
      });
    } finally {
      completed++;
      onProgress?.({ completed, total });
    }
  }
  return { deleted, deletedSources, failures };
}
