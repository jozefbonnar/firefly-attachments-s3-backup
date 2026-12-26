import type { Attachment, IndexEntry, UploadDecision } from "./types";

const sameHash = (left: string | null | undefined, right: string | null | undefined): boolean => {
  if (!left || !right) return false;
  return left.toLowerCase() === right.toLowerCase();
};

/**
 * Decide whether an attachment must be downloaded and uploaded again.
 * Unchanged means the previous index entry matches md5 (or size + updated_at)
 * and the object key is still the one we would write today.
 */
export const decideUpload = (
  attachment: Attachment,
  previous: IndexEntry | undefined,
  currentKey: string,
  objectExists: boolean,
): UploadDecision => {
  if (!previous) {
    return { upload: true, reason: "missing" };
  }
  if (previous.key !== currentKey) {
    return { upload: true, reason: "relocated" };
  }
  if (!objectExists) {
    return { upload: true, reason: "object-missing" };
  }

  if (attachment.md5 && previous.md5) {
    if (!sameHash(attachment.md5, previous.md5) || attachment.size !== previous.size) {
      return { upload: true, reason: "changed" };
    }
    return { upload: false, reason: "unchanged" };
  }

  if (attachment.size !== previous.size || attachment.updated_at !== previous.updated_at) {
    return { upload: true, reason: "changed" };
  }
  return { upload: false, reason: "unchanged" };
};
