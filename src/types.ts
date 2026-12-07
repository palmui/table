export type TableValue = string | number | null | undefined
export type TableRowKey = string | number

export interface TableBulkActionsOptions {
  position?: 'fixed' | 'inline' | undefined
  align?: 'start' | 'center' | 'end' | undefined
  showClear?: boolean | undefined
}

export interface TableSort {
  key: string
  direction: 'ascending' | 'descending'
}

export interface TableColumn<Row> {
  key: string
  label: string
  headerAriaLabel?: string | undefined
  value: (row: Row) => TableValue
  sortValue?: ((row: Row) => TableValue) | undefined
  sortable?: boolean | undefined
  rowHeader?: boolean | undefined
  align?: 'start' | 'center' | 'end' | undefined
}


export interface TableRowEntry<Row> { readonly key: TableRowKey; readonly row: Row }
export interface TableSelection<Row> {
  readonly keys: readonly TableRowKey[];
  readonly visible: readonly TableRowEntry<Row>[];
  readonly count: number;
  readonly allSelected: boolean;
  readonly indeterminate: boolean;
}
