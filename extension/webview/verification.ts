import { button, host, html } from "./dom.js";

export interface Reference {
  readonly target?: readonly string[];
  readonly names?: string;
  readonly holder: readonly string[];
  readonly key: readonly string[];
  readonly name?: string;
  readonly index?: number;
}
const marks = {
  actual: ["✓", "Verified"],
  mockup: ["M", "Verified with mockup"],
  pending: ["…", "Verified later"],
} as const;
export interface Result {
  readonly type: "verification";
  readonly version: number;
  readonly id: number;
  readonly status: keyof typeof marks;
  readonly reason: string;
}

const fields = new Map<string, number[]>();
const results = new Map<number, Result>();
const visible = new Map<number, () => void>();
let revision = -1;
let references: readonly Reference[] = [];

export function snapshot(version: number, items: readonly Reference[]): void {
  revision = version;
  references = items;
  fields.clear();
  results.clear();
  visible.clear();
  items.forEach((item, id) => {
    if (!item.name) return;
    const path = JSON.stringify([item.holder, item.key]);
    const ids = fields.get(path) ?? [];
    ids.push(id);
    fields.set(path, ids);
  });
}

export function checked(result: Result): void {
  if (result.version !== revision || !references[result.id]?.name) return;
  results.set(result.id, result);
  visible.get(result.id)?.();
}

export function invalidate(): void {
  revision = -1;
  results.clear();
  for (const refresh of visible.values()) refresh();
}

export function clearVisible(): void {
  visible.clear();
}

export function indicators(
  parent: HTMLElement,
  input: HTMLInputElement,
  holder: readonly string[],
  key: readonly string[],
  direction?: HTMLSelectElement,
): void {
  const ids = fields.get(JSON.stringify([holder, key]));
  if (!ids) return;
  const original = input.value;
  const purpose = direction?.value;
  for (const id of ids) {
    const item = references[id]!;
    const label = item.index === undefined ? item.name : String(item.index + 1) + " · " + item.name;
    const symbol = html("span");
    symbol.setAttribute("aria-hidden", "true");
    const note = html("small");
    note.setAttribute("role", "status");
    const check = button("", () => {
      results.delete(id);
      refresh();
      check.disabled = true;
      note.textContent = "Checking…";
      host.postMessage({ type: "verify", version: revision, id });
    });
    check.className = "resource-check";
    check.append(symbol);
    if (item.index !== undefined) check.append(html("span", label));
    const refresh = (): void => {
      const changed = input.value !== original || purpose !== direction?.value;
      const result = changed ? undefined : results.get(id);
      const status = result?.status ?? "pending";
      const [glyph, word] = marks[status];
      symbol.textContent = glyph;
      symbol.className = "resource-mark " + status;
      check.title = label + " · " + word + " — Check resource";
      check.setAttribute("aria-label", check.title);
      check.disabled = changed || revision < 0;
      note.textContent = changed ? "Apply the edit before checking." : result?.reason ?? "";
    };
    visible.set(id, refresh);
    input.addEventListener("input", refresh);
    direction?.addEventListener("change", refresh);
    refresh();
    parent.append(check, note);
  }
}
