// Import from anywhere in the app: drag-and-drop a file onto the page, or paste (Ctrl/Cmd+V) an image or SVG.
// The upload button calls importPicked() with the chosen file.
import { useCallback, useEffect, useState } from "react";
import { store } from "../store";
import { checkImportFile, ImportError, svgFromText } from "./importCheck";
import { importFile, isBusy } from "./submit";

export async function importPicked(file: File) {
  if (isBusy()) {
    store().setError("Wait for the current design to finish, then import.");
    return;
  }
  store().setError(null);
  let ready: File;
  try {
    ready = await checkImportFile(file);
  } catch (e) {
    store().setError(e instanceof ImportError ? e.message : `Couldn't import that file: ${String(e)}`);
    return;
  }
  await importFile(ready);
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

/** Returns true while files are dragged over the window (to show the drop overlay). */
export function useImport(): boolean {
  const [dragging, setDragging] = useState(false);
  const pick = useCallback((files: FileList | File[] | null | undefined) => {
    const list = Array.from(files ?? []);
    if (list.length === 0) return;
    // Several files: import the first; one design comes from one drawing.
    void importPicked(list[0]);
  }, []);

  useEffect(() => {
    let depth = 0; // dragenter/leave fire for every child element
    const clearDrag = () => { depth = 0; setDragging(false); };
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; setDragging(true); };
    const over = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      if (e.relatedTarget === null) { clearDrag(); return; }
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // never let the browser navigate away to the file
      clearDrag();
      pick(e.dataTransfer?.files);
    };
    const paste = (e: ClipboardEvent) => {
      const data = e.clipboardData;
      if (!data) return;
      const files = Array.from(data.files);
      if (files.length) { e.preventDefault(); pick(files); return; }
      // A whole <svg>...</svg> document pasted as text (copied from Figma, Illustrator, an editor) imports too.
      const svg = svgFromText(data.getData("text/plain"));
      if (svg) { e.preventDefault(); pick([svg]); }
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("dragend", clearDrag);
    window.addEventListener("blur", clearDrag);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragend", clearDrag);
      window.removeEventListener("blur", clearDrag);
      window.removeEventListener("paste", paste);
    };
  }, [pick]);

  return dragging;
}
