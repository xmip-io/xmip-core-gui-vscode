// The requests the extension sends xmip-lsp, each declared once with what it
// takes and what it answers (vscode-languageclient's RequestType), so a
// method's name and its shapes are written in one place. What an answer
// holds is the server's: the designers pass most of it to their webview
// whole, and the commands show it as the server sent it.

import { RequestType } from "vscode-languageclient/node";

/** A document as a request names it. */
export interface DocumentNamed {
  readonly textDocument: { readonly uri: string };
}

/** A document named, with its text as it is now. */
export interface DocumentText extends DocumentNamed {
  readonly text: string;
}

/** A designer's request the server refused, answered as its result. */
export interface Refusal {
  readonly refused: string;
}

interface Position {
  readonly line: number;
  readonly character: number;
}

/** What an edit request answers: the one text edit that makes the change. */
export interface TextEdit {
  readonly range: { readonly start: Position; readonly end: Position };
  readonly newText: string;
}

/** What `xmip/validate` answers: the runtime's own report, whole. */
interface Validation {
  readonly status: number;
  readonly valid: boolean;
  readonly report: string;
  readonly runtime: string;
}

/** One answer a question offers: what the developer reads, what is sent. */
interface Option {
  readonly label: string;
  readonly value: string;
}

/** What a new entry cannot be without, beyond its name. */
export interface Question {
  readonly key: string;
  readonly kind: string;
  readonly options: readonly Option[];
}

/** What the server needs to add an entry, as it sent it. */
export interface AddArguments {
  readonly uri: string;
  readonly title: string;
  readonly questions: readonly Question[];
  readonly [more: string]: unknown;
}

/** A place a new entry may be added. */
interface Place {
  readonly label: string;
  readonly arguments: AddArguments;
}

/** One way to delete an entry: alone, or with what names it. */
export interface Choice {
  readonly title: string;
  readonly command: string;
  readonly arguments: unknown;
}

/** What the server needs to rename an entry, as it sent it. */
export interface RenameArguments {
  readonly uri: string;
  readonly name: string;
  readonly title: string;
  readonly [more: string]: unknown;
}

/** An entry that may be renamed or deleted. */
interface Listed {
  readonly label: string;
  readonly description: string;
  readonly choices: readonly Choice[];
  readonly rename: RenameArguments;
}

/** A compiled unit's file, by its path in the unit's folder. */
interface UnitFile {
  readonly path: string;
  readonly text: string;
}

/** What a compile answers: the unit's folder, named for its crate, and its files. */
interface Compiled {
  readonly crate: string;
  readonly files: readonly UnitFile[];
}

/** An answer the extension passes on whole. */
export type Answer = object;

/** A designer's answer: what it asked for, or the server's refusal. */
type Answered<R> = R | Refusal;

/** The cluster's file asked for its views, named as the editor names it. */
interface ViewsAsked extends DocumentText {
  /** The file keeping where its parts stand. */
  readonly places: string;
  readonly file: string;
  /** What is drawn: the design, or what runs where. */
  readonly view: string;
}

/** What was done on the canvas, asked what it writes. */
interface GestureAsked extends DocumentText {
  readonly places: string;
  readonly view: string;
  readonly gesture: unknown;
}

/** What a gesture makes: a text edit, new places, or text for the clipboard. */
interface Gestured {
  readonly edit?: TextEdit;
  readonly places?: string;
  readonly selected: readonly string[];
  readonly naming?: string;
  readonly clip?: string;
}

/** A Work Process asked for its ports: by its part, or by the drawing it is of. */
interface PortsAsked extends DocumentText {
  readonly places: string;
  readonly of:
    | { readonly id: string }
    | { readonly file: string; readonly process: string };
}

/** A design asked to be given to its cluster's nodes, each its slice beneath the folder. */
interface PublishAsked extends DocumentText {
  readonly directory: string;
}

/** A document asked to take one of the webview's edits. */
interface EditAsked extends DocumentText {
  readonly edit: unknown;
}

/** A design asked to compile, from its file, into the module named. */
interface CompileAsked extends DocumentText {
  readonly design: string;
  readonly module: string;
}

/** A filter's rows asked for their text. */
interface TextAsked {
  readonly structure: unknown;
}

/** A filter's text asked for its rows. */
interface StructureAsked {
  readonly filter: string;
}

export const validate = new RequestType<DocumentText, Validation, void>("xmip/validate");
export const places = new RequestType<DocumentNamed, readonly Place[], void>("xmip/places");
export const entries = new RequestType<DocumentNamed, readonly Listed[], void>("xmip/entries");

export const views = new RequestType<ViewsAsked, Answered<Answer>, void>("xmip/views");
export const edit = new RequestType<EditAsked, Answered<TextEdit>, void>("xmip/edit");
export const gesture = new RequestType<GestureAsked, Answered<Gestured>, void>("xmip/gesture");
export const ports = new RequestType<
  PortsAsked,
  Answered<{ readonly ports: Answer | null }>,
  void
>("xmip/ports");
export const publish = new RequestType<
  PublishAsked,
  Answered<{ readonly nodes: readonly string[] }>,
  void
>("xmip/publish");
export const filterText = new RequestType<TextAsked, Answered<Answer>, void>("xmip/filterText");
export const filterStructure = new RequestType<StructureAsked, Answered<Answer>, void>(
  "xmip/filterStructure",
);

export const processView = new RequestType<DocumentText, Answered<Answer>, void>("xmip/process");
export const processEdit = new RequestType<EditAsked, Answered<TextEdit>, void>("xmip/processEdit");
export const processCompile = new RequestType<CompileAsked, Answered<Compiled>, void>(
  "xmip/processCompile",
);
