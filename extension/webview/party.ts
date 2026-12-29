// A Party's identities in the properties: each one's direction and the name
// of its secret, never the secret itself.

import { button, edit, html } from "./dom.js";
import { indicators } from "./verification.js";

export interface Identity {
  readonly purpose: string;
  readonly mechanism: string;
  readonly value: string;
  readonly secret?: string;
}

/** A change of direction is one identity edit. Never handle Secret material. */
export function identities(
  parent: HTMLElement,
  party: string,
  items: readonly Identity[],
  section: readonly string[],
): void {
  for (const [index, identity] of items.entries()) {
    const form = html("fieldset");
    form.append(html("legend", `${identity.mechanism} · ${identity.value}`));
    const direction = html("select");
    direction.setAttribute("aria-label", "Identity direction");
    for (
      const [word, label] of Object.entries({ receive: "Incoming", send: "Outgoing", both: "Both" })
    ) {
      direction.append(new Option(label, word));
    }
    direction.value = identity.purpose;
    const secret = html("input");
    secret.placeholder = "Secret name only";
    secret.setAttribute("aria-label", "Secret reference");
    secret.value = identity.secret ?? "";
    const guidance = html("p", "", "warning");
    guidance.setAttribute("role", "status");
    const apply = button("Apply identity", () => {
      edit({
        "party-identity": {
          party,
          index,
          mechanism: identity.mechanism,
          value: identity.value,
          purpose: direction.value,
          secret: secret.value.trim() || null,
        },
      });
    });
    const check = (): void => {
      apply.disabled = direction.value !== "receive" && !secret.value.trim();
      guidance.textContent = apply.disabled
        ? "Choose a Secret for outgoing proof."
        : direction.value === "both"
        ? "This Secret will be used in both directions."
        : "";
    };
    direction.onchange = check;
    secret.oninput = check;
    check();
    form.append(direction, secret);
    indicators(form, secret, section, ["identities", String(index), "secret"], direction);
    form.append(apply, guidance);
    parent.append(form);
  }
}
