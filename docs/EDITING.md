# Editing: `contenteditable` and typing

A proposal, nothing of it is built. The owner of the core has reviewed the core's part, and its sizes are theirs.

Text fields work today: the focused `<input>` or `<textarea>` is an AppKit text view, which brings the caret, input methods, undo and spell checking. An editor such as Slate can't use that. It draws its own elements, with bold words, links and pictures between the text, and wants to decide what each key does.

What the editors need was read in their source, not tried:

| Editor | Commit |
| --- | --- |
| Lexical | facebook/lexical 487a614 |
| ProseMirror | ProseMirror/prosemirror-view ca4c78e |
| Slate | ianstormtaylor/slate 4ba7a45 |

## What the editors do

**Slate** cancels almost every `beforeinput` and changes its own document. It lets the browser insert only a single letter or space in the middle of plain text. It moves by character itself, finds word and line ends for deleting itself, and keeps its own undo. Up, Down and mouse clicks are the browser's.

**Lexical** also works from `beforeinput`, and lets the browser insert plain text where the format does not change. For deleting and moving it often asks the browser where the next character, word or line ends, with `Selection.modify`. It can't work without that.

**ProseMirror** ignores `beforeinput`, apart from one case for Android. It handles some keys in `keydown` and `keypress`, lets the browser change the DOM for the rest, and reads the change with a `MutationObserver`. So the browser's own typing and deleting inside a paragraph has to be right. It also measures text, to find the end of a line.

## `inputType` values

"Yes" means the editor has code for the value on a Mac.

| Value | Slate | Lexical | Sent for |
| --- | --- | --- | --- |
| `insertText` | yes | yes | A typed character |
| `insertParagraph`, `insertLineBreak` | yes | yes | Return, Shift-Return |
| `deleteContentBackward`, `deleteContentForward` | yes | yes | Backspace, Delete |
| `deleteWordBackward`, `deleteWordForward` | yes | yes | With Option |
| `deleteSoftLineBackward`, `deleteSoftLineForward` | yes | yes | Command-Backspace, Control-K |
| `insertFromPaste`, `deleteByCut` | yes | yes | Paste and cut. Agreed for text fields already |
| `insertCompositionText` | yes | yes | Each step of an input method. Can't be cancelled |
| `insertReplacementText` | yes | yes | Accepting a spelling suggestion |
| `historyUndo`, `historyRedo` | yes | yes | Undo and Redo in the Edit menu |
| `formatBold`, `formatItalic`, `formatUnderline` | no | yes | Lexical handles the keys as well, so these can wait |

Later, or never on a Mac: `insertFromDrop` and `deleteByDrag` (need drag and drop), `insertFromComposition`, `deleteByComposition` and `deleteCompositionText` (Safari's way of ending a composition), `insertFromYank`, `insertTranspose`, `deleteHardLine…`, `deleteEntireSoftLine`, `deleteContent`.

ProseMirror needs none of them. It needs `keydown` with `keyCode`, `keypress` with `charCode`, and correct changes in the DOM.

Slate and Lexical both check for `InputEvent.prototype.getTargetRanges` when they load. Without it they fall back to other code paths.

## Who does what

The core turns keys into intentions and knows where text is on the screen. The DOM changes the document. The core never edits the text of a `contenteditable` element, which is the difference from a text field.

A typed letter:

1. `keydown` goes to the page. If the page prevents it, nothing else happens.
2. macOS turns the key into text or a command, with the user's keyboard layout and input method.
3. The core sends `beforeinput` with the type, the text and the range it affects.
4. If the page does not prevent it, the DOM makes the change, moves the selection and sends `input`.
5. The changes reach the core as ops, as for any other change. The core applies them after the event has returned.

### DOM

| Part | Lines, estimated |
| --- | --- |
| `isContentEditable`, inherited, with `false` islands. Focus on click and Tab, for the outermost editable element | 25 |
| `getTargetRanges`, `StaticRange`, `DataTransfer` as a class | 40 |
| Ranges that move when the tree changes. Today a `Range` keeps its old points, so the caret would be wrong after every edit | 50 |
| Default changes: insert text, delete a range, join two blocks, split a block, insert `<br>` | 150 |
| `Selection.modify`, `caretPositionFromPoint`, `caretRangeFromPoint` | 40 |
| `getClientRects` for part of a text. Today it returns the box of the whole text | 25 |
| Composition: events, putting the text in, taking it out again | 70 |

The default changes for one text node are about 40 of those 150 lines. Joining and splitting blocks is needed for ProseMirror and for plain `contenteditable`. Slate and Lexical do it themselves.

All of it goes into the bundle of every app: about 400 lines, my guess is 5 to 7 KB minified. If that is too much, it can be loaded only by apps whose code contains `contenteditable`.

### Runtime

Close to nothing: new classes on `window`, and React's composition events. `keypress` is sent already. `navigator.userAgent` names neither Chrome nor WebKit. Slate and ProseMirror read it to work around bugs, so with ours they take the path without workarounds. That fits only if our events come in the standard order.

### Core

| Part | Lines, estimated |
| --- | --- |
| **Questions from the DOM**: the text position at a point, the rectangles of a range, and where a move by character, word or line would end. The first exists for the mouse, and so do the ends of words and lines. Moving does not | 150 |
| **The caret**: drawn at a collapsed selection in an editable element, blinking, in `caret-color`, also in an empty paragraph. A new property `edit` says where a caret may be | 80 |
| **Keys**: the page's view takes part in macOS text input (`NSTextInputClient`), which doesn't disturb the text fields. Commands such as `deleteWordBackward:` become `beforeinput` with a type and a range. For arrows the core moves the selection and reports it as after a mouse drag. Up and Down keep their column | 150 |
| **Input methods**, see below | 130 |

The questions come first, because the keys need the same moves.

An element with `contenteditable="false"` inside the text, such as a mention or a picture, counts as one character. An arrow at its edge jumps to its other side, Shift with the arrow selects it, and Backspace deletes it. The caret never goes inside. This is what I expect from Chromium, to be compared before it is built. Slate and Lexical handle some of these keys themselves and prevent them first.

## Input methods and dead keys

Option-E then E gives é. Japanese and Chinese work the same way, with more steps. The text in progress is in the document and underlined, and must not reach the page as finished typing.

1. First step: `compositionstart`.
2. Each step: `beforeinput` with `insertCompositionText`, `compositionupdate`, the new text in the DOM, `input`.
3. End: `compositionend` with the final text. An empty text means it was cancelled.

Keys pressed meanwhile have `keyCode` 229 and `isComposing`. macOS needs answers during this: the text around the caret, and the rectangle where the list of candidates should open. The core can answer both from its own copy of the text, but that copy is one step behind until the page's ops are applied. So after each step the core first applies them, as it does for paste today, and then tells macOS that the position has changed. Otherwise the candidate list opens in the old place.

The hard part is a page that rewrites the paragraph in the middle of a composition. If the text node with the text in progress goes away, the core has to end the composition, or the next step would go to the wrong place.

## Undo

All three editors keep their own history, and take Command-Z in `keydown` or by a key binding. So the core keeps no undo list for `contenteditable`. Undo in the Edit menu sends `historyUndo`, and does nothing by default. Plain `contenteditable` without an editor therefore has no undo at first. A list for that case would be about 80 more lines in the DOM.

Text fields keep AppKit's undo.

## Clipboard

Paste carries plain text only, as decided. Copying inside these editors normally puts HTML or a format of their own on the clipboard as well, so bold text comes back plain, and Slate loses its structure. Changing that is a decision for later. It widens what a page can read from the clipboard.

## The smallest first step

Make **Slate** usable for text without input methods. It needs the least from us, because it computes most edits itself:

- DOM: `isContentEditable` and focus, `getTargetRanges`, `StaticRange`, `DataTransfer`, moving ranges, and inserting text into one text node. About 150 lines.
- Core: moves, the `edit` property, the caret, keys to `beforeinput` for the first five rows of the table, arrows and clicks. That is the first three rows of its table, about 380 lines.
- No `Selection.modify`. Slate uses it only for Option-arrows and falls back to its own rule without it.

It is done when Slate's rich text example, unmodified, lets you click into the text, type, delete, press Return, make a word bold, undo, and move with all four arrows, in the real program. Dead keys would not work yet, which is a real gap for many European keyboards, so composition comes next.

Then, in this order:

1. **Composition**, because without it many people can't write their own language.
2. **Lexical**: `Selection.modify` and the core's question for moves.
3. **ProseMirror**: deleting, joining and splitting in the DOM, and rectangles for part of a text. This also makes plain `contenteditable` work.
4. Spelling suggestions, drag and drop, more clipboard formats.

## Not verified

- No editor has run on Dominion. The list comes from reading their input code, and other parts of them may need more.
- The order of composition events is from the specification and the editors' comments. It should be recorded in Chromium with Playwright, or by hand for real input methods, before it is built.
- Line counts and the bundle size are guesses.
- Right-to-left text and vertical text were not looked at.
