import { activeElementInTree, canRestoreFocus, createCleanupScope, createStore, type ReadableStore, type Cleanup } from '@palmui/core';
import { mountDropdownMenu, type MenuBinding, type MenuGroup, type MenuItem } from '@palmui/popover';
import { createTableEntries, tableRowIdentity, tableCollator, sortTableRows, nextTableSort, updateTableSelection, tableSelection } from './model.js';
import type { TableBulkActionsOptions, TableColumn, TableRowEntry, TableRowKey, TableSort, TableValue } from './types.js';

export type TableContent = string | Node | null | undefined;
export interface NativeTableCellContext<Row> extends TableRowEntry<Row> {
  readonly document: Document;
  readonly column: TableColumn<Row>;
  readonly value: TableValue;
}
export interface NativeTableHeaderContext<Row> {
  readonly document: Document;
  readonly column: TableColumn<Row>;
}
export interface NativeTableBulkAction {
  readonly id: string;
  readonly label: string;
  readonly variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | undefined;
  readonly disabled?: boolean | undefined;
}
export interface NativeTableBulkContext<Row> {
  readonly selectedKeys: readonly TableRowKey[];
  readonly visibleSelectedRows: readonly Row[];
  readonly count: number;
  readonly pending: boolean;
  clearSelection(): void;
}
export interface NativeTableRowAction<Row> extends TableRowEntry<Row> {
  readonly item: MenuItem;
}
export interface NativeTableOptions<Row> {
  caption: string;
  rows: readonly Row[];
  columns: readonly TableColumn<Row>[];
  rowKey: (row: Row) => TableRowKey;
  locale?: string | undefined;
  hideCaption?: boolean | undefined;
  striped?: boolean | undefined;
  gridLines?: boolean | undefined;
  selectable?: boolean | undefined;
  modifierRowSelection?: boolean | undefined;
  sort?: TableSort | null | undefined;
  sortMode?: 'local' | 'manual' | undefined;
  selectedKeys?: readonly TableRowKey[] | undefined;
  controlledSort?: boolean | undefined;
  controlledSelection?: boolean | undefined;
  selectAllLabel?: string | undefined;
  rowSelectionLabel?: ((row: Row) => string) | undefined;
  emptyText?: string | undefined;
  /** Return fresh detached content from the given document. Strings are plain text. */
  renderCell?: ((context: NativeTableCellContext<Row>) => TableContent) | undefined;
  renderHeader?: ((context: NativeTableHeaderContext<Row>) => TableContent) | undefined;
  renderEmpty?: ((document: Document) => TableContent) | undefined;
  rowMenu?: ((row: Row) => readonly MenuGroup[]) | undefined;
  rowMenuLabel?: string | undefined;
  bulkActions?: readonly NativeTableBulkAction[] | undefined;
  renderBulkAction?: ((action: NativeTableBulkAction, document: Document) => TableContent) | undefined;
  bulkActionsOptions?: TableBulkActionsOptions | undefined;
  bulkActionsPending?: boolean | undefined;
  bulkActionsLabel?: string | undefined;
  selectedCountLabel?: ((count: number) => string) | undefined;
  clearSelectionLabel?: string | undefined;
  onSortChange?: ((sort: TableSort | null) => void) | undefined;
  onSelectionChange?: ((keys: readonly TableRowKey[]) => void) | undefined;
  onRowAction?: ((action: NativeTableRowAction<Row>) => void) | undefined;
  onBulkAction?: ((action: NativeTableBulkAction, context: NativeTableBulkContext<Row>) => void) | undefined;
}
export interface NativeTableState<Row> {
  readonly sort: Readonly<TableSort> | null;
  readonly selectedKeys: readonly TableRowKey[];
  readonly orderedRows: readonly TableRowEntry<Row>[];
  readonly visibleSelectedRows: readonly Row[];
  readonly allSelected: boolean;
  readonly indeterminate: boolean;
}
export interface NativeTableBinding<Row> extends ReadableStore<NativeTableState<Row>> {
  readonly region: HTMLDivElement;
  setSort(sort: TableSort | null): void;
  setSelectedKeys(keys: readonly TableRowKey[]): void;
  clearSelection(): void;
  update(options: Partial<NativeTableOptions<Row>>): void;
  focus(options?: FocusOptions): void;
  destroy(): void;
}
interface CheckView { node: HTMLLabelElement; input: HTMLInputElement; sync(checked:boolean,mixed:boolean,disabled:boolean,label:string):void }
interface RowView<Row> {
  readonly node: HTMLTableRowElement;
  entry: TableRowEntry<Row>;
  check: CheckView | undefined;
  detachMenu: Cleanup | undefined;
}
interface HeaderView { readonly cell: HTMLTableCellElement; readonly button: HTMLButtonElement | undefined; readonly icon: SVGSVGElement | undefined }
interface PreparedCell { readonly value:TableValue; readonly content:TableContent }
interface PreparedPresentation {
  readonly header:readonly TableContent[]|undefined;
  readonly cells:ReadonlyMap<TableRowKey,readonly PreparedCell[]>;
  readonly empty:TableContent;
  readonly bulk:readonly TableContent[]|undefined;
  readonly labels:ReadonlyMap<TableRowKey,string>|undefined;
  readonly count:string;
}
const mounted = new WeakSet<HTMLElement>();
const immutable = <T>(values: readonly T[]): readonly T[] => Object.freeze([...values]);
const same = <T>(a: readonly T[], b: readonly T[]) => a.length===b.length&&a.every((item,i)=>Object.is(item,b[i]));
const sortEquals = (a:TableSort|null,b:TableSort|null) => a===b||Boolean(a&&b&&a.key===b.key&&a.direction===b.direction);
function copySort(sort: TableSort | null | undefined): TableSort | null {
  if(sort==null)return null;
  if(typeof sort.key!=='string'||(sort.direction!=='ascending'&&sort.direction!=='descending'))throw new TypeError('Invalid table sort');
  return Object.freeze({...sort});
}
function columnKeys<Row>(columns: readonly TableColumn<Row>[]) {
  const keys=new Set<string>();
  for(const column of columns){if(keys.has(column.key))throw new TypeError('Duplicate table column key: '+column.key);keys.add(column.key);}
}
const controlSelector = 'a[href],button,input,select,textarea,label,summary,[tabindex],[contenteditable]:not([contenteditable="false"]),[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="menuitem"],[data-table-ignore-row-selection]';
// Outline geometry from Tabler Icons v3.51.0 (MIT); see THIRD_PARTY_NOTICES.md.
const sortPaths = {
  "none": [
    "M3 9l4 -4l4 4m-4 -4v14",
    "M21 15l-4 4l-4 -4m4 4v-14"
  ],
  "ascending": [
    "M12 5l0 14",
    "M18 11l-6 -6",
    "M6 11l6 -6"
  ],
  "descending": [
    "M12 5l0 14",
    "M18 13l-6 6",
    "M6 13l6 6"
  ]
} as const;

/** Semantic, keyed table renderer; row data and presentation callbacks remain caller-owned. */
export function mountTable<Row>(host:HTMLElement,initial:NativeTableOptions<Row>):NativeTableBinding<Row>{
  const doc=host.ownerDocument,view=doc.defaultView;
  if(!view||!host.isConnected||mounted.has(host))throw new Error('Table requires a connected, unbound host');
  const scope=createCleanupScope();
  let options={...initial},disposed=false,revision=0;
  let committing=false,draining=false;
  const deferred:Array<()=>void>=[],disposedCommit=Symbol('disposed table commit');
  function assertCommitActive(){if(disposed)throw disposedCommit;}
  function deferDuringCommit(action:()=>void):boolean{
    if(!committing)return false;
    deferred.push(action);return true;
  }
  // Synchronous DOM reactions must not reconcile against partially applied
  // row/header/button maps. Run their model writes at the next commit boundary.
  function commitDom(apply:()=>void):boolean{
    const errors:unknown[]=[];
    let completed=false;
    committing=true;
    try{apply();completed=!disposed;}
    catch(error){if(error!==disposedCommit)errors.push(error);}
    finally{committing=false;}
    if(completed){
      // Publish only coherent snapshots. When earlier DOM callbacks have
      // queued writes, subscriber writes must not overtake them.
      committing=deferred.length>0;
      try{publish();}catch(error){errors.push(error);}
      finally{committing=false;}
    }
    if(!draining){
      draining=true;
      try{
        while(!disposed&&deferred.length){
          const action=deferred.shift()!;
          try{action();}catch(error){errors.push(error);}
        }
      }finally{draining=false;deferred.length=0;}
    }
    if(errors.length===1)throw errors[0];
    if(errors.length)throw new AggregateError(errors,'Table commit failed');
    return completed&&!disposed;
  }
  columnKeys(options.columns);
  function prepareEntries(config:NativeTableOptions<Row>):TableRowEntry<Row>[] {
    // Row identity is validated before adoption even without a presentation.
    const validated=createTableEntries(config.rows,config.rowKey);
    return config.columns.length?validated:[];
  }
  let entries=prepareEntries(options);
  let sort=copySort(options.sort),selected=immutable([...new Set(options.selectedKeys??[])]);
  let collator=tableCollator(options.locale);
  const orderRows=()=>immutable(sortTableRows(entries,options.columns,sort,options.sortMode,collator).map(entry=>Object.freeze(entry)));
  let ordered=orderRows();
  let selection=tableSelection(entries,selected);
  const snapshot=():NativeTableState<Row>=>Object.freeze({sort,selectedKeys:selected,orderedRows:ordered,visibleSelectedRows:immutable(selection.visible.map(entry=>entry.row)),allSelected:selection.allSelected,indeterminate:selection.indeterminate});
  const store=createStore<NativeTableState<Row>>(snapshot());
  const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='')=>{const node=doc.createElement(tag);node.className=cls;return node;};
  const text=(node:HTMLElement,value:string)=>{if(node.textContent!==value)node.textContent=value;};
  function content(target:HTMLElement,value:TableContent,fallback:string){
    if(typeof value==='string'){text(target,value);assertCommitActive();return;}
    if(value&&value.ownerDocument===doc&&!value.isConnected&&!value.contains(target)&&[1,3,11].includes(value.nodeType)){target.replaceChildren(value);assertCommitActive();return;}
    text(target,fallback);assertCommitActive();
  }
  function svg(path:string,size=16,viewBox='0 0 24 24'){
    const node=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    node.setAttribute('viewBox',viewBox);node.setAttribute('width',String(size));node.setAttribute('height',String(size));
    node.setAttribute('fill','none');node.setAttribute('stroke','currentColor');node.setAttribute('stroke-width','2');
    node.setAttribute('stroke-linecap','round');node.setAttribute('stroke-linejoin','round');node.setAttribute('aria-hidden','true');node.setAttribute('focusable','false');
    const glyph=doc.createElementNS('http://www.w3.org/2000/svg','path');glyph.setAttribute('d',path);node.append(glyph);return {node,glyph};
  }
  function updateSortGlyph(node:SVGSVGElement,direction:keyof typeof sortPaths){
    if(node.dataset.sortGlyph===direction)return;
    const paths=sortPaths[direction].map(d=>{
      const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);return path;
    });
    node.replaceChildren(...paths);node.dataset.sortGlyph=direction;
  }
  function checkbox():CheckView{
    const node=el('label','palm-ui-checkbox');node.dataset.variant='outline';
    const box=el('span','palm-ui-checkbox__box'),input=el('input','palm-ui-checkbox__input');input.type='checkbox';
    const outline=svg('M5,10.75 L8.5,14.25 L19.4,2.3 C18.8333333,1.43333333 18.0333333,1 17,1 L4,1 C2.35,1 1,2.35 1,4 L1,17 C1,18.65 2.35,20 4,20 L17,20 C18.65,20 20,18.65 20,17 L20,7.99769186',21,'0 0 21 21').node;
    const mixed=svg('M6 10.5h9',21,'0 0 21 21').node;
    outline.setAttribute('class','palm-ui-checkbox__mark');mixed.setAttribute('class','palm-ui-checkbox__mark palm-ui-checkbox__mixed');
    box.append(input,outline);node.append(box);
    let mark=outline;
    return {node,input,sync(checked,indeterminate,disabled,label){
      // Table selection is model-owned, not an independent form value. Keep
      // the native reset baseline aligned with the last committed selection.
      if(input.defaultChecked!==checked)input.defaultChecked=checked;
      // Compare live properties so rejected native edits are still reconciled.
      if(input.checked!==checked)input.checked=checked;
      if(input.indeterminate!==indeterminate)input.indeterminate=indeterminate;
      if(input.disabled!==disabled)input.disabled=disabled;
      if(input.getAttribute('aria-label')!==label)input.setAttribute('aria-label',label);
      // The shared checkbox CSS reveals the active mark immediately after
      // the input. Preserve the input (and focus) and reuse both SVG nodes.
      const nextMark=indeterminate?mixed:outline;
      if(mark!==nextMark){mark.replaceWith(nextMark);mark=nextMark;}
    }};
  }
  const region=el('div','palm-ui-table');region.setAttribute('role','region');region.tabIndex=0;
  const table=el('table'),caption=el('caption'),captionText=el('span','palm-ui-table__label'),head=el('thead'),body=el('tbody');
  caption.append(captionText);table.append(caption,head,body);region.append(table);
  const menuHost=el('div','palm-ui-table__native-menu-host');
  const bulk=el('div','palm-ui-table-bulk-actions');bulk.setAttribute('role','region');
  const layout=el('div','palm-ui-table-bulk-actions__layout'),summary=el('strong','palm-ui-table-bulk-actions__summary');
  summary.setAttribute('role','status');
  const actions=el('div','palm-ui-table-bulk-actions__controls'),clear=el('button','palm-ui-button palm-ui-button--ghost palm-ui-button--sm palm-ui-button--icon palm-ui-table-bulk-actions__clear');
  clear.type='button';clear.dataset.effect='scale-fill';
  const clearContent=el('span','palm-ui-button__content'),clearIcon=el('span','palm-ui-button__icon');clearIcon.setAttribute('aria-hidden','true');clearIcon.append(svg('M18 6 6 18M6 6l12 12').node);clearContent.append(clearIcon);clear.append(clearContent);layout.append(summary,actions,clear);bulk.append(layout);
  const emptyRow=el('tr'),emptyCell=el('td','palm-ui-table__empty'),emptyLabel=el('div','palm-ui-table__label');emptyCell.append(emptyLabel);emptyRow.append(emptyCell);
  const rows=new Map<TableRowKey,RowView<Row>>();
  const rowByNode=new WeakMap<HTMLTableRowElement,RowView<Row>>();
  const headers=new Map<string,HeaderView>(),bulkButtons=new Map<HTMLButtonElement,NativeTableBulkAction>();
  let headerCheck:CheckView|undefined,menu:MenuBinding|undefined;
  let previousColumns:readonly TableColumn<Row>[]|undefined,previousSelectable:boolean|undefined,previousHeader:NativeTableOptions<Row>['renderHeader'];
  let previousActions:readonly NativeTableBulkAction[]|undefined,previousBulkRenderer:NativeTableOptions<Row>['renderBulkAction'];
  function on<K extends keyof HTMLElementEventMap>(node:HTMLElement,type:K,listener:(event:HTMLElementEventMap[K])=>void){
    node.addEventListener(type,listener);scope.add(()=>node.removeEventListener(type,listener));
  }
  function focus(options?:FocusOptions){if(!disposed)region.focus(options);}
  function activeElement(){return activeElementInTree(region);}
  function ensureMenu(){
    if(!options.rowMenu){menu?.destroy();menu=undefined;for(const row of rows.values())row.detachMenu=undefined;return;}
    if(menu){menu.update({label:options.rowMenuLabel});return;}
    menu=mountDropdownMenu(menuHost,{
      groups:[],label:options.rowMenuLabel,
      groupsFor:trigger=>{const row=rowByNode.get(trigger as HTMLTableRowElement);return row?options.rowMenu?.(row.entry.row)??[]:[];},
      onSelect:(item,trigger)=>{const row=rowByNode.get(trigger as HTMLTableRowElement);if(!disposed&&row&&rows.get(row.entry.key)===row)options.onRowAction?.({...row.entry,item});},
    });
  }
  function bindMenu(row:RowView<Row>){
    if(menu&&!row.detachMenu)row.detachMenu=menu.bindTrigger(row.node,{contextOnly:true});
  }
  // Prepare consumer content before adopting model state or modifying the live tree.
  function preparePresentation(config:NativeTableOptions<Row>,order:readonly TableRowEntry<Row>[],keys:readonly TableRowKey[],structure:boolean,full=true):PreparedPresentation|undefined{
    const ticket=revision,superseded=Symbol();
    const current=<T>(value:T):T=>{
      if(disposed||ticket!==revision)throw superseded;
      return value;
    };
    try{
      current(undefined);
      let header:TableContent[]|undefined,empty:TableContent=undefined,bulkContent:TableContent[]|undefined,labels:Map<TableRowKey,string>|undefined;
      const cells=new Map<TableRowKey,PreparedCell[]>();
      if(full){
        if(previousColumns!==config.columns||previousSelectable!==Boolean(config.selectable)||previousHeader!==config.renderHeader)
          header=config.columns.map(column=>current(config.renderHeader?.({document:doc,column})));
        if(!order.length)empty=current(config.renderEmpty?.(doc));
        else for(const entry of order){
          const row=rows.get(entry.key);
          if(!row||row.entry.row!==entry.row||structure){
            cells.set(entry.key,config.columns.map(column=>{
              const value=current(column.value(entry.row));
              return {value,content:current(config.renderCell?.({document:doc,...entry,column,value}))};
            }));
          }
        }
      }
      const labelFor=config.rowSelectionLabel;
      if(config.selectable&&labelFor){
        labels=new Map();
        // Preserve the established iteration order of retained rows, then new ones.
        const nextEntries=new Map(order.map(entry=>[entry.key,entry]));
        for(const key of rows.keys()){
          const entry=nextEntries.get(key);
          if(entry){labels.set(key,current(labelFor(entry.row)));nextEntries.delete(key);}
        }
        for(const [key,entry] of nextEntries)labels.set(key,current(labelFor(entry.row)));
      }
      if(previousActions!==config.bulkActions||previousBulkRenderer!==config.renderBulkAction)
        bulkContent=(config.bulkActions??[]).map(action=>current(config.renderBulkAction?.(action,doc)));
      const count=current(config.selectedCountLabel?.(keys.length))??'Выбрано: '+keys.length;
      return current({header,cells,empty,bulk:bulkContent,labels,count});
    }catch(error){if(error===superseded)return undefined;throw error;}
  }
  function renderHeader(prepared:readonly TableContent[]|undefined){
    if(!prepared)return;
    previousColumns=options.columns;previousSelectable=Boolean(options.selectable);previousHeader=options.renderHeader;headers.clear();headerCheck=undefined;
    head.replaceChildren();assertCommitActive();if(!options.columns.length)return;
    const row=el('tr');
    if(options.selectable){
      const cell=el('th','palm-ui-table__selection');cell.scope='col';
      headerCheck=checkbox();headerCheck.input.dataset.tableSelectAll='';cell.append(headerCheck.node);row.append(cell);
    }
    let index=0;
    for(const column of options.columns){
      const cell=el('th');cell.scope='col';if(column.align)cell.dataset.align=column.align;
      if(column.headerAriaLabel!==undefined)cell.setAttribute('aria-label',column.headerAriaLabel);
      const label=el('span','palm-ui-table__header-label');
      content(label,prepared[index++],column.label);
      let button:HTMLButtonElement|undefined,glyph:SVGSVGElement|undefined;
      if(column.sortable){
        cell.dataset.sortable='';button=el('button','palm-ui-table__sort');button.type='button';button.dataset.sortKey=column.key;
        if(column.headerAriaLabel!==undefined)button.setAttribute('aria-label',column.headerAriaLabel);
        const arrow=svg('');glyph=arrow.node;updateSortGlyph(glyph,'none');button.append(label,glyph);cell.append(button);
      }else cell.append(label);
      row.append(cell);headers.set(column.key,{cell,button,icon:glyph});
    }
    head.append(row);assertCommitActive();
  }
  function populate(row:RowView<Row>,prepared:readonly PreparedCell[]){
    row.node.replaceChildren();assertCommitActive();row.check=undefined;
    if(options.selectable){
      const cell=el('td','palm-ui-table__selection');row.check=checkbox();row.check.input.dataset.tableSelectRow='';cell.append(row.check.node);row.node.append(cell);
    }
    let index=0;
    for(const column of options.columns){
      const cell=el(column.rowHeader?'th':'td');if(column.rowHeader)cell.scope='row';if(column.align)cell.dataset.align=column.align;
      const {value,content:preparedContent}=prepared[index++]!;
      content(cell,preparedContent,value==null?'—':String(value));
      row.node.append(cell);assertCommitActive();
    }
  }
  function stableRowIndices():number[]|undefined{
    // Insertions and removals alone do not reorder the retained rows.
    let cursor=body.firstElementChild;
    let reordered=false;
    for(const entry of ordered){
      const row=rows.get(entry.key);
      if(!row)continue;
      if(row.node!==cursor){reordered=true;break;}
      cursor=row.node.nextElementSibling;
    }
    if(!reordered)return undefined;
    const positions=new Map<TableRowKey,number>();
    let position=0;
    for(let node=body.firstElementChild;node;node=node.nextElementSibling){
      const row=rowByNode.get(node as HTMLTableRowElement);
      if(row)positions.set(row.entry.key,position++);
    }
    const previous=ordered.map(entry=>positions.get(entry.key)??-1);
    // Keep a longest increasing subsequence of existing row positions.
    // Finding it is O(n log n); new rows are not part of that sequence.
    const tails:number[]=[],parents=new Int32Array(previous.length);
    for(let index=0;index<previous.length;index++){
      const value=previous[index]!;
      if(value<0)continue;
      let low=0,high=tails.length;
      while(low<high){
        const middle=Math.floor((low+high)/2);
        if(previous[tails[middle]!]!<value)low=middle+1;
        else high=middle;
      }
      parents[index]=low===0?-1:tails[low-1]!;
      tails[low]=index;
    }
    const stable:number[]=[];
    for(let index=tails.at(-1)??-1;index>=0;index=parents[index]!)stable.push(index);
    return stable.reverse();
  }
  function renderRows(prepared:PreparedPresentation){
    const keep=new Set(ordered.map(entry=>entry.key));
    for(const [key,row] of rows){
      if(keep.has(key))continue;
      row.detachMenu?.();assertCommitActive();rowByNode.delete(row.node);row.node.remove();assertCommitActive();rows.delete(key);
    }
    if(!ordered.length){
      emptyCell.colSpan=options.columns.length?options.columns.length+(options.selectable?1:0):1;
      content(emptyLabel,prepared.empty,options.emptyText??'Нет данных');
      if(!emptyRow.isConnected)body.append(emptyRow);
      assertCommitActive();
    }else{
      emptyRow.remove();assertCommitActive();
      // Walk sibling links instead of repeatedly indexing a live HTMLCollection
      // whose cache may be invalidated by every insertion during sorting.
      const stable=stableRowIndices();
      let cursor:Element|null=body.firstElementChild,stableIndex=0;
      for(let index=0;index<ordered.length;index++){
        const entry=ordered[index]!;
        let row=rows.get(entry.key);
        if(!row){
          const node=el('tr');node.dataset.tableRowKey=tableRowIdentity(entry.key);
          row={node,entry,check:undefined,detachMenu:undefined};rows.set(entry.key,row);rowByNode.set(node,row);
        }else row.entry=entry;
        const cells=prepared.cells.get(entry.key);
        if(cells)populate(row,cells);
        if(stable){
          const nextStable=stable[stableIndex];
          if(index===nextStable)stableIndex++;
          else{
            const anchor=nextStable===undefined?null:rows.get(ordered[nextStable]!.key)!.node;
            if(row.node.parentNode!==body||row.node.nextElementSibling!==anchor)body.insertBefore(row.node,anchor);
          }
        }else{
          if(cursor!==row.node)body.insertBefore(row.node,cursor);
          cursor=row.node.nextElementSibling;
        }
        assertCommitActive();bindMenu(row);assertCommitActive();
      }
    }
  }
  function bulkContext():NativeTableBulkContext<Row>{
    return {selectedKeys:selected,visibleSelectedRows:immutable(selection.visible.map(entry=>entry.row)),count:selected.length,pending:Boolean(options.bulkActionsPending),clearSelection};
  }
  function renderBulk(prepared:PreparedPresentation){
    if(prepared.bulk){
      previousActions=options.bulkActions;previousBulkRenderer=options.renderBulkAction;bulkButtons.clear();actions.replaceChildren();assertCommitActive();
      let index=0;
      for(const action of options.bulkActions??[]){
        const button=el('button','palm-ui-button palm-ui-button--sm palm-ui-button--'+(action.variant??'secondary'));button.type='button';
        const label=el('span','palm-ui-button__content');content(label,prepared.bulk[index++],action.label);button.setAttribute('aria-label',action.label);button.append(label);actions.append(button);assertCommitActive();bulkButtons.set(button,action);
      }
    }
    const showClear=options.bulkActionsOptions?.showClear!==false;
    bulk.hidden=!options.selectable||!selected.length||!(options.bulkActions?.length);assertCommitActive();
    bulk.dataset.position=options.bulkActionsOptions?.position??'fixed';bulk.dataset.align=options.bulkActionsOptions?.align??'center';
    bulk.setAttribute('aria-label',options.bulkActionsLabel??'Действия с выбранными строками');
    if(options.bulkActionsPending)bulk.setAttribute('aria-busy','true');else bulk.removeAttribute('aria-busy');
    text(summary,prepared.count);
    layout.toggleAttribute('data-clear',showClear);clear.hidden=!showClear;clear.disabled=Boolean(options.bulkActionsPending);assertCommitActive();
    clear.setAttribute('aria-label',options.clearSelectionLabel??'Снять выбор');
    for(const [button,action] of bulkButtons){button.disabled=Boolean(action.disabled||options.bulkActionsPending);assertCommitActive();}
  }
  function renderSelection(prepared:PreparedPresentation){
    const keys=new Set(selected),pending=Boolean(options.bulkActionsPending);
    headerCheck?.sync(selection.allSelected,selection.indeterminate,pending||!entries.length,options.selectAllLabel??'Выбрать все видимые строки');assertCommitActive();
    for(const [key,row] of rows){
      const checked=keys.has(key);
      row.node.toggleAttribute('data-selected',Boolean(options.selectable&&checked));
      row.check?.sync(checked,false,pending,prepared.labels?.get(key)??'Выбрать строку '+key);assertCommitActive();
    }
    for(const [key,header] of headers){
      const direction=sort?.key===key&&header.button?sort.direction:undefined;
      if(direction)header.cell.setAttribute('aria-sort',direction);else header.cell.removeAttribute('aria-sort');
      if(header.icon)updateSortGlyph(header.icon,direction??'none');
    }
    renderBulk(prepared);
  }
  function render(prepared:PreparedPresentation){
    const active=activeElement(),oldRow=active instanceof view!.Element?active.closest<HTMLTableRowElement>('tr'):null;
    const prior=oldRow?rowByNode.get(oldRow):undefined;
    const headerKey=active instanceof view!.HTMLElement?active.dataset.sortKey:undefined;
    const selectionHeaderFocused=Boolean(headerCheck&&active===headerCheck.input);
    const owned=Boolean(active&&(region.contains(active)||bulk.contains(active)));
    region.setAttribute('aria-label',options.caption);text(captionText,options.caption);
    caption.classList.toggle('palm-ui-table__caption--hidden',Boolean(options.hideCaption));
    region.toggleAttribute('data-striped',Boolean(options.striped));region.toggleAttribute('data-grid-lines',Boolean(options.gridLines));
    renderHeader(prepared.header);renderRows(prepared);renderSelection(prepared);
    if(!disposed&&owned&&active instanceof view!.HTMLElement){
      const after=activeElement();
      // The current tree may be empty because focus moved to an enclosing tree.
      const lost=canRestoreFocus(region);
      if((!active.isConnected||bulk.hidden&&bulk.contains(active)||active.matches(':disabled,[hidden]'))&&(lost||after===active)){
        const candidate=prior?rows.get(prior.entry.key)?.check?.input:selectionHeaderFocused?headerCheck?.input:headerKey?headers.get(headerKey)?.button:undefined;
        (candidate&&!candidate.disabled?candidate:region).focus({preventScroll:true});
      }else if(active.isConnected&&lost&&!active.matches(':disabled')&&!bulk.hidden&&bulk.contains(active))active.focus({preventScroll:true});
      else if(active.isConnected&&lost&&region.contains(active)&&!active.matches(':disabled'))active.focus({preventScroll:true});
    }
  }
  function publish(){
    if(disposed)return;
    const prior=store.getSnapshot();
    if(prior.sort===sort&&prior.selectedKeys===selected&&prior.orderedRows===ordered)return;
    store.setSnapshot(snapshot());
  }
  function applySort(next:TableSort|null):boolean{
    if(disposed)return false;
    const ticket=revision,value=copySort(next);
    if(disposed||ticket!==revision||sortEquals(sort,value))return false;
    // Calculate order before changing model/DOM so failed accessors do not adopt a partial sort.
    const result=immutable(sortTableRows(entries,options.columns,value,options.sortMode,collator).map(entry=>Object.freeze(entry)));
    // A user accessor can synchronously commit a newer model or destroy us.
    if(disposed||ticket!==revision)return false;
    const prepared=preparePresentation(options,result,selected,false);
    if(!prepared)return false;
    const completed=commitDom(()=>{
      revision++;
      sort=value;ordered=result;menu?.close(false);assertCommitActive();render(prepared);
    });
    return completed&&sortEquals(sort,value);
  }
  function setSort(next:TableSort|null){if(disposed||deferDuringCommit(()=>setSort(next)))return;applySort(next);}
  function applySelection(next:readonly TableRowKey[]):boolean{
    if(disposed)return false;
    const ticket=revision,keys=[...new Set(next)];
    if(disposed||ticket!==revision)return false;
    const prepared=preparePresentation(options,ordered,keys,false,false);
    if(!prepared)return false;
    const completed=commitDom(()=>{
      if(same(selected,keys)){renderSelection(prepared);return;}
      const active=activeElement(),bulkFocused=active&&bulk.contains(active);
      revision++;
      selected=immutable(keys);selection=tableSelection(entries,selected);renderSelection(prepared);
      if(bulkFocused&&bulk.hidden&&canRestoreFocus(region,active??undefined))focus({preventScroll:true});
    });
    return completed&&same(selected,keys);
  }
  function setSelectedKeys(next:readonly TableRowKey[]){if(disposed||deferDuringCommit(()=>setSelectedKeys(next)))return;applySelection(next);}
  function changeSort(key:string){
    if(disposed||deferDuringCommit(()=>changeSort(key)))return;
    if(!options.columns.some(column=>column.key===key&&column.sortable))return;
    const next=nextTableSort(sort,key);
    if(!options.controlledSort&&!applySort(next))return;
    if(!disposed)options.onSortChange?.(next);
  }
  function chooseKeys(resolve:()=>readonly TableRowKey[]|undefined){
    if(disposed||deferDuringCommit(()=>chooseKeys(resolve))||!options.selectable||options.bulkActionsPending)return;
    // Resolve a user intent against the last committed selection, not the
    // selection observed while the DOM commit was still in progress.
    const keys=resolve();
    if(!keys)return;
    const next=immutable([...new Set(keys)]);
    if(!options.controlledSelection&&!applySelection(next))return;
    if(!disposed)options.onSelectionChange?.(next);
  }
  function chooseRow(row:RowView<Row>,checked?:boolean){
    chooseKeys(()=>{
      const key=row.entry.key;
      if(rows.get(key)!==row||checked===undefined&&options.modifierRowSelection===false)return;
      return updateTableSelection(selected,[key],checked??!selected.includes(key));
    });
  }
  function choosePage(keys:readonly TableRowKey[],checked:boolean){
    chooseKeys(()=>{
      // The gesture targets its original page, never newly arrived rows.
      const retained=keys.filter(key=>rows.has(key));
      if(retained.length)return updateTableSelection(selected,retained,checked);
    });
  }
  function clearSelection(){
    if(disposed||deferDuringCommit(clearSelection)||options.bulkActionsPending||!options.selectable)return;
    const before=activeElement();chooseKeys(()=>[]);
    if(!disposed&&!selected.length&&(before===clear||before&&bulk.contains(before))&&canRestoreFocus(region,before??undefined))focus({preventScroll:true});
  }
  function update(next:Partial<NativeTableOptions<Row>>){
    if(disposed||deferDuringCommit(()=>update(next)))return;
    const ticket=revision,previous=options,config={...options,...next};
    columnKeys(config.columns);
    if(disposed||ticket!==revision)return;
    const rebuild=config.columns!==previous.columns||Boolean(config.selectable)!==Boolean(previous.selectable)||config.renderCell!==previous.renderCell;
    const dataChanged=Object.hasOwn(next,'rows')||config.rowKey!==previous.rowKey||config.columns!==previous.columns;
    const nextEntries=dataChanged?prepareEntries(config):entries;
    if(disposed||ticket!==revision)return;
    const proposed=Object.hasOwn(next,'sort')?copySort(next.sort):sort,nextSort=sortEquals(sort,proposed)?sort:proposed;
    const sortChanged=nextSort!==sort;
    const nextCollator=config.locale!==previous.locale?tableCollator(config.locale):collator;
    const nextOrdered=dataChanged||nextSort!==sort||nextCollator!==collator||config.sortMode!==previous.sortMode?
      immutable(sortTableRows(nextEntries,config.columns,nextSort,config.sortMode,nextCollator).map(entry=>Object.freeze(entry))):ordered;
    const proposedKeys=Object.hasOwn(next,'selectedKeys')?[...new Set(next.selectedKeys??[])]:selected;
    if(disposed||ticket!==revision)return;
    const prepared=preparePresentation(config,nextOrdered,proposedKeys,rebuild);
    if(!prepared)return;
    commitDom(()=>{
      revision++;
      options=config;entries=nextEntries;sort=nextSort;collator=nextCollator;ordered=nextOrdered;
      if(!same(selected,proposedKeys))selected=immutable(proposedKeys);
      selection=tableSelection(entries,selected);
      if(dataChanged||rebuild||config.rowMenu!==previous.rowMenu||sortChanged)menu?.close(false);
      assertCommitActive();ensureMenu();assertCommitActive();render(prepared);
    });
  }
  try{
    mounted.add(host);scope.add(()=>mounted.delete(host));scope.add(store.destroy);
    host.append(region,menuHost,bulk);scope.add(()=>{region.remove();menuHost.remove();bulk.remove();});
    scope.add(()=>{menu?.destroy();rows.clear();headers.clear();bulkButtons.clear();});
    ensureMenu();
    const prepared=preparePresentation(options,ordered,selected,true);
    if(!prepared)throw Error('Table mount superseded');
    render(prepared);
    on(region,'click',event=>{
      const target=event.target;
      if(event.defaultPrevented||!(target instanceof view!.Element))return;
      const sortButton=target.closest<HTMLButtonElement>('button[data-sort-key]');
      if(sortButton&&head.contains(sortButton)){changeSort(sortButton.dataset.sortKey??'');return;}
      if(!options.selectable||options.modifierRowSelection===false||options.bulkActionsPending||event.button!==0||(!event.ctrlKey&&!event.metaKey))return;
      const node=target.closest<HTMLTableRowElement>('tr'),row=node?rowByNode.get(node):undefined;
      if(!row||!body.contains(row.node))return;
      const control=target.closest(controlSelector);
      if(control&&control!==row.node&&row.node.contains(control))return;
      event.preventDefault();chooseRow(row);
    });
    on(region,'change',event=>{
      const input=event.target;if(!(input instanceof view!.HTMLInputElement))return;
      const isHeader=input===headerCheck?.input;
      const tr=isHeader?null:input.closest<HTMLTableRowElement>('tr');
      const row=tr?rowByNode.get(tr):undefined;
      if(!isHeader&&(!row||input!==row.check?.input))return;
      try{
        if(isHeader)choosePage(entries.map(entry=>entry.key),input.checked);
        else chooseRow(row!,input.checked);
      }finally{
        // Native checkbox activation changes live properties even when the
        // controlled proposal is rejected. Reconcile only the actual input.
        // A synchronous callback may have replaced the row or destroyed us.
        if(!disposed){
          if(input===headerCheck?.input){
            if(input.checked!==selection.allSelected)input.checked=selection.allSelected;
            if(input.indeterminate!==selection.indeterminate)input.indeterminate=selection.indeterminate;
          }else if(row&&rows.get(row.entry.key)===row&&input===row.check?.input){
            const checked=selected.includes(row.entry.key);
            if(input.checked!==checked)input.checked=checked;
            if(input.indeterminate)input.indeterminate=false;
          }
        }
      }
    });
    on(clear,'click',event=>{if(!event.defaultPrevented)clearSelection();});
    on(actions,'click',event=>{
      const target=event.target;if(event.defaultPrevented||!(target instanceof view!.Element)||options.bulkActionsPending||!selected.length||!options.selectable)return;
      const button=target.closest<HTMLButtonElement>('button'),action=button?bulkButtons.get(button):undefined;
      if(action&&!action.disabled)options.onBulkAction?.(action,bulkContext());
    });
  }catch(error){scope.dispose();throw error;}
  return {region,getSnapshot:store.getSnapshot,subscribe:store.subscribe,setSort,setSelectedKeys,clearSelection,update,focus,destroy(){if(disposed)return;disposed=true;deferred.length=0;scope.dispose();}};
}
