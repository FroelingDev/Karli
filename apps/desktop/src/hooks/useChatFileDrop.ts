import * as React from "react";

const GENERIC_IMAGE_NAME_RE =
  /^(?:image|blob|clipboard|pasted[-_\s]?image|untitled)(?:\.[a-z0-9]+)?$/i;

const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
  "image/svg+xml": "svg",
};

function isImageMime(mimeType: string): boolean {
  return mimeType.trim().toLowerCase().startsWith("image/");
}

function isGenericImageName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length === 0 || GENERIC_IMAGE_NAME_RE.test(trimmed);
}

function extensionForImageMime(mimeType: string): string {
  const normalized = mimeType.trim().toLowerCase().split(";")[0]?.trim() ?? "";
  const known = IMAGE_MIME_EXTENSIONS[normalized];
  if (known) return known;

  if (normalized.startsWith("image/")) {
    const rawSubtype = normalized.slice("image/".length).split("+")[0] ?? "";
    const cleaned = rawSubtype.replace(/[^a-z0-9]/g, "");
    if (cleaned.length > 0) return cleaned;
  }

  return "png";
}

function formatScreenshotTimestamp(date: Date): string {
  const yyyy = String(date.getFullYear()).padStart(4, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}`;
}

function fileDedupSignature(file: File): string {
  const normalizedType = file.type.trim().toLowerCase();
  const normalizedName =
    isImageMime(normalizedType) && isGenericImageName(file.name)
      ? "<generic-image>"
      : file.name;
  return `${normalizedName}\0${file.size}\0${normalizedType}`;
}

/**
 * Extracts files from a drag-and-drop or clipboard `DataTransfer`, deduplicating
 * entries that appear in both `dataTransfer.files` and `dataTransfer.items`, and
 * giving generic/unnamed pasted images a clean timestamped filename such as
 * `screenshot-20261218-181205.png`.
 */
export function extractClipboardFiles(
  dataTransfer: DataTransfer | null | undefined,
  now: Date = new Date(),
): File[] {
  if (!dataTransfer) return [];

  const collected: File[] = [];
  const seenRefs = new Set<File>();
  const fromFilesCounts = new Map<string, number>();

  const fileList = dataTransfer.files;
  if (fileList && fileList.length > 0) {
    for (let i = 0; i < fileList.length; i += 1) {
      const file = fileList[i];
      if (!file || seenRefs.has(file)) continue;
      seenRefs.add(file);
      collected.push(file);
      const sig = fileDedupSignature(file);
      fromFilesCounts.set(sig, (fromFilesCounts.get(sig) ?? 0) + 1);
    }
  }

  const itemList = dataTransfer.items;
  if (itemList && itemList.length > 0) {
    for (let i = 0; i < itemList.length; i += 1) {
      const item = itemList[i];
      if (!item || item.kind !== "file") continue;
      const file = item.getAsFile();
      if (!file || seenRefs.has(file)) continue;

      const sig = fileDedupSignature(file);
      const remainingFromFiles = fromFilesCounts.get(sig) ?? 0;
      if (remainingFromFiles > 0) {
        fromFilesCounts.set(sig, remainingFromFiles - 1);
        continue;
      }

      seenRefs.add(file);
      collected.push(file);
    }
  }

  if (collected.length === 0) return [];

  const stamp = formatScreenshotTimestamp(now);
  let renamedCount = 0;

  return collected.map((file) => {
    if (!isImageMime(file.type) || !isGenericImageName(file.name)) {
      return file;
    }

    renamedCount += 1;
    const ext = extensionForImageMime(file.type);
    const suffix = renamedCount > 1 ? `-${renamedCount}` : "";
    const nextName = `screenshot-${stamp}${suffix}.${ext}`;

    return new File([file], nextName, {
      type: file.type,
      lastModified: file.lastModified || now.getTime(),
    });
  });
}

/**
 * Returns true only when the drag payload contains OS files (`"Files"`),
 * ignoring in-page text selections and link drags.
 */
export function hasDraggableFiles(
  dataTransfer: DataTransfer | null | undefined,
): boolean {
  if (!dataTransfer?.types) return false;
  return Array.from(dataTransfer.types).includes("Files");
}

export interface UseChatFileDropOptions {
  disabled?: boolean;
  onFiles: (files: File[]) => void | Promise<void>;
}

export interface ChatFileDropHandlers {
  onDragEnter: (event: React.DragEvent<HTMLElement>) => void;
  onDragOver: (event: React.DragEvent<HTMLElement>) => void;
  onDragLeave: (event: React.DragEvent<HTMLElement>) => void;
  onDrop: (event: React.DragEvent<HTMLElement>) => void;
}

export interface UseChatFileDropResult {
  isDraggingFiles: boolean;
  dropHandlers: ChatFileDropHandlers;
  /**
   * Handles clipboard paste events. Extracts attached files (screenshots or
   * copied files), calls `preventDefault()` and invokes `onFiles(files)`.
   * Returns `true` if files were handled, or `false` for plain-text pastes so
   * normal text pasting works untouched.
   */
  handlePaste: (event: React.ClipboardEvent | ClipboardEvent) => boolean;
}

export function useChatFileDrop({
  disabled = false,
  onFiles,
}: UseChatFileDropOptions): UseChatFileDropResult {
  const [isDraggingFiles, setIsDraggingFiles] = React.useState(false);
  const dragDepthRef = React.useRef(0);
  const onFilesRef = React.useRef(onFiles);
  onFilesRef.current = onFiles;

  const resetDragState = React.useCallback(() => {
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
  }, []);

  React.useEffect(() => {
    if (disabled) {
      resetDragState();
    }
  }, [disabled, resetDragState]);

  React.useEffect(() => {
    window.addEventListener("blur", resetDragState);
    window.addEventListener("dragend", resetDragState);
    window.addEventListener("drop", resetDragState);
    return () => {
      window.removeEventListener("blur", resetDragState);
      window.removeEventListener("dragend", resetDragState);
      window.removeEventListener("drop", resetDragState);
    };
  }, [resetDragState]);

  const onDragEnter = React.useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      if (disabled || !hasDraggableFiles(event.dataTransfer)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      if (dragDepthRef.current === 1) {
        setIsDraggingFiles(true);
      }
    },
    [disabled],
  );

  const onDragOver = React.useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      if (disabled || !hasDraggableFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
      if (dragDepthRef.current === 0) {
        dragDepthRef.current = 1;
        setIsDraggingFiles(true);
      }
    },
    [disabled],
  );

  const onDragLeave = React.useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      if (dragDepthRef.current === 0 && !hasDraggableFiles(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingFiles(false);
      }
    },
    [],
  );

  const onDrop = React.useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      const hasFiles = hasDraggableFiles(event.dataTransfer);
      resetDragState();

      if (!hasFiles) return;
      event.preventDefault();
      if (disabled) return;

      const files = extractClipboardFiles(event.dataTransfer);
      if (files.length > 0) {
        void onFilesRef.current(files);
      }
    },
    [disabled, resetDragState],
  );

  const handlePaste = React.useCallback(
    (event: React.ClipboardEvent | ClipboardEvent): boolean => {
      if (disabled) return false;
      const files = extractClipboardFiles(event.clipboardData);
      if (files.length === 0) return false;

      event.preventDefault();
      void onFilesRef.current(files);
      return true;
    },
    [disabled],
  );

  const dropHandlers = React.useMemo<ChatFileDropHandlers>(
    () => ({
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    }),
    [onDragEnter, onDragOver, onDragLeave, onDrop],
  );

  return {
    isDraggingFiles,
    dropHandlers,
    handlePaste,
  };
}
