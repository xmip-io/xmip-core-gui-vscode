// The extension host the tests need: VS Code's API and the language client,
// served to the code under test by a resolve hook, the way VS Code's own
// extension host serves `vscode` to an ES module. A test imports this
// first, and what it tests after, by a dynamic import, since a static one
// is resolved before any module runs.

import { registerHooks } from "node:module";

const served: Readonly<Record<string, string>> = {
  vscode: new URL("./vscode.js", import.meta.url).href,
  "vscode-languageclient/node": new URL("./languageclient.js", import.meta.url).href,
};

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    const url = served[specifier];
    return url === undefined ? nextResolve(specifier, context) : { url, shortCircuit: true };
  },
});
