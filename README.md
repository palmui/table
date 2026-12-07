# Palm UI Table

Framework-independent row identity, stable sorting, visible-page selection and bulk-action selection semantics. The model accepts typed string or finite numeric keys and rejects duplicate keys. Sorting is stable, locale-aware for strings, numeric for numbers, and places missing values last in both directions. Manual sorting leaves the input order untouched. Hidden-page selections are preserved.

Import @palmui/tokens/palm.css and @palmui/styles/index.css before @palmui/table/styles.css. The model does not depend on Vue or the DOM. The native renderer uses the shared @palmui/core lifecycle and @palmui/popover menu. Independent npm publication is pending.

## Native table

`mountTable(host, options)` creates a semantic captioned HTML table with stable keyed rows, local/manual sorting, native checkboxes (including mixed state), modifier selection, context-menu keyboard navigation and a configurable bulk-actions panel. Import shared styles, table CSS and `@palmui/popover/dropdown-menu.css`. The host must be connected and its existing children are preserved. Call `update(partialOptions)`, `setSort()`, `setSelectedKeys()`, `clearSelection()`, `getSnapshot()`, `subscribe()`, `focus()` and `destroy()`. Controlled flags propose changes through callbacks until the caller commits them. Keys outside the current page survive select-all and deselect-all. Replace rows/columns immutably; custom presentation callbacks return plain text or fresh detached DOM nodes from the supplied document. They must not move existing nodes or own unmanaged external resources. Bulk and row actions are descriptors and callbacks; the application owns business changes. No Vue scoped slots, virtual scrolling or asynchronous fetching are included. Import @palmui/styles and tokens before table CSS.

`renderBulkAction(action, document)` customizes action contents while keeping their accessible labels and pending/disabled policy. Changing the external sort closes any open row menu; clearing the selection restores focus from the removed bulk panel.
