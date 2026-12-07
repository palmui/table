# Palm UI Table

Framework-independent row identity, stable sorting, visible-page selection and bulk-action selection semantics. The model accepts typed string or finite numeric keys and rejects duplicate keys. Sorting is stable, locale-aware for strings, numeric for numbers, and places missing values last in both directions. Manual sorting leaves the input order untouched. Hidden-page selections are preserved.

Import @palmui/tokens/palm.css and @palmui/styles/index.css before @palmui/table/styles.css. The package does not depend on Vue or a menu implementation. DOM and Vue rendering adapters are a separate layer. Independent npm publication is pending.
