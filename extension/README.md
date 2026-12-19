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
The FFPD canvas and dedicated visual editors remain development work.

A `.xmip` file opens in the **Xmip cluster designer** by default. Use VS Code's
**Reopen Editor With... → Text Editor** to edit its TOML directly, or
**Xmip: Open in the cluster designer** to return. The designer is titled by
the short name the file declares, with a tooltip
saying the rest: a view per
artifact — Cluster, Node, Party, Module, Receive Port, Receive Location,
Send Port, Send Location, Send Port Group, Prepare, Promote, Demote, Route,
Transformation, Work Process — chosen by kind, then entry, each entry's
values edited in place and what may be set on it offered, every key with
what it means as its tooltip.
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
