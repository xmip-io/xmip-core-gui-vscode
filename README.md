# xmip-core-gui-vscode

The VS Code extension: the developer's face of the configuration tool, whose
operator's face is the MAUI desktop application in xmip-core-gui. ADR-0014,
amendment 2026-09-10. A technology of xmip-core-gui, mounted at
`module/core/operation/gui/vscode`.

Two parts, and the second is the substance:

- `extension/` — a TypeScript shell. It starts the server, hands it the
  runtime's path, and shows what comes back. This is the one place in the
  estate where TypeScript or JavaScript lives, and it stays as thin as the
  VS Code extension host allows.
- `.src/` — `xmip-lsp`, a Rust language server over stdio, its JSON-RPC
  messages and their `Content-Length` framing the net library's
  (`net::rpc`), the one `xmip mcp` speaks too. It loads the
  runtime's native library and calls `xmip_validate_v1` through
  `xmip_operate.h`: the same call the desktop GUI makes through `Xmip.Abi`,
  and the only route through the boundary. The symbol's name and shape are
  `xmip-core-abi`'s (`operate::XMIP_VALIDATE_ENTRYPOINT`, `ValidateFn`),
  never declared here again. It answers the cluster designer from section
  10 of the same header (`operate::design`, ADR-0064). It does not run the
  `xmip` command and does not link the runtime's crates.

The lines of the canvas are drawn by `observe::topology::drawn_line`, the rule
Operations' Topology asks for through section 32 of the header. Which node
runs what, what keeps a design from being published and the publishing itself
are the runtime's (`xmip_cluster_runs_v1`, `xmip_cluster_check_v1` and
`xmip_cluster_publish_v1`); the server draws and forwards.

## Where a designer change belongs

The native design component supplies each named declaration as a title and
a typed edit template. The language server makes the edit of a gesture from them. The BPMN component describes a step once
for the palette, canvas and properties panel. The language server carries
these descriptions to VS Code. Add a webview control only for a new kind
of interaction. Keep edit validation with the native component.

Build the extension, language server and runtime together when changing
these descriptions.

## What it does

A `.xmip` document is validated on open, change and save, and the runtime's
own report becomes diagnostics. The runtime reads a cluster's `cluster.xmip` —
its Xmip Applications among its sections — or a node's configuration and
tells them apart itself. The command **Xmip: Validate node
configuration** (`xmip/validate` to the server) prints the whole report to the
Xmip output channel, with the runtime that produced it.

A `.xmip` file is the extension's own language, `xmip`, colored by the TOML
grammar an installed TOML extension gives (`extension/syntaxes/`, with its
comments and brackets in `extension/language-configuration.json`): the
extension starts for a Xmip file, never for every TOML file, a crate's
`Cargo.toml` among them. Its commands stand in the Command Palette under
**Xmip**, those that work on a file only while a `.xmip` file is open.

Environment `.firewall` and `.proxy` companions retain TOML syntax and have their
own language IDs, sharing the TOML grammar and editing configuration. The cluster
language client selects only `xmip`; companions are not validated as clusters.
They open as text; the canvas is for `.xmip` documents.

The runtime library is the one the `--runtime <path>` flag names, which the
extension passes from its `xmip.runtime.library` setting, required (the
owner, 2026-10-22); with none named, every validation says where to point
it — the full path of `xmip_core_operate.dll`, `libxmip_core_operate.so` or
`libxmip_core_operate.dylib`, which `cargo build` of xmip-core-operate
leaves in `target/debug` at the estate's root, the one workspace's build
directory, or under `CARGO_TARGET_DIR` where that is set (ADR-0016,
amendment 2026-11-20). The server finds no library on its own: runtime
discovery is one rule, the .NET surfaces' `RuntimeLibrary`, because a surface
has to find the runtime before it can call anything in it (ADR-0052,
amendment 2026-09-24). The server loads the library the first time a
document needs validating and tries again on every validation until it
succeeds, so the runtime may be built after the editor is open.

`xmip.server.path` and `xmip.runtime.library` are this computer's settings
(`"scope": "machine"`): a workspace's `.vscode/settings.json` cannot name the
program the extension starts or the library the server loads, and in
Restricted Mode neither is taken from a workspace
(`capabilities.untrustedWorkspaces`, limited). A change to either starts the
server again; no other setting does. `xmip.trace.server` (`off`, `messages`,
`verbose`) writes the conversation with the server to the Xmip output
channel, read by the language client itself.

The server audits through `xmip-core-audit` as `xmip-lsp` (ADR-0062):
`start` with the library it was told, `stop` with its exit code, a library
loaded as `load-runtime`, and as failures a refused argument (`start`), a
library that could not be loaded (`load-runtime`), a validation the runtime
could not answer (`validate`), a broken stdio stream (`serve`) and every
panic (`unhandled`). A failure the server retries on every keystroke is
recorded once per reason. The server hands its audit, as it starts, the file
sink and its platform's operating system's log, the Windows Event Log or the
local syslog (`xmip-core-audit-file`, `-windows-event-log`, `-syslog`): the
records go to `audit.toml` in `XMIP_AUDIT_DIRECTORY`, or to that log where
none is set; the audit capability writes every one.

## What happens with a change: Operations

Developers need to see what happens with their changes (the owner,
2026-11-03), and the operator's pages already exist: the Operations Web,
which `Start-XmipOperationWeb` serves (*We have operations Web, just
incorporate that*). The command **Xmip: Open Operations** opens it in VS
Code's own browser view at the address the `xmip.operations.url` setting
names, the one `Start-XmipOperationWeb -Url` was given, required: the shell
finds none on its own and draws no page of its own, and without one it says
so and offers to open the setting. Every view — the
Monitor, Topology, Instances, Subscriptions, Event subscriptions, the Dead
Message Queue, Audit, Reports, Configuration and Secrets — is the
Operations Web's, the same the desktop GUI shows.

## A Location's settings

Hover over a Send Location address with an explicit destination port to see
which port the Permission, Firewall & Proxy report uses. The hover reads
the document locally and never contacts the destination.

In a Receive or Send Location — a node's own or a bound one — the editor
completes what a Location may name and write, and explains it on hover, from
what each technology declares (ADR-0064, amendment 2026-09-26): on
`contract = "`, the contracts the runtime carries; in
`[receive_locations.settings]`, the settings of the transport the
Location's address chooses by its scheme (amendment 2026-10-28), and in
`[…contract_settings]` those of the named contract, each for that side and the Location has not
written yet, each with its kind, default or requirement and meaning, and the
value's snippet; on a setting's line, its declaration. Every word is the
technology's own, read through the runtime's `xmip_technology_catalogue_v1`
(section 12); what the server knows is only where the cursor is. What the
declaration refuses — an unknown setting, one for the other side, a wrong
kind, a required one missing — comes back as the runtime's diagnostics.
`xmip/technologies` `{ technology? }` answers the catalogue, or one
technology's declaration (`.src/settings.rs`); the canvas makes its transport toolbox and marks the required settings from the same declarations. The runtime's library carries each technology's
declaration though no node in the server's process loaded it: every one
xmip-core-declaration gathers, every transport, so a file Send Location is
offered `name`, an `aws-s3://` Location `access_key_id` and an
`opc.tcp://` Receive Location `node` (ADR-0064, amendment 2026-11-26; open
problem 48).

## Editing cluster.xmip

The owner, 2026-10-13, trying the extension: *Nice attempt, but not really
useful VS Code extension* — it must *Create, Edit, Delete. Suggestions,
Lookups, Validations* (ADR-0064, amendment 2026-10-13). In the text editor
over `cluster.xmip`:

- **Suggestions** (Ctrl+Space, and on `"`, `[`, `.`, `=`, `{`, `,`): on a
  line opening with `[`, every header the file may open, a node's tables
  for each node it declares; on an empty line, the keys the table may hold
  and does not write yet, each with its kind and whether it is required,
  inserted with a value of its kind; after `=`, the names a reference may
  take (a Receive Location's `receive_port`, a Subscription's
  `destination = { send-port = "…" }`, a Send Port Group's `send_ports`, a
  binding's `name`, a bound Location's `name` and `node`), a choice's words
  (`depth`, `failover`, `on_failure`, …), the role
  words a node's `roles` takes, `true` or `false`; in a `filter`, the
  properties the file's filters compare and the operators a filter row
  offers; in `[tuning]`, the runtime's tuning keys, each with its meaning,
  the pressure's `pressure_window` and `exhausted_share` among them
  (ADR-0076 clause 2); a Location's contract and settings as below.
- **Lookups**: F12 on a reference goes to what it names; Shift+F12 on a
  name or a reference lists every place that names it; hover on a key says
  its kind, whether it is required, its words and what it names, on a
  reference what it names and that entry's values, on a header or name the
  entry and how often it is named; the Outline lists every entry within the
  one it belongs to; F2 on a name or a reference renames the entry and every
  name standing for it.
- **Create, rename, delete**: Ctrl+. in an entry offers *Rename*, *Delete*,
  *Delete … and the names that stand for it* where anything names it, and
  *Add …* for each list of the entry or table the cursor is in (*Add
  Subscription to …* in a Xmip Application, *Declare a node* at the top);
  the commands **Xmip: Add to cluster.xmip**, **Xmip: Rename in
  cluster.xmip** and **Xmip: Delete from cluster.xmip**
  do the same from a list of every place or entry. A plain delete of
  something still named is refused, naming each reference that holds it.
- **Validations**: the runtime's report on every change, as before; Ctrl+.
  on a problem offers its fix where one is determinable — a key no reader
  takes, changed to the nearest key that is taken; a key a table cannot be
  without, inserted with its kind's empty value to fill in; a name nothing
  is declared under, changed to each name that is.

Every list, key, kind and word is the runtime's: `xmip_cluster_views_v1`'s
answer — `xmip-core-configure`'s views, `written`, `references` and `keys`,
and the runtime's `[tuning]` declaration — and `xmip_role_words_v1`; every
change is `xmip_cluster_edit_v1`'s (`rename`, `remove-entry`, `refer`,
`rename-key`, `set`, `add-entry`, `add-node`, an Application's
`add-subscription`), answered as the one text edit that makes it
(`.src/model.rs`, `completion.rs`, `lookup.rs`, `action.rs`,
`quickfix.rs`, `edit.rs`, dispatched by `language.rs`). The extension's
`src/commands.ts` asks the developer only what the server sends it to ask
(`xmip/places`, `xmip/entries`) and runs the server's commands
(`xmip.server.add`, `xmip.server.rename`, `xmip.server.edit`), which the
language client registers. A Receive Location's `accept.party` suggests the
Parties `[[parties]]` declares; a call to a compiled unit suggests its
module, the units of that module that fit, and in its `settings` what its
unit declares; and a Port's or Location's `prepare`, `transform`, `promote`
and `demote` suggest the calls whose unit serves its stage (ADR-0066,
amendment 2026-10-22).

## The cluster designer

Developers and operators work on one `cluster.xmip` per cluster, its Xmip
Applications among its sections, and publishing slices it into the file each
node runs (ADR-0064 and ADR-0031, amendments 2026-10-03;
`module/platform/configure/doc/cluster-configuration.md`); a node's own file
is never edited (ADR-0031, amendment 2026-10-05). The GUI reads the same file
through the same section 10 exports and edits only its Parties' identities;
the cluster is designed here (ADR-0064, amendment 2026-12-16). That file opens
in the **Xmip cluster designer** by default, a custom editor over the same text.
VS Code's **Reopen Editor With... → Text Editor** opens its TOML directly;
**Xmip: Open in the cluster designer** returns to the designer.
The text editor and the designer are two views of one document,
and a change in either shows in the other. Its title shows the cluster by
the short name the file declares, `[service] short_name`, with its tooltip,
the file as the workspace names it among it, both the runtime's words
(`xmip_cluster_said_v1`; ADR-0028, amendment 2026-11-28).

The designer is one canvas (Forgiving Floating Predictive Design, FFPD): every
artifact of the file is a part on it, every reference between two a line, each
integration a frame. It looks as the Topology view of Operations does: the
webview loads that view's own `xmip.css`, which the build copies beside it, and
the lines follow the one rule in `xmip-core-observe` (`topology/drawn_line.rs`).
The Toolbox and the Properties are views of VS Code's own, which the developer
hides, shows and places (ADR-0064, amendment 2026-12-29).
What a developer does with them is written in `extension/README.md`.

What may be set on an entry is the runtime's offer: each key its table may hold
and does not write, with its kind, whether it is required and the words or
names its value may take; a new Party's `id` is minted by the runtime as it is
added. Every key, written or offered, carries what it means as its tooltip: the
runtime's words, its declaration's (`meaning`). A Subscription's filter is
edited as rows gathered in And and Or groups, with Not around any part, or as
its text, one line of Xmip's expression language (ADR-0066). A part that takes
large Messages, as the file's `allow_large_message` says, tells it on hover
(ADR-0018, amendment 2026-12-03).

A gesture's meaning is decided in Rust. The webview (`extension/webview/`,
vanilla TypeScript and SVG) sends what was done, and draws what comes back:
`design.ts` the design as a page holds it, `board.ts` the drawing, `hand.ts` the
pointer and the keys, `naming.ts` the name typed in place, `issues.ts` the problems, `dom.ts` what both
designers draw with, `kept.ts` what a page keeps while hidden.
`toolboxes.ts` is the Toolbox's page and `inspection.ts` the Properties', which
shows `inspector.ts` with `filterForm.ts` and `filter.ts` for a part of the
cluster and `properties.ts` for a step. Each view is a page of its own, so the
canvas tells the two what they show (`docked.ts`) and
`extension/src/docked.ts` carries it to whichever stands beside the designer in
front; what is done in them goes back the way the canvas's own gestures go.
`extension/src/designer.ts` carries the messages and applies the text edit the
server returns; `places.ts` keeps where the parts stand in
`<name>.canvas.toml` beside the design, and the moves to take back.

The server's requests (`.src/designer.rs`) read the design through the
runtime's section 10 exports, which forward to `xmip-core-configure`
(`views.rs`, `view_edit.rs`):

- `xmip/views` — the file as one view per artifact kind, and with the
  `places` text the canvas (`.src/canvas.rs`): its parts, lines and frames,
  each part's marks, the toolboxes, and which kind takes which;
- `xmip/gesture` — one gesture over the text and the places (drop, connect,
  retarget, move, arrange, rename, delete, copy, paste, a value or a filter
  set, a port added or its end chosen), answered as the one text edit that makes it, the new places and what
  is selected, or refused with the text left as it was
  (`.src/canvas/gesture/`);
- `xmip/ports` — the ports of a Work Process, by its part or by the drawing it
  runs, with what may stand at their ends and what is open in them;
- `xmip/filterStructure` and `xmip/filterText` — a filter's line as rows
  and groups, and rows as the line in its canonical form; canonical text
  comes back byte for byte;
- `xmip/edit` — one edit of the runtime's, answered as the one text edit
  that makes it, so the webview never writes TOML. An unfinished design may be
  edited; what it lacks is marked.

A request either designer makes that the server refuses, by the file, the
design, the runtime or a runtime it cannot reach, is answered as the
request's result, `{ "refused": "<why>" }`, and the webview says it in its
status line; only a request the server cannot read is an error
(`.src/server.rs`).

A page VS Code hides is not kept alive: what is selected, the zoom and a filter
being changed are kept with the webview's
`getState` and `setState` (`kept.ts`), the Webview API's preferred way, so
the page drawn again is where the developer left it.

## The Work Process designer

A Work Process is designed in VS Code and, at the end of the day, is a
compiled piece executed when called upon (the owner, 2026-10-22; ADR-0066,
amendment 2026-10-22). A `.bpmn` file opens in the **Xmip Work Process
designer**, the default editor for it: a Business Process Model and Notation
(BPMN) 2.0 diagram, saved as standard BPMN 2.0 XML with its diagram
interchange (BPMN DI), so every other BPMN tool opens what is drawn
here and a design drawn elsewhere opens here. The text editor and the
designer are two views of one document.

The Toolbox adds each step the design format offers — start, end, task,
a call to a unit, publish, wait for a Message, wait for a time, decide,
split or join, subprocess, and on an activity an error catch or a time-out;
a step is dragged to move it, **Connect** draws a flow from one step to the
next, and the Properties set a step's name, a flow's condition in
Xmip's expression language, the module and unit a service task calls, a
receive task's batch, the Correlation a step takes its Message by and a
timer's duration. What keeps the design from compiling is shown on the step
it names. **Compile** asks for the unit's module name — a blank one, or
one whose crate cargo refuses, is refused by `xmip-core-process` in words,
and the extension checks nothing itself — and writes the Work Process unit
beside the design, in a folder of its crate's name: its crate's
`Cargo.toml` and `src/lib.rs`, built into the library a node loads through
the module boundary, and `module.toml`, its `[[modules]]` entry for the
cluster's `cluster.xmip`. The crate takes `xmip-core-process` by path, from
the estate's working tree this server was built from (*Building* below), so
`cargo build` in its folder builds it against the engine that compiled the
design (ADR-0066, amendment 2026-12-05).

Left and right of the drawing stand the ports of the Work Process, each a
container of Subscriptions (ADR-0066, amendment 2026-12-29). Nothing is kept of
a port: `xmip/ports` (`.src/canvas/port.rs`) reads them from the
Subscriptions of `cluster.xmip` and the sources kept in
`<name>.canvas.toml`, and a change is the canvas's own gesture
(`.src/canvas/gesture/port.rs`). `extension/src/ports.ts` finds the design of a
`.bpmn` opened by itself, beside it or above it in the workspace.
`extension/webview/ports.ts` draws the two areas and `portForm.ts` the
Properties of what is chosen in them, both by the one model in `port.ts`.

It holds no rule. The webview (`extension/webview/`, TypeScript and SVG:
`process.ts` the page, `drawing.ts` the canvas, `diagram.ts` the design and
how each step is drawn, `properties.ts` a step's properties) draws what the
server sends and forwards what the developer does, from the pointer or the
keyboard, where Tab reaches the drawing, each step and each flow, and Enter
does what a click does;
`extension/src/process.ts` carries the messages, applies the text edit the
server returns and writes what a compile answers; the server's three
requests (`.src/process.rs`) are answered by the runtime's library,
through `xmip_operate.h` section 31, as every surface's are, so the designer
needs `xmip.runtime.library` set and says so where it is not. The library
names no design format: the server links BPMN 2.0, `xmip-core-process-bpmn`
(`diagram.rs`, `edit.rs`), and carries it to the library as it loads it
(`xmip_module_carry_v1`), and a runtime built before that is said in the
output channel and still validates:

- `xmip/process` — the design as drawn: every step with its kind, name,
  bounds and what Xmip adds to it, every flow with its condition and
  waypoints, arranged where its BPMN DI places none, the problems by element, the kinds the Toolbox offers;
- `xmip/processEdit` — add, move, connect, rename, a condition, a default
  flow, a Xmip extension, a timer, remove; made in place in the XML, the
  rest of the design byte for byte, and answered as the one text edit that
  makes it, so the webview never writes XML;
- `xmip/processCompile` — the design compiled, the format it names or BPMN
  2.0, into its unit: the folder it is written in, named for its crate, and
  each file there by its path (`Cargo.toml`, `src/lib.rs`, `module.toml`),
  or every refusal, the module name's among them.

## Building

The server: `cargo build`, then `cargo test`. The tests cover the
diagnostics, the runtime loader, the protocol and the designer's canvas, its gestures
and text edits; those that need the built runtime — the library
`XMIP_RUNTIME_LIBRARY` names, else xmip-core-operate's where cargo built
it in the same build directory, found above the test program by the
estate's one rule, `file::built` (`.src/built.rs`) — validate `../samples/cluster.xmip` (the cluster the
desktop GUI edits and starts a node of, read from the repository beside this
one, never copied), ask every editing request of the test cluster's
file (the Reference Environment, read by `configure::fixture::test_cluster`,
its nodes' names read from it through the runtime, never written)
with a Xmip Application added to it — suggestions, definition,
references, hover, the outline, rename, code actions, each command and
each quick fix — and ask the designer's exports for the views, a filter's round trip
and every edit.

The shell is built with no Node.js (the owner, 2026-10-22; ADR-0014,
amendment 2026-10-22): `Build-XmipService -Extension VsCode`, from the
estate's PowerShell module, restores the packages it compiles against and
runs with from `extension/package-lock.json` — each tarball checked against
the lock's integrity — compiles the shell and its webview (`tsconfig.json`,
`webview/tsconfig.json`, for the browser), both ES modules for es2025, the
year of the extension host's Node.js 24, with TypeScript 7's native compiler, `prerequisite.toml`'s `[archive.typescript]`, and zips the VSIX
by PowerShell into `.local-work/package/vscode`: `extension.vsixmanifest`,
`[Content_Types].xml` and `extension/`. No vsce. The landing compiles the
same way and says SKIPPED where the compiler is absent. The shell is
TypeScript, written as the root's `doc/governance/typescript-style.md` says
and checked by its compiler alone — strict, and refusing unused code, a
missing return, unreachable code, a fallthrough, an unmarked override, an
index read as present, an optional property set to `undefined`, an index
signature's key read as a declared one, and syntax that is not erasable —
with no linter: `typescript-eslint` held the shell's TypeScript below its
latest release, and the compiler's own checks are the better way (the
owner, 2026-11-03). The estate holds
no hand-written JavaScript (the root's `test/JavaScript.Test.ps1`). VS Code
runs nothing else, so this shell is the one place it stands, kept to the
minimum and every package at its latest release (the owner, 2026-11-03).
Nothing the extension runs is fetched: the webview loads only its own files,
and no schema, catalogue, icon, font or package is reached for at run time.

Every rule is the Rust server's and tested in Rust. The shell's tests run in
this repository's CI alone (`.github/workflows/verify.yml`), where Node.js
lives in a throwaway runner, on the extension host's Node.js major: `npm ci`,
`npm run compile` and `npm test`, which runs in plain node with the `vscode` API and the language client
served as recording stubs by a module resolve hook (`src/test/hooks.ts`),
the way VS Code's extension host serves `vscode` to an ES module — that
activation registers the commands and the designers and starts the server
from the settings, that each designer carries the webview's messages to the
server, posts its refusal, applies the text edit it answers and writes the
files a compile answers, and that its page reaches nothing online. Locally
they are SKIPPED. Run with `update`, the same job first raises every package
to its latest release, a major included, but `@types/node`, raised within the
extension host's Node.js major, sets `engines.vscode` to the newest stable
VS Code, writes the lock anew, and hands back
`package.json` and `package-lock.json` as the run's `extension-packages`
artifact to land; it never pushes.

To edit `cluster.xmip` with it, build the runtime and the server, then the
extension, and install it, from the estate's root:

```powershell
cargo build --manifest-path module/core/operation/operate/Cargo.toml
cargo build --manifest-path module/core/operation/gui/vscode/Cargo.toml
Build-XmipService -Extension VsCode
code --install-extension .local-work/package/vscode/xmip-0.1.0.vsix
```

Then name both in your VS Code settings, as full paths, `<estate>` the full
path of your clone; the extension looks for no runtime of its own:

```json
{
  "xmip.server.path": "<estate>/target/debug/xmip-lsp.exe",
  "xmip.runtime.library": "<estate>/target/debug/xmip_core_operate.dll"
}
```

On Linux the library is `libxmip_core_operate.so` and the server
`xmip-lsp`, on macOS `libxmip_core_operate.dylib`; both are in
`CARGO_TARGET_DIR` where that is set. Left out, every validation says where
to point it.

## Shared governance

Licensing is explicit in [LICENSE](LICENSE). Contribution, security, support,
issue and pull-request defaults are inherited from
[xmip-io/.github](https://github.com/xmip-io/.github) when they are
not overridden locally. The included workflow is manual-only and verifies the
Rust half through `xmip-io/.github@v1` and the TypeScript half with
`npm ci`, compile and test (ADR-0052 clause 6).

## Integration promotion

Right-click an environment to export a design, inspect bindings or review an import.
See `module/platform/configure/doc/integration-promotion.md` in the Xmip workspace for examples.
