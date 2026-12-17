import { showToast } from './toast';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type Side = 'left' | 'right';

async function readTextFile(file: File): Promise<string | null> {
  if (file.size > MAX_FILE_BYTES) {
    showToast('That file is over 10 MB. Try a smaller one.', {
      tone: 'warning'
    });
    return null;
  }
  const text = await file.text();
  // A NUL byte near the start almost always means a binary file.
  if (text.slice(0, 8000).includes('\u0000')) {
    showToast('That looks like a binary file. Diff compares text only.', {
      tone: 'warning'
    });
    return null;
  }
  return text;
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * Wire the open-file button and drag-and-drop for one editor pane.
 * `onLoad` receives the file text and name.
 */
export function setupFileLoading(
  side: Side,
  onLoad: (side: Side, text: string, name: string) => void
): void {
  const pane = document.querySelector<HTMLElement>(`[data-pane="${side}"]`);
  const button = document.querySelector<HTMLButtonElement>(
    `[data-open-file="${side}"]`
  );
  const input = document.getElementById(`${side}-file`) as HTMLInputElement;
  if (!pane || !button || !input) return;

  const load = async (file: File | undefined) => {
    if (!file) return;
    const text = await readTextFile(file);
    if (text !== null) onLoad(side, text, file.name);
  };

  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    void load(input.files?.[0]);
    input.value = '';
  });

  let depth = 0;
  pane.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth++;
    pane.classList.add('is-dragover');
  });
  pane.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  pane.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) pane.classList.remove('is-dragover');
  });
  pane.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    pane.classList.remove('is-dragover');
    void load(event.dataTransfer?.files[0]);
  });
}

/** Stop files dropped outside a pane from navigating away from the page. */
export function preventStrayDrops(): void {
  window.addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  window.addEventListener('drop', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
}
