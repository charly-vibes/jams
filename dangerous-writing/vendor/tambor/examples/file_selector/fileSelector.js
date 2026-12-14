// Purpose: the file-selector example — the acceptance port of membrane's
//   src/membrane/example/file_selector.clj.
// Responsibilities: itemRow draws one item row — a horizontal layout of
//   a non-interactive checkbox translated by (5, 5), a 5 px spacer and
//   the name label — and its pointer down returns the built-in update
//   of its selected? path with logical not; itemSelector shows a
//   textarea bound to the filter, then the case-insensitively matching
//   rows, each wrapped in an on-update intercept that replaces the
//   row's built-in update with one update of the selected path that
//   removes the name if present and adds it otherwise; fileSelector is
//   the runner: a headless app over the item-selector whose stop reads
//   the final selection from the state, as file-selector does.
// Rationale: openspec/specs/example-file_selector/spec.md is the design authority —
//   never improvise semantics beyond its constraint rows. The filter is
//   matched against the lower-cased name as given (the filter itself is
//   not lower-cased, filter_matches); str-filter defaults to the empty
//   string, which shows all items, and selected defaults to the empty
//   set (filter_defaults); a row's selected? is whether the name is a
//   member of the selected set (selected_membership); changing the
//   filter does not change the selected set
//   (selection_persists_under_filter). The intercepted update's
//   arguments are received positionally per event.bubble
//   intercept_args_spread and ignored — the replacement is the
//   set-membership update (intercept_builtin_effects). The filter
//   textarea is unfocused with a fresh extra map per render, the same
//   wiring the todo fixture uses (src/ui/fixture_todo.ts); the corpus
//   exercises the filter as a value, never the textarea's editing.
import { checkbox, label, on, spacer, translate, } from "../../views/model.js";
import { horizontalLayout, verticalLayout } from "../../views/layout.js";
import { select } from "../../effects/paths.js";
import { makeApp } from "../../effects/dispatch.js";
import { dispatch as dispatchEvent } from "../../events/dispatch.js";
import { textarea } from "../../components/textarea/textarea.js";
import { initialTextareaExtra } from "../../components/textarea/edit.js";
// Logical not — the row's built-in update function (row_default_toggle).
const not = (old) => !old;
// The state paths of the runner: the selected set and the filter text.
export const SELECTED_PATH = [["keypath", "selected"]];
export const STR_FILTER_PATH = [["keypath", "str-filter"]];
// One item row: the checkbox drawn over a non-interactive ui checkbox
// (checkbox_view_only) translated by (5, 5), then a 5 px spacer, then
// the name label (row_layout). A pointer down returns the built-in
// update of the selected? path with logical not (row_default_toggle).
export function itemRow(itemName, selected, $selected) {
    const layout = horizontalLayout([
        translate(5, 5, checkbox(selected)),
        spacer(5, 0),
        label(itemName),
    ]);
    return on("mouse-down", () => [["update", $selected, not]], layout);
}
// The toggle function of one item name: removes the name from the set
// if present and adds it otherwise (set_intercept).
function toggleSelected(itemName) {
    return (selected) => {
        const next = new Set(selected);
        if (next.has(itemName)) {
            next.delete(itemName);
        }
        else {
            next.add(itemName);
        }
        return next;
    };
}
// The item selector: a textarea bound to the filter above the
// case-insensitively matching rows. Each row is wrapped in an on-update
// intercept that replaces the row's built-in update — the intercepted
// arguments arrive positionally and are ignored — with one update of
// the selected path that removes the name if present and adds it
// otherwise (set_intercept, intercept_builtin_effects).
export function itemSelector(itemNames, props = {}) {
    const selected = props.selected ?? new Set();
    const strFilter = props.strFilter ?? "";
    const $selected = props.$selected ?? SELECTED_PATH;
    const $strFilter = props.$strFilter ?? STR_FILTER_PATH;
    // the filter textarea, unfocused, with a fresh extra map per render —
    // the same wiring the todo fixture uses; the text is bound to the
    // filter path
    const filterBox = textarea({
        text: strFilter,
        textPath: $strFilter,
        extraPath: [["keypath", "extra"], ["keypath", "textarea"]],
        focus: null,
        state: initialTextareaExtra(),
        font: null,
        indexForPosition: () => 0,
        now: 0,
    });
    const rows = itemNames
        .filter((name) => name.toLowerCase().includes(strFilter))
        .map((itemName) => on("update", (..._args) => [
        ["update", $selected, toggleSelected(itemName)],
    ], itemRow(itemName, selected.has(itemName), [["keypath", "selected?"]])));
    return verticalLayout([filterBox, ...rows]);
}
// The file-selector runner: a make-app instance whose state holds
// item-names, str-filter (empty) and selected (empty); the view reads
// the state at render time, and send routes an event through the view
// tree and applies the resulting intents. Stopping returns the
// selection from the state, as file-selector does (result_is_state).
export function fileSelector(itemNames) {
    const app = makeApp({
        state: {
            "item-names": itemNames,
            "str-filter": "",
            selected: new Set(),
        },
        view: (state) => {
            const s = state;
            return itemSelector(s["item-names"], {
                selected: s["selected"],
                strFilter: s["str-filter"],
                $selected: SELECTED_PATH,
                $strFilter: STR_FILTER_PATH,
            });
        },
    });
    return {
        send: (event) => {
            const intents = dispatchEvent(app.view(), event);
            if (intents.length > 0)
                app.dispatch(intents);
        },
        render: () => app.view(),
        dispatch: (effects) => app.dispatch(effects),
        getState: () => app.getState(),
        stop: () => select(app.getState(), SELECTED_PATH),
    };
}
