import { describe, expect, it } from "vitest";
import {
  buildAttachmentUrl,
  classifyAttachmentMedia,
} from "../InlineMediaAttachments.js";

describe("classifyAttachmentMedia", () => {
  it("classifies by MIME type first", () => {
    expect(classifyAttachmentMedia({ mimeType: "image/png", name: "photo.bin" })).toBe("image");
    expect(classifyAttachmentMedia({ mimeType: "video/mp4; codecs=avc1", name: "clip" })).toBe("video");
    expect(classifyAttachmentMedia({ mimeType: "audio/mpeg", name: "voice-note" })).toBe("audio");
  });

  it("falls back to file extension when MIME type is generic or empty", () => {
    expect(
      classifyAttachmentMedia({ mimeType: "application/octet-stream", name: "diagram.WEBP" }),
    ).toBe("image");
    expect(
      classifyAttachmentMedia({ mimeType: "application/octet-stream", name: "demo.mov" }),
    ).toBe("video");
    expect(
      classifyAttachmentMedia({ mimeType: "", name: "memo.m4a" }),
    ).toBe("audio");
  });

  it("classifies documents and unknown extensions as file", () => {
    expect(
      classifyAttachmentMedia({ mimeType: "application/pdf", name: "brief.pdf" }),
    ).toBe("file");
    expect(
      classifyAttachmentMedia({ mimeType: "text/plain", name: "notes.txt" }),
    ).toBe("file");
    expect(
      classifyAttachmentMedia({ mimeType: "application/octet-stream", name: "archive.zip" }),
    ).toBe("file");
  });
});

describe("buildAttachmentUrl", () => {
  it("builds a daemon attachment URL from a POSIX storagePath", () => {
    expect(
      buildAttachmentUrl("http://127.0.0.1:4821", {
        storagePath: "/Users/dev/.karli/workspace/attachments/a1b2c3d4-hero shot.png",
        name: "hero shot.png",
      }),
    ).toBe("http://127.0.0.1:4821/api/attachments/a1b2c3d4-hero%20shot.png");
  });

  it("strips trailing slashes on daemonUrl and supports Windows paths", () => {
    expect(
      buildAttachmentUrl("http://127.0.0.1:4821///", {
        storagePath: "C:\\Users\\dev\\workspace\\attachments\\deadbeef-demo.mp4",
        name: "demo.mp4",
      }),
    ).toBe("http://127.0.0.1:4821/api/attachments/deadbeef-demo.mp4");
  });

  it("returns http, https, and data URLs directly", () => {
    expect(
      buildAttachmentUrl("http://127.0.0.1:4821", {
        storagePath: "https://cdn.example.com/media/clip.mp4",
        name: "clip.mp4",
      }),
    ).toBe("https://cdn.example.com/media/clip.mp4");

    expect(
      buildAttachmentUrl("http://127.0.0.1:4821", {
        storagePath: "http://localhost:9000/img.png",
        name: "img.png",
      }),
    ).toBe("http://localhost:9000/img.png");

    expect(
      buildAttachmentUrl("", {
        storagePath: "data:image/png;base64,iVBORw0KGgo=",
        name: "inline.png",
      }),
    ).toBe("data:image/png;base64,iVBORw0KGgo=");
  });

  it("returns null for empty or invalid paths or missing daemonUrl", () => {
    expect(
      buildAttachmentUrl("http://127.0.0.1:4821", { storagePath: "", name: "a.png" }),
    ).toBeNull();
    expect(
      buildAttachmentUrl("http://127.0.0.1:4821", { storagePath: "..", name: "a.png" }),
    ).toBeNull();
    expect(
      buildAttachmentUrl("", {
        storagePath: "/tmp/attachments/12345678-photo.png",
        name: "photo.png",
      }),
    ).toBeNull();
  });
});
