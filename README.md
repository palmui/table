# Palm UI Table

Native semantic data tables and headless row models with local/manual sorting, typed row identity, page selection, row menus and bulk actions.

## Setup

Source-package documentation for 0.1.0; registry availability is not assumed. Obtain compatible source-built archives of core, tokens, styles, popover, table; the [gallery bootstrap](https://github.com/palmui/palmui.github.io/blob/main/scripts/bootstrap.mjs) records the pinned dependency set and packaging order. Install the matching archives in the consumer application. For styled DOM controls, import:

```ts
import '@palmui/tokens/palm.css';
import '@palmui/styles/index.css';
import '@palmui/table/styles.css';
```

## Usage

Given a connected `<div id="staff"></div>`:

```ts
import { mountTable } from '@palmui/table';
import '@palmui/popover/dropdown-menu.css';

const table = mountTable(document.querySelector<HTMLElement>('#staff')!, {
  caption: 'Staff',
  rows: [{ id: 1, name: 'Ada' }, { id: 2, name: 'Grace' }],
  rowKey: row => row.id,
  columns: [{ key: 'name', label: 'Name', value: row => row.name, sortable: true }],
  selectable: true,
  onSelectionChange: console.log,
});
// On teardown: table.destroy();
```

## API overview

The model accepts typed string or finite numeric keys and rejects duplicate keys. Sorting is stable, locale-aware for strings, numeric for numbers, and places missing values last in both directions. Manual sorting leaves the input order untouched. Hidden-page selections are preserved.

### Native table

`mountTable(host, options)` creates a semantic captioned HTML table with stable keyed rows, local/manual sorting, native checkboxes (including mixed state), modifier selection, context-menu keyboard navigation and a configurable bulk-actions panel. Import shared styles, table CSS and `@palmui/popover/dropdown-menu.css`. The host must be connected and its existing children are preserved. Call `update(partialOptions)`, `setSort()`, `setSelectedKeys()`, `clearSelection()`, `getSnapshot()`, `subscribe()`, `focus()` and `destroy()`. Controlled flags propose changes through callbacks until the caller commits them. Keys outside the current page survive select-all and deselect-all. Replace rows/columns immutably. Row keys are validated before adoption even when `columns` is empty; a columnless table still renders its empty presentation and preserves off-page selections. Row keys and sort values are prepared before adoption: a thrown accessor leaves the prior model unchanged, and a newer committed model update or destruction during preparation supersedes the pending operation. Cell values, presentation factories and selection labels are also prepared before adoption. An exception in those callbacks leaves the previously committed model and rendered table unchanged; a newer committed update or destruction during preparation supersedes the pending work. Custom presentation callbacks return plain text or fresh detached DOM nodes from the supplied document. They must not move existing nodes or own unmanaged external resources. If a synchronous DOM reaction (for example a custom element lifecycle callback or blur during row removal) calls a model mutation during reconciliation, that mutation is queued in call order and applied at a complete commit boundary before the outer API call returns. Such nested calls return before their changes are applied; errors from queued writes are reported by the outer call after draining. Subscribers see complete committed snapshots, not partial row maps. `destroy()` remains immediate and cancels pending writes. Bulk and row actions are descriptors and callbacks; the application owns business changes. No Vue scoped slots, virtual scrolling or asynchronous fetching are included.

Queued checkbox changes apply their captured checked state to the latest committed selection; modifier gestures toggle relative to that selection. Controlled proposals use only committed keys (including immediate caller acceptance), not unaccepted proposals. A retired row view cannot change selection, even if its key returns in a new view. Select-all applies to keys from the gesture's page that are still present when it executes, not newly arrived keys. Off-page keys already selected remain selected. Selection checkboxes are not submitting form fields: resetting an enclosing form preserves the latest committed Table selection (including mixed state and off-page keys), without emitting a selection change. To reset selection explicitly, commit the desired keys with the binding.

Bulk buttons and Clear respect a click already canceled by the application, as sort buttons do. Calling `clearSelection()` directly does not depend on a click event and retains its normal selectable/pending policy.

`renderBulkAction(action, document)` customizes action contents while keeping their accessible labels and pending/disabled policy. Changing the external sort closes any open row menu. Replacing rows or their menu policy during menu preparation or selection invalidates the obsolete action, including replacements with the same row key; reopening resolves the current row. Use a matching Popover archive with menu lifecycle protection. Clearing the selection restores focus from the removed bulk panel unless the application has already moved focus elsewhere. Row reconciliation likewise preserves newer focus in enclosing DOM trees. Use a compatible Core archive exporting `activeElementInTree` and `canRestoreFocus` (see the pinned dependencies).

## Component guides

[table](https://github.com/palmui/palmui.github.io/blob/main/docs/components/table.md). [Vue adapter](https://github.com/palmui/vue/tree/main/packages/table). The gallery uses pinned dependencies; its examples are not a complete reference for every source revision.

MIT — [license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md).
