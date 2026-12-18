import { describe, expect, it } from "vitest";
import {
  extractClipboardFiles,
  hasDraggableFiles,
} from "../useChatFileDrop.js";

interface MockItem {
  kind: "file" | "string";
  type: string;
  getAsFile: () => File | null;
}

function createMockDataTransfer(opts: {
  files?: File[];
  items?: MockItem[];
  types?: string[];
}): DataTransfer {
  const files = opts.files ?? [];
  const items = opts.items ?? [];
  const types = opts.types ?? [];

  return {
    files: files as unknown as FileList,
    items: items as unknown as DataTransferItemList,
    types,
  } as unknown as DataTransfer;
}

function fileItem(file: File): MockItem {
  return {
    kind: "file",
    type: file.type,
    getAsFile: () => file,
  };
}

function stringItem(type = "text/plain"): MockItem {
  return {
    kind: "string",
    type,
    getAsFile: () => null,
  };
}

describe("extractClipboardFiles", () => {
  const fixedNow = new Date(2026, 11, 18, 18, 12, 5);

  it("returns an empty array for null, undefined, or empty dataTransfer", () => {
    expect(extractClipboardFiles(null, fixedNow)).toEqual([]);
    expect(extractClipboardFiles(undefined, fixedNow)).toEqual([]);
    expect(extractClipboardFiles(createMockDataTransfer({}), fixedNow)).toEqual(
      [],
    );
  });

  it("ignores plain-text-only clipboard payloads", () => {
    const dt = createMockDataTransfer({
      types: ["text/plain", "text/html"],
      items: [stringItem("text/plain"), stringItem("text/html")],
    });

    expect(extractClipboardFiles(dt, fixedNow)).toEqual([]);
  });

  it("deduplicates when the exact same File instance is in both files and items", () => {
    const img = new File(["png-bytes"], "diagram.png", { type: "image/png" });
    const dt = createMockDataTransfer({
      files: [img],
      items: [fileItem(img)],
    });

    const result = extractClipboardFiles(dt, fixedNow);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe(img);
  });

  it("deduplicates cloned File instances mirrored across files and items", () => {
    const fromFiles = new File(["same-image-bytes"], "image.png", {
      type: "image/png",
      lastModified: 1700000000001,
    });
    const fromItems = new File(["same-image-bytes"], "image.png", {
      type: "image/png",
      lastModified: 1700000000009,
    });
    const dt = createMockDataTransfer({
      files: [fromFiles],
      items: [stringItem("text/plain"), fileItem(fromItems)],
    });

    const result = extractClipboardFiles(dt, fixedNow);
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("screenshot-20261218-181205.png");
    expect(result[0]?.type).toBe("image/png");
    expect(result[0]?.size).toBe(fromFiles.size);
  });

  it("deduplicates generic unnamed image in files against image.png in items", () => {
    const fromFiles = new File(["screenshot-payload"], "", {
      type: "image/png",
    });
    const fromItems = new File(["screenshot-payload"], "image.png", {
      type: "image/png",
    });
    const dt = createMockDataTransfer({
      files: [fromFiles],
      items: [fileItem(fromItems)],
    });

    const result = extractClipboardFiles(dt, fixedNow);
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("screenshot-20261218-181205.png");
  });

  it("extracts files present only in dataTransfer.items", () => {
    const img = new File(["webp-bytes"], "image.webp", { type: "image/webp" });
    const dt = createMockDataTransfer({
      items: [stringItem("text/plain"), fileItem(img)],
    });

    const result = extractClipboardFiles(dt, fixedNow);
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("screenshot-20261218-181205.webp");
    expect(result[0]?.type).toBe("image/webp");
  });

  it("renames generic or empty image names using their MIME extension", () => {
    const png = new File(["a"], "image.png", { type: "image/png" });
    const jpeg = new File(["bb"], "", { type: "image/jpeg" });
    const webp = new File(["ccc"], "blob", { type: "image/webp" });
    const gif = new File(["dddd"], "pasted-image.gif", { type: "image/gif" });

    expect(
      extractClipboardFiles(createMockDataTransfer({ files: [png] }), fixedNow)[0]
        ?.name,
    ).toBe("screenshot-20261218-181205.png");
    expect(
      extractClipboardFiles(createMockDataTransfer({ files: [jpeg] }), fixedNow)[0]
        ?.name,
    ).toBe("screenshot-20261218-181205.jpeg");
    expect(
      extractClipboardFiles(createMockDataTransfer({ files: [webp] }), fixedNow)[0]
        ?.name,
    ).toBe("screenshot-20261218-181205.webp");
    expect(
      extractClipboardFiles(createMockDataTransfer({ files: [gif] }), fixedNow)[0]
        ?.name,
    ).toBe("screenshot-20261218-181205.gif");
  });

  it("disambiguates multiple generic images extracted in the same event", () => {
    const first = new File(["first"], "image.png", { type: "image/png" });
    const second = new File(["second-longer"], "", { type: "image/jpeg" });
    const dt = createMockDataTransfer({
      files: [first, second],
    });

    const result = extractClipboardFiles(dt, fixedNow);
    expect(result.map((f) => f.name)).toEqual([
      "screenshot-20261218-181205.png",
      "screenshot-20261218-181205-2.jpeg",
    ]);
  });

  it("preserves meaningful filenames for images and non-image files", () => {
    const photo = new File(["photo"], "vacation-photo.jpg", {
      type: "image/jpeg",
    });
    const pdf = new File(["pdf"], "quarterly-report.pdf", {
      type: "application/pdf",
    });
    const unnamedText = new File(["hello"], "", { type: "text/plain" });

    const dt = createMockDataTransfer({
      files: [photo, pdf],
      items: [fileItem(pdf), fileItem(unnamedText)],
    });

    const result = extractClipboardFiles(dt, fixedNow);
    expect(result).toHaveLength(3);
    expect(result[0]).toBe(photo);
    expect(result[1]).toBe(pdf);
    expect(result[2]).toBe(unnamedText);
  });
});

describe("hasDraggableFiles", () => {
  it("returns false for null, undefined, or empty types", () => {
    expect(hasDraggableFiles(null)).toBe(false);
    expect(hasDraggableFiles(undefined)).toBe(false);
    expect(hasDraggableFiles(createMockDataTransfer({ types: [] }))).toBe(false);
  });

  it("returns true when types contains Files", () => {
    expect(
      hasDraggableFiles(createMockDataTransfer({ types: ["Files"] })),
    ).toBe(true);
    expect(
      hasDraggableFiles(
        createMockDataTransfer({ types: ["text/plain", "Files"] }),
      ),
    ).toBe(true);
  });

  it("returns false for in-chat text selection or link drags", () => {
    expect(
      hasDraggableFiles(
        createMockDataTransfer({ types: ["text/plain", "text/html"] }),
      ),
    ).toBe(false);
    expect(
      hasDraggableFiles(
        createMockDataTransfer({ types: ["text/uri-list", "text/plain"] }),
      ),
    ).toBe(false);
  });

  it("supports array-like DOMStringList objects", () => {
    const domStringListLike = {
      0: "Files",
      length: 1,
    } as unknown as readonly string[];

    expect(
      hasDraggableFiles({ types: domStringListLike } as unknown as DataTransfer),
    ).toBe(true);
  });
});
