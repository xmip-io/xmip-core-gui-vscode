# Xmip

Validates a cluster's `cluster.xmip`, its Xmip Applications among its
sections, or a Xmip node configuration through the runtime itself, as you
edit it. Diagnostics appear on open, change and save; **Xmip: Validate node
configuration** prints the runtime's whole report to the Xmip output
channel. A `.xmip` file is the Xmip language, colored by the TOML grammar an
installed TOML extension gives.

`.firewall` and `.proxy` documents also contain TOML. They have their own language
identities and use the same installed TOML grammar and editing configuration.
They open as text and are not submitted to the cluster validator or designer.
The cluster canvas works on `.xmip` documents.

A `.xmip` file opens in the **Xmip cluster designer** by default. Use VS Code's
**Reopen Editor With... → Text Editor** to edit its TOML directly, or
**Xmip: Open in the cluster designer** to return. The canvas takes its name from the selected file.

Choose a tool from **Receive**, **Process**, **Send** or **Parties**.
Drag it onto the canvas or a highlighted card. Drop a Receive Location
on a Receive Port to link them, or a Send Location on a Send Port to
add its name to the delivery order. Confirm the name with **Add**.
The destination environment supplies its own bindings.

Select a card to explore **Relationships**. **Used by** shows references
to the selected artifact. **Uses** shows its dependencies. For example,
a Send Port can show the Subscription that targets it on the left and
its ordered Send Location names on the right. Follow a linked card to
inspect that artifact. A Subscription opens its integration's route editor.
A dashed connection marked **Verified later** preserves an unresolved
reference. These connections describe the open design, independent of
live traffic or endpoint availability.

Choose **Integration flow** to follow one branch from a Receive Location
through its optional Receive Port. Pick an integration, a source and a
Subscription. The initial preview prefers a direct Send Port. Check the
filter on the canvas. A Message can match several Subscriptions and this
preview does not evaluate a live Message. **No match · DMQ** shows where
an unmatched Message goes.

At a Work Process, choose another Subscription only to explore what
happens if it publishes a Message. A Send Port Group shows its member
ports side by side where space permits. Each port lists its Send Locations
in delivery order. The first successful delivery completes that port.
Select a linked card to inspect it or choose **Artifacts** to return.
Tracing a branch leaves the TOML unchanged.

Use **+ Receive Port**, **+ Receive Location**, **+ Send Port** and
**+ Send Location** above the flow, or drag a Location tool onto a Port.
A Receive Location can wait for its Port. A Send Location reference
belongs to the selected Send Port. The first explicit reference replaces
the implicit Location named after the Port. Further references append
to the delivery order.

Click a Port or Receive Location card, or use **Edit Port or Location…**
to reach entries outside the traced branch. Change a field with **Set**.
Use the name row to rename an artifact and update its resolved references.
An incomplete integration remains editable when its routes cannot be drawn.

Under a Send Location, **Edit Location** changes the reference on that
Port only. Choose a binding scope explicitly to create or edit the actual
transport settings. Updating a reference leaves existing bindings intact.

Select **New Subscription** on the flow canvas, enter a unique ID and
choose a Work Process, Send Port or Send Port Group. Build the filter with
conditions, nested And/Or groups and Not. An empty And group matches every
Message. To enter an expression, choose **Edit as text** and **Read text**
to check it and return to the rows. Choose **Create Subscription** to add it.

Click a Subscription card or choose **Edit Subscription…** to change the
destination and filter together. **Apply changes** makes one undoable edit.
If the language server refuses the filter, the document stays unchanged.
The Subscription applies across the integration, including Messages
published by Work Processes. You can define it before any Receive Location.

Under **Edit connections**, drag a Receive Port onto the Receive Location
or a Work Process, Send Port or Send Port Group onto a Subscription.
You can also drag from the canvas back to a destination. Changing a
Subscription affects every Message that matches its filter, regardless
of which Receive Location you are tracing. The filter stays intact.

Drag a Send Location onto another in the same port to move it to that
position in the delivery order. With the keyboard, activate a tool or
Send Location, then activate a highlighted card. Escape cancels the
selection. Each change edits the open document and supports VS Code
Undo. Saving and publishing remain separate actions.

Search by name, type or scope. Selecting a card opens its properties and changes
the toolbox to show the keys offered by the language server. Select a key
or drop it on the canvas, then review the value and choose **Set**.
For a Party identity you can switch from Incoming to Both in place.
Only the Secret reference belongs in the file.

Start with a Port, Location, Transformation or Work Process. Select an
existing destination or choose **New design section** where offered.
An incomplete design is still ordinary TOML. Save it and commit it with
Git whenever useful. No separate draft section or file is required.
Machine provisioning and signed slice delivery are independent of Save.
An unresolved design can be edited again while validation reports errors.

Choose **Xmip: Apply Environment Values for Review…** with an open
design and select a TOML file containing a `[variables]` table. The
command resolves inline `{ variable = "name" }` references into a new
`.xmip` file and opens a comparison. It never publishes the candidate.
The source and the number of nodes stay unchanged.

### Checking a resource

Select the symbol beside a resource reference to run its registered check
in a trusted workspace. A black ellipsis means **Verified later**. A green
tick means **Verified** against the actual resource. A brown M means
**Verified with mockup**. Hover or focus the symbol for its label. Each
member of a list has its own check. Editing the document clears the results.
These indicators never authorize publication or change the TOML.

#### Live checks

Set `xmip.verification.cli` to the absolute path of the Xmip executable
and `xmip.verification.profile` to an absolute path to a local TOML file
in VS Code machine settings. Both are empty by default. Keep the profile
and binaries in a location controlled by the developer or administrator.
Loading a module executes its code. Only approve binaries you trust.
Opening, changing or saving a design runs no checks automatically.

Each rule matches the full design path, cluster name, reference kind and
name. An optional `holder` array narrows the match to one artifact's
section path. Ambiguous rules leave the result pending. Use the local
paths and names for your environment. For example:

```toml
[[checks]]
design = "/design/Orders.xmip"
cluster = "Orders"
kind = "Module"
name = "Pricing"
against = "mockup"
library = "/approved/libprice_example.so"
module = "price-example"
provider = "Example"
version = "1.2.0"

[[checks]]
design = "/design/Orders.xmip"
cluster = "Orders"
kind = "Xmip Application"
name = "Invoicing"
against = "actual"
node = "Inbound"
publication = "/operations/orders.toml"
max_age_seconds = 60
```

A library rule runs `xmip probe` in a separate process. The provider,
module, version and ABI conformance must match. An actual binary also
needs its matching identity in the design. The check verifies the
descriptor. It does not execute a business transaction.

A publication rule runs the Dependency Report against the saved design
and the latest publication file supplied by Operations. Use the node
whose configuration opens the Report. Each required placement must
confirm the Integration binding or the exact module version. A Module
publication rule also needs `version`. Choose `max_age_seconds` for the
site's publication cadence. The oldest required observation determines
when the indicator expires. Run the check again to refresh it.

The profile identifies which source is a mockup. Use `against = "actual"`
only for a real deployment or binary. A rule alone never verifies a name.

#### Additional resource types

The extension exports `registerResourceCheck(kind, check)` for a Report or
module adapter. Use the exact `names` from the language server reference
(for example, `Module`). The asynchronous callback receives the open document
and the reference's holder, key, optional index, name and kind (`names`).
Return `{ passed: true, against: "actual" }` or
`{ passed: true, against: "mockup" }` only after a successful check of
that specific resource in the current revision. Dispose the registration
when the adapter stops. Without a registered check, the status stays pending.
No adapter is loaded from the cluster file.

Use **Open text beside** to inspect the same unsaved document. Select a
warning or error to jump to the reported line. Each applied edit goes
through VS Code's normal Undo history. An edit from a stale canvas is
refused when the document has changed.

For read-only MCP tools in either mode, set `xmip.mcp.path` on this machine
to the absolute path of the Xmip CLI. In a trusted workspace VS Code can
then start `xmip mcp` over standard input and output. Leave the setting
empty to disable discovery. LSP sees unsaved edits. MCP tools that take
a file path see the saved file. No document text goes to MCP automatically.

In a Route, drag a Subscription from the toolbar to an eligible target,
or select the Subscription and then select the target. **All artifacts**
returns to the overview.

A Route is a Xmip Application held in the file: its routes drawn, and a
Subscription's filter edited as rows of property, operator and value in And
and Or groups, with its one line of Xmip's expression language shown as
text (`MessageType = 'Order' and not Amount > 1000`). A Receive Port, a
Receive Location and a Send Port may say `allow_large_message = true`: a
Location or Port that takes large Messages, those over a node's ceiling,
says *takes large Messages* on its box in the routes, and what that means
on hover. Prepare, Promote,
Demote and Transformation are calls to compiled units a Module declares.
The designer and the text editor are two views of one document.

A Receive or Send Location names the secret it presents with
`secret = "<name>"`: the editor suggests the key and its hover, like the
designer, says what it means. The value — a password, a key or a
certificate — is never written in the file; the node's Administration
Database keeps it, set with `xmip secret <name> --set --kind password`,
`Set-XmipSecret` or the GUI's Secrets view. A `secret` that is no secret's
name, and a key a Location does not read, are reported where they are
written. The extension reaches no node, so it suggests no secret's names.

A `.bpmn` file opens in the **Xmip Work Process designer**: a Work Process
drawn in Business Process Model and Notation (BPMN) 2.0 and saved as
standard BPMN 2.0 XML with its diagram, so other BPMN tools open it. Add
steps from the palette, drag them, connect them, and set a step's unit call,
batch, Correlation or timer and a flow's condition in the properties panel;
what keeps the design from compiling is shown on its step. The keyboard
reaches the drawing, each step and each flow too: Tab to one, and Enter does
what a click does. **Compile** writes the Work Process unit beside the
design: the crate a node loads once built, and its `[[modules]]` entry. The
crate takes Xmip's Work Process engine by path, from the Xmip working tree
`xmip-lsp` was built from, so build it on a machine that holds that tree.

The extension is a shell around `xmip-lsp`, a language server that loads the
runtime's native library and calls the same validation the Xmip desktop tool
calls. Point `xmip.server.path` at the server and `xmip.runtime.library`,
required, at the runtime's library — the full path of
`xmip_core_operate.dll`, `libxmip_core_operate.so` or
`libxmip_core_operate.dylib`; the server looks for no runtime on its own.
Both are this computer's settings, never a workspace's, since each names a
program the extension starts or loads; in Restricted Mode the extension uses
no other. `xmip.trace.server` writes the conversation with the server to the
Xmip output channel. Nothing is fetched at run time: everything the
extension uses is in its package.

Source and license: <https://github.com/xmip-io/xmip-core-gui-vscode>
