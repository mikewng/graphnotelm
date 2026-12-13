# Handoff: making the GraphNoteLM interface accessible

Goal: someone who uses only a keyboard, a screen reader, or high zoom can create, find, link, and study notes, and can use the graph view.

This list comes from code read during the 2026-12-13 session. The **Evidence** column says how each claim was checked. Work top to bottom: the order puts blockers first, then the cheapest fixes.

## State of the code when this was written

- Uncommitted work is in the tree: graph view performance (`GraphView.jsx`, `NoteGraphPage.css`, `graphLayout.js`), backend performance (`Core/`, `Infrastructure/`, tests), and the `perf/` harness. PR descriptions were drafted in the chat. Commit those changes before starting this work.
- `perf/bench-ui.cjs` drives the real desktop build in Electron, sends real keyboard and mouse input with `sendInputEvent`, and can save screenshots (`--shot=<prefix>`). Reuse it to prove keyboard paths work. See the header of `perf/run-ui.mjs` for how to start it.

## 1. Blockers: keyboard users cannot reach core features

| # | Problem | Where | Evidence | Fix |
|---|---|---|---|---|
| 1.1 | Notes in the sidebar list are `<div onClick>`. They have no `tabIndex`, no role, and no key handler, so a keyboard user cannot open a note from the list. | `components/NodeSidebar.jsx:301` (`renderNodeItem`) | Read the markup. | Render each note as a `<button>`, or use a `role="listbox"` with roving `tabIndex` and arrow keys. Enter opens the note. Shift+F10 or the ContextMenu key opens the note's menu. |
| 1.2 | The sidebar's folder and note menus open only on right-click. | `NodeSidebar.jsx` (`handleRightClick`, `handleFolderRightClick`) | Read the code. The menu itself supports arrow keys and Escape. | Open the same menu from Shift+F10 and the ContextMenu key on a focused note or folder header, and anchor it to the element's rect. Return focus to the opener when the menu closes. |
| 1.3 | The graph's right-click menu opens its submenus on `mouseenter` only, so "Add tag" and "Add relationship" cannot be reached by keyboard. | `components/GraphViewToolBar.jsx:26` (`SubmenuItem`) | Read the code. | Make each submenu trigger a `<button aria-haspopup="menu" aria-expanded>` that opens on Enter, Space, and ArrowRight, and closes on ArrowLeft and Escape. Add `role="menu"` and `role="menuitem"`, plus arrow-key movement as in the sidebar menu. |
| 1.4 | Every graph node has `tabindex=0`. On a 2,000-note graph, one Tab press past the canvas means up to 2,000 more Tab presses. | `components/GraphView.jsx:863` | Read the code. | Use one tab stop for the canvas with roving focus inside it. Arrow keys move to the nearest note in that direction, and Tab leaves the canvas. Arrows currently pan the canvas, so pan with Ctrl+arrows (or arrows while the canvas, not a note, has focus). |

## 2. Screen readers: information is visual only

| # | Problem | Where | Evidence | Fix |
|---|---|---|---|---|
| 2.1 | Errors from `showError` appear for 5 s in an element with no live region, so screen readers never announce them. | `pages/NoteGraphPage.jsx:47` | Read the code. `aria-live` appears only in GraphView, NodeEditor, NodeFlashcards, and NoteConnections. | Render the error in a `role="alert"` region. Keep it until the user dismisses it, or for longer than 5 s while it has focus or hover. |
| 2.2 | `SearchSelect`, used to pick notes and relationships in the link builder and Study Path, has no ARIA at all. | `components/SearchSelect.jsx` | `grep -c "aria-\|role="` returns 0. | Use the combobox pattern: `role="combobox"`, `aria-expanded`, `aria-controls`, a `role="listbox"` of `role="option"` elements, and `aria-activedescendant`. Up and Down move through the options, and Enter selects one. |
| 2.3 | The segmented toggles in Study Path show their state only through a CSS class. | `components/StudyPathPanel.jsx` (`Segmented`) | `grep -c aria-pressed` returns 0. | Add `aria-pressed`, or use `role="radiogroup"` and `role="radio"` like `DirectionToggle` in `ManageTypesOverlay.jsx`. |
| 2.4 | Modal dialogs have no focus trap and may not restore focus when they close. | `components/Modal.jsx` | The file mentions focus once. Unverified beyond that. | Trap Tab inside the dialog, focus the first field or the confirm button, close on Escape, and return focus to the opener. Prefer the native `<dialog>` with `showModal()`, which provides most of this. |
| 2.5 | The graph has no text alternative. Relationship names appear only in hover tooltips and edge labels. | `GraphView.jsx` (link `mouseover` tooltip, `highlight`) | Read the code. | When a note has focus, announce its links in one live region, for example "Calculus. 3 links: requires Algebra, related to Geometry". Add an "Outline" view that lists every note with its links as nested lists, built from the same data as `NoteConnections.jsx`. This also helps sighted users of large graphs. |

## 3. Meaning carried by colour or hover alone

| # | Problem | Where | Fix |
|---|---|---|---|
| 3.1 | Tags and relationship types are told apart mainly by colour, in the graph, the sidebar dots, and the legend. | `GraphView.jsx`, `NodeSidebar.jsx` (`note-dot`), `utils/typeColors.js` | Show the name next to the colour wherever it's used (sidebar tooltip, graph hover card). Give relationship types a line pattern as well as a colour (for example dashed for "part of"). Check every palette colour against both themes at 3:1 for graphics. |
| 3.2 | Link direction depends on a 6 px arrowhead, and two-way links are shown only by the missing arrowhead. | `GraphView.jsx` markers, `NoteGraphPage.css` `.graph-arrow` | Scale the arrowhead with zoom, or draw it at the middle of the link. Name the direction in the focus announcement (2.5). |
| 3.3 | At rest, links are drawn at 20–38% opacity, and dimmed ones at 4–6%. | `NoteGraphPage.css` (`--link-rest`, dim rules) | Offer a "High contrast" toggle in Settings that raises the resting opacity and thickens strokes. Respect `prefers-contrast: more` automatically. |

## 4. Reading, zoom, and motion

| # | Problem | Where | Evidence | Fix |
|---|---|---|---|---|
| 4.1 | Much text is set in 9–11.5 px fixed sizes, in about 50 rules. | `pages/*.css`, `components/*.css` | `grep` found 1 × 9px, 3 × 9.5px, 5 × 10px, 11 × 10.5px, 12 × 11px, 15 × 11.5px. | Move UI text to rem, with a 12 px floor for anything readable. Add an app-wide text-size setting under Settings, Misc, that sets the root font size. Electron's Ctrl+plus zoom should also work. Check it isn't disabled in `desktop-executable/index.js`. |
| 4.2 | Only GraphView and `NoteEditor.css` honour `prefers-reduced-motion`. Panels slide in, menus fade (`modalFadeIn`), and the graph's layout glide animates. | `SidePanel.jsx`, `NoteGraphPage.css` animations, `GraphView.jsx` glide | `grep -rl prefers-reduced-motion` returns only those two files. | Add one global `@media (prefers-reduced-motion: reduce)` block in `app.css` that turns off transitions and animations. In GraphView, skip the glide and jump to the result when reduced motion is set. |
| 4.3 | Several hover targets are small: folder action buttons are 11–13 px icons, and the chip "×" buttons are 12 px. | `NodeSidebar.jsx` `folder-action-btn`, `NoteConnections.jsx` `lk-chip-remove` | Read the code. | Make each target at least 24 × 24 px (WCAG 2.5.8), even if the icon stays small. Show folder actions on `:focus-within`, not only on hover. |

## 5. Smaller fixes

- The custom title bar (`components/TitleBar.jsx`) needs labelled buttons and must stay in the tab order. Check this.
- Every icon-only button needs an `aria-label`. Most have one. Audit with `grep -n "<button" -A3 | grep -v aria-label` and fix the rest.
- Headings: each page needs one `h1`, with no skipped levels. The editor's note title should be the `h1`.
- Language: set `<html lang="en">` in `graphnotelm-fe/index.html` if it's missing.
- Focus styles: check that every interactive element shows a visible `:focus-visible` ring in both themes. Several components set `outline: none`. One example is `.graph-node`, which draws its own ring. Check the others replace it too.

## How to verify each fix

1. Use the keyboard only. Unplug the mouse, then create a note in a folder, link it to another note, open the graph, find the note, and start a review. Every step must be possible.
2. Use a screen reader. NVDA is free on Windows. Repeat step 1 and confirm that every control announces its name, role, and state.
3. Run an automated check. Add `axe-core` to the vitest suite for the main components (`NodeSidebar`, `NoteConnections`, `ManageTypesOverlay`, `StudyPathPanel`). The render-test pattern is in `components/NodeSidebar.test.jsx`. Fail the test on any serious violation.
4. Script the keyboard path. Extend `perf/bench-ui.cjs`, or write a sibling script, that drives the keyboard flow in step 1 with `sendInputEvent` key events and fails if a step can't complete. That gives a check someone can rerun.

## Note page: move linked notes and flashcards into a toggled side panel

**Status: done (2026-12-13, uncommitted).** It was checked in the real desktop build with a scripted Electron run. Every toggle, tab and focus step below behaves as specified, and opening the Assistant closes the panel. Where the build differs from the plan:

- **No keyboard shortcuts.** TipTap's text-align extension already uses Ctrl+Shift+L (align left), so the proposed shortcuts would collide. Pick new keys if shortcuts are still wanted.
- **The panel pushes the note aside.** Where the editor runs under it, the editor is padded by the panel's width. In a narrow editor, such as the graph's split view, it overlays the note instead.
- **The open tab is not remembered between notegraphs.** The panel stays open as you move between notes, but every notegraph opens with it closed. You asked for this after a restored panel failed to shift the editor. That bug is also fixed: the editor now remeasures when the selected note changes.
- **The panel's width is not remembered.** `SidePanel` resets to 420 px each visit.
- **In a narrow panel the neighbourhood map is hidden.** A container query hides it below 520 px. The link lists show the same links.
- Code is in `NodeEditor.jsx` (buttons and panel), `NoteGraphPage.jsx` (`notePanel` state and right-edge turn-taking), and `NoteConnections.jsx` (collapse header removed). `NodeFlashcards.jsx` gained `onCountChange` and `SidePanel.jsx` gained `onWidthChange`. A render test for the toggle is still missing.

The original plan follows.

You asked for this change. It also helps accessibility, because a shorter note page takes less scrolling and fewer tab stops.

**Problem.** Every note shows two long sections under the text: **Linked notes** (`<NoteConnections>`, `components/NodeEditor.jsx:681`) and the flashcards section (`<NodeFlashcards>`, `NodeEditor.jsx:709`). On a single note, the writing area competes with a neighbourhood map, link lists, a link builder, and a card editor.

**What already exists.**

- The tag row (`.doc-tags`, `NodeEditor.jsx:634`) ends with the button `doc-links-summary` (`NodeEditor.jsx:664`). It shows "X out · Y in" and scrolls down to the links section through `jumpToConnections` (`NodeEditor.jsx:364`).
- Whether the links section is open is remembered in `localStorage` under `graphnotelm:connectionsOpen` (`connectionsOpen`, `NodeEditor.jsx:356`).
- The right edge of the page already holds the **Assistant** and **Study Path** panels. They take turns: opening one closes the other (`NoteGraphPage.jsx:404`).
- `hooks/useResizable.js` already makes side panels resizable.

**Design.** The user leaves this decision to us. This is the recommendation.

1. Stop rendering `NoteConnections` and `NodeFlashcards` under the note. The note page shows only the title, the tag row, and the text.
2. Put two icon buttons in the tag row, side by side:
   - **Links**: the existing "X out · Y in" button, keeping its count.
   - **Flashcards**: a new button with a card icon and the card count, plus "· N due" when cards are due. Use the same data as `NodeFlashcards`.
3. Either button opens one **note panel** on the right of the editor. The panel has two tabs, **Links** and **Flashcards**. The button you click picks the tab.
4. The panel works as a toggle:
   - Clicking a button whose tab is showing closes the panel.
   - Clicking the other button, or the other tab, switches tabs without closing.
   - Escape closes the panel and returns focus to the button that opened it.
5. The panel takes part in the right-edge turn-taking. Opening it closes **Assistant** and **Study Path**, and opening either of those closes it. Add it to the logic at `NoteGraphPage.jsx:404`; don't add a second rule.
6. Remember the open tab, or closed, in `localStorage`. Replace `graphnotelm:connectionsOpen` with one key, for example `graphnotelm:notePanel` = `links` | `cards` | `closed`, so the panel stays the same as you move between notes. Delete the old key's code in the same change.
7. Make the panel resizable with `useResizable`, from 300 px to 560 px wide, and remember the width.
8. In the graph's split view, where the editor is narrow (`renderSplitPanel` in `NoteGraphPage.jsx`), open the panel as an overlay over the editor instead of beside it.
9. Draft notes keep the panel. Their links are still saved when the note is created. The Flashcards tab shows "Save the note to add flashcards" until then, if `NodeFlashcards` can't run on a draft.

**Shortcuts.** Ctrl+Shift+L opens or closes Links, and Ctrl+Shift+F does the same for Flashcards. Check that neither clashes with TipTap, the editor library. List both in the buttons' tooltips.

**Accessibility requirements**, which tie in with sections 1 and 2:

- Each button has `aria-expanded` and `aria-controls` pointing at the panel. Its label includes the count, for example "Links, 3 out and 2 in".
- The tabs use `role="tablist"`, `role="tab"` with `aria-selected`, and `role="tabpanel"`. Left and Right arrow keys move between tabs.
- When the panel opens from a button, focus moves to the active tab. When it closes, focus goes back to the button.
- Opening the panel never moves the text cursor or the scroll position of the note.

**Files.** `components/NodeEditor.jsx` (buttons, removing the two sections), a new `components/NotePanel.jsx` (the tabs and their contents), `pages/NoteGraphPage.jsx` (right-edge turn-taking, render location), and `components/NoteEditor.css`. `NoteConnections.jsx` and `NodeFlashcards.jsx` should need only small changes. Their `open` and `onToggle` collapse props go away, because the panel replaces them.

**Tests.** Extend `components/NoteConnections.test.jsx`, or add `NotePanel.test.jsx` with the same render pattern. Check that the buttons open the right tab, that clicking the active button closes the panel, that Escape returns focus, and that opening the panel closes the Assistant.

## Separate check: JSON export and import after this session's backend changes

This item is not about accessibility. Check it before the next release, because this session changed what the backend stores.

Export is `NoteGraphService.ExportNoteGraphAsJSON` (`Core/Services/NoteGraphService.cs:326`). It builds a `NoteGraphDocumentREADONLY` from the tags, folders, relationship types, all notes, and their flashcards. Import is `ImportNoteGraphFromJSON` in the same file.

| # | What changed | Status | What to check or do |
|---|---|---|---|
| 6.1 | Relationship types gained `IsBidirectional` (two-way types). | Probably fine. Not tested. Export copies `graphData.Relationships` as stored, so the flag is serialized. | Export a graph with a two-way type, then import it, and confirm the type is still two-way. Confirm that a file exported before this change imports with every type as one-way (the flag defaults to `false`). Add a round-trip test in `NoteGraphServiceTests.cs`. |
| 6.2 | A pair of notes linked both ways round by the same two-way type is meant to be stored once. Editing a type into two-way merges such pairs (`NoteGraphRelationshipService.MergeReciprocalLinks`). | Gap. Import doesn't merge. A hand-edited or older file can import with A→B and B→A on one two-way type. The UI hides the duplicate (`utils/links.js` `splitLinks`), but both rows stay stored. | Run `MergeReciprocalLinks` for each two-way type during import, before the notes are saved. |
| 6.3 | Graph positions now live in the `GraphLayouts` table, keyed by graph, layout name, and note ID. | Not exported. An imported graph lays itself out from scratch. | Decide whether layouts belong in the file. They probably do, since import keeps note IDs. To add them, put an optional `Layouts` field (`{ natural: [...], compact: [...] }`) in `NoteGraphDocumentREADONLY`, fill it from `IGraphLayoutRepository.GetByGraphAsync`, and write it back with `SaveManyAsync` on import. An older file without the field must still import. |
| 6.4 | Import now saves all notes in one transaction (`SaveManyAsync`). | Changed failure behaviour. If saving the notes fails, no notes are written. The graph's metadata and document are saved before the notes, so a failed import may leave an empty graph in the list. | Confirm by making the note insert fail in a test. If an empty graph remains, delete it in the `catch` block, or write metadata, document, and notes in one unit. |
| 6.5 | Review progress: each note's memory state (`Metadata.Memory`) is inside the exported note. | Partial. The `ReviewLog` history is not exported. | Decide whether history belongs in the file. The README says exports keep "review progress". That's true of the current state, not the history. Make the README say which. |
| 6.6 | Flashcards are exported in `CreatedAt, CardId` order, and import gives cards fresh IDs. | The order differs between exports of the same graph. Found by the backend agent. This predates this session. | Sort exported cards by note and then by front text, so two exports of the same graph diff cleanly. |
| 6.7 | Images in note bodies point at the source graph's image URLs. | Guess. Not checked this session. | Export a graph that has images, import it, delete the original graph, and check that the images still load. If they don't, export the image bytes (or IDs) and re-create them under the new graph. See `LocalImageRepository` and `components/NoteImageExtension.js`. |

To verify, add one round-trip test that seeds a graph with every stored feature, exports it, imports the result, and asserts that the two graphs match field for field. The features are a two-way type, folders with `Order`, pinned notes, memory states, flashcards, and (if 6.3 is done) layouts. The same-data comparison scripts the backend agent wrote are in `C:\Users\wangz\AppData\Local\Temp\claude\s\368866016438\scratchpad\agent-backend\verify.mjs`. That is a temporary folder, so copy anything worth keeping.

## Suggested order

1.1 and 1.2 (sidebar keyboard access), then 2.1 (errors announced), 2.2 (combobox), and 1.3 (graph menu). These unblock the core flows for keyboard and screen-reader users. Next 4.2 and 4.1 (motion, text size), which are cheap and global. Then 1.4 and 2.5 (graph keyboard model and text alternative), which are the largest pieces and best designed together. The colour and contrast items (3.x) come last.
