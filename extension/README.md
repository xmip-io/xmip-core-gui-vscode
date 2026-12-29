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

The canvas looks as the Topology view of Operations does: the same boxes,
frames, lines, colors and legend, in VS Code's light and dark themes. It
draws the open design, never live traffic. A yellow dashed box marked `?` is
**unresolved**: it lacks something or names something that does not exist. A
red box marked `!` has a problem the runtime reports. Hover over it, or select
it, to read what it is. The problems are listed under the canvas. Select one
to jump to its line in the text.

A Party that sends to an integration stands outside it to the left, one that
something is delivered to outside it to the right, and one that does both on
both sides. It is one Party: rename or delete either box and both follow.

### The Toolbox and the Properties

The canvas has the whole editor. The **Toolbox** and the **Properties** are
views of VS Code's own, as Visual Studio's are: the Toolbox opens in the side
bar at the left and the Properties in the one at the right. Drag the title of
either to place it elsewhere: in the other side bar, or in the panel beneath.
**Toolbox** and **Properties** at the top of a designer show or hide them, and
so do **Xmip: Show or Hide the Toolbox** and **Xmip: Show or Hide the
Properties** in the Command Palette, to which keys can be given. VS Code
remembers where they stand.

Both follow the designer in front, a cluster's or a Work Process's, and say so
where none is open. Escape in either gives the keyboard back to the canvas.

### The tools

The Toolbox holds what the design can take: the kinds of parts,
every transport the runtime carries, and the Contracts and Work Processes of
the design. The field at the top searches them. Drag a tool onto the canvas.
Every place that takes it is lit and the others are dimmed. Dropped, the part
is made at once under a free name, and the name is selected for typing over:
Enter keeps it, Escape keeps the free name. Dropped where nothing takes it,
the part is still made and marked as unresolved, to be connected later.

A transport dropped on a Receive Port or a Send Port makes a Location of that
transport there. The settings it requires are marked in the properties until
they are given.

Double-click a tool, or Tab to it and press Enter, to make the part at the
selected part, or in the middle of the canvas.

### Lines

Point at a Receive Port or a Work Process and drag from the dot at its edge to
a Work Process, a Send Port or a Send Port Group. The line is a Subscription.
Select the line to give its filter in the properties, as rows of property,
operator and value in And and Or groups, or as text with **As text**, and
choose **Apply filter**. An empty And group matches every Message. Drag an end
of the selected line to another part to lead it there; its filter stays.

A Subscription names no source in Xmip: its filter is asked of every Message
published in the integration, wherever the line is drawn from. Where the
canvas cannot tell a source, the line starts at **Published Messages**.

### Finding

Ctrl+F, or a click in **Find in the design**, finds what is on the canvas by
its name, its kind, its transport or a Subscription's filter. What is typed
lights everything it finds, dims the rest and says how many there are. Enter
goes to the next one, the best named first, selects it and brings it near
enough to read; Shift+Enter goes to the one before. Escape leaves the search
with what was found selected. It finds in the design and on the nodes alike.

### Moving, copying and undoing

Drag parts to where they are wanted. The places are kept beside the design, in
`<name>.canvas.toml`, never in the `.xmip` file. **Arrange** places every
part anew. Drag over the empty canvas to select several parts; Shift+click
adds one. Drag with Space held, or with the middle button, to pan. Ctrl and
the wheel zoom, and **Fit** shows the whole design.

Undo and redo are VS Code's own, from the keys and from the **Edit** menu, and
one gesture is one step. A move changes no text, but it is a step of the
design's all the same, so the design is marked as unsaved after it.

### The nodes

**Nodes** at the top shows what runs where: a frame for each node, by the roles
it declares, and in it what the node receives, works on and sends. Drag a part
to another node's frame, or choose the node under **Runs on** in the
properties. Delete takes the part off its node and never out of the design.
**Design** goes back.

A file that binds nothing to a node leaves the choice to Xmip, and the frames
show it. The first part you drag writes a binding for every part where it
stands, so nothing else moves. What no node takes stands under **On no node
yet**, with why.

### A Work Process opened in place

Double-click a Work Process, or select it and press O. Its drawing opens where
the canvas was, and the top shows the cluster and the Work Process. Choose the
cluster's name, or press Escape, to go back.

The drawing is the `.bpmn` file beside the design, or in a folder beneath it,
whose process has the name in the Work Process's `unit`. Where there is none,
**Draw it** begins one and **Choose a drawing…** takes one that is there; the
choice is kept in `<name>.canvas.toml`. A change to the drawing is saved as it
is made, and undone with the design's own Undo.

### Publishing

**Publish** writes each node's signed slice to
`<folder>/<node>/node.xmip`, the folder being the full path in the setting
`xmip.slice.directory` of this computer. It is all of them or none: while a
problem is left nothing is written, and the problems are listed. What is still
open is no problem in itself, and is told as information.

| Key | On the canvas |
| --- | --- |
| Arrows | Select the next part that way. Shift adds it to the selection. |
| Ctrl+arrow | Move the selected parts. With Shift, further. |
| Enter | Go to the properties; Escape comes back. |
| F2 | Rename. Every reference follows. |
| O | Open the selected Work Process's drawing. Escape leaves it. |
| L | Draw a line: arrows choose where to, Enter joins, Escape leaves it. |
| Delete | Delete what is selected, with the references to it. |
| Ctrl+F | Find a part. Enter goes to the next, Shift+Enter to the one before. |
| Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+A | Copy, cut, paste, select all. |
| Ctrl+Z, Ctrl+Y | Undo, redo. |
| A | Arrange. |
| +, -, Home | Zoom in, zoom out, fit. |

On macOS, Cmd takes the place of Ctrl.

### Properties

The Properties edit the selected part in place: its name, the values
it has and those it may be given, each with its meaning on hover. For a Party
identity you can switch from Incoming to Both in place. Only the Secret
reference belongs in the file. **Settings…** at the top opens the sections
that belong to the cluster and to no part.

An incomplete design is still ordinary TOML. Save it and commit it with
Git whenever useful. No separate draft section or file is required.
Machine provisioning and signed slice delivery are independent of Save.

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

Use **Open text beside** to inspect the same unsaved document. An edit from
a canvas older than the document is refused.

For read-only MCP tools in either mode, set `xmip.mcp.path` on this machine
to the absolute path of the Xmip CLI. In a trusted workspace VS Code can
then start `xmip mcp` over standard input and output. Leave the setting
empty to disable discovery. LSP sees unsaved edits. MCP tools that take
a file path see the saved file. No document text goes to MCP automatically.

A Receive Port, a Receive Location and a Send Port may say
`allow_large_message = true`: a Location or Port that takes large Messages,
those over a node's ceiling, says so on hover. Prepare, Promote, Demote and
Transformation are calls to compiled units a Module declares.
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
steps by dragging them from the Toolbox, drag them, connect them, and set a step's unit call,
batch, Correlation or timer and a flow's condition in the Properties;
what keeps the design from compiling is shown on its step. The keyboard
reaches the drawing, each step and each flow too: Tab to one, and Enter does
what a click does, and goes on to the Properties of what is chosen already. A design that holds no diagram is arranged from top to
bottom, what branches off to the right, and the arrangement is written into the file
the first time you change the drawing; opening it writes nothing. **Compile** writes the Work Process unit beside the
design: the crate a node loads once built, and its `[[modules]]` entry. The
crate takes Xmip's Work Process engine by path, from the Xmip working tree
`xmip-lsp` was built from, so build it on a machine that holds that tree.

Left and right of the drawing stand the **ports** of the Work Process. A port
is a container of Subscriptions: under **Receives** those that lead to the Work
Process, from a Receive Port or another Work Process; under **Publishes** those
that take what it publishes, to a Send Port, a Send Port Group or another Work
Process. **Add a port…** creates the Subscription in the cluster's design as
you choose what is at its end; **Choose later** leaves the port open, and the
Toolbox's two ports do the same. What is open is marked, and a port without
an end keeps the design from being published. Choose a port or a Subscription to
change its end, its name and its filter in the Properties. A new Subscription
takes every Message until its filter is set; the source only says where it is
drawn from, and the filter alone decides what it takes. **Not assigned** holds
the Subscriptions the design names no publisher for; choose one to say it is
this Work Process.

A `.bpmn` file opened by itself shows the ports of the Work Process that runs
it, from the cluster design beside it or in a folder above it in the
workspace. A change to a port is saved in that design, unless the design is
open with changes of its own, which you then save yourself.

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
