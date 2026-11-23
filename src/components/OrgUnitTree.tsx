import React, { useMemo, useState } from 'react';
import { AlertTriangle, Building2, ChevronDown, ChevronRight, Loader2, Search, X } from 'lucide-react';
import type { OrgUnitNode } from '../types/hmis';

interface OrgUnitTreeProps {
  roots: OrgUnitNode[];
  selectedOrgUnit: OrgUnitNode | null;
  loadingRoots: boolean;
  rootsError: string | null;
  onSelect: (ou: OrgUnitNode) => void;
  onLoadChildren: (parentId: string) => Promise<void>;
  onRetryRoots: () => void;
}

function nodeMatchesQuery(node: OrgUnitNode, query: string): boolean {
  if (
    node.displayName.toLowerCase().includes(query) ||
    (node.code && node.code.toLowerCase().includes(query))
  ) {
    return true;
  }
  if (node.children && node.children.length > 0) {
    return node.children.some((child) => nodeMatchesQuery(child, query));
  }
  return false;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-amber-200/80 text-slate-900 rounded-xs px-0.5">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}

interface TreeRowProps {
  node: OrgUnitNode;
  depth: number;
  selectedId: string | null;
  expandedIds: Set<string>;
  searchQuery: string;
  onToggle: (node: OrgUnitNode) => void;
  onSelect: (node: OrgUnitNode) => void;
}

function TreeRow({
  node,
  depth,
  selectedId,
  expandedIds,
  searchQuery,
  onToggle,
  onSelect,
}: TreeRowProps) {
  const isSelected = selectedId === node.id;
  const isExpanded = searchQuery ? true : expandedIds.has(node.id);

  const visibleChildren = useMemo(() => {
    if (!node.children) return [];
    if (!searchQuery) return node.children;
    return node.children.filter((c) => nodeMatchesQuery(c, searchQuery));
  }, [node.children, searchQuery]);

  return (
    <li>
      <div
        className={`group flex items-center gap-1.5 py-1.5 pr-2 rounded transition-colors text-[13px] ${
          isSelected
            ? 'bg-[#147CD7]/10 text-[#0D5FA8] font-medium'
            : 'text-slate-700 hover:bg-slate-100'
        }`}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        {node.hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(node);
            }}
            className="w-5 h-5 flex items-center justify-center rounded hover:bg-slate-200/80 text-slate-500 shrink-0 focus-visible:outline-2 focus-visible:outline-[#147CD7]"
            aria-label={isExpanded ? `Collapse ${node.displayName}` : `Expand ${node.displayName}`}
          >
            {node.isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#147CD7]" />
            ) : isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
        ) : (
          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-slate-400">
            <Building2 className="w-3 h-3" />
          </span>
        )}

        <button
          type="button"
          onClick={() => onSelect(node)}
          className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-[#147CD7] rounded"
        >
          <span className="truncate">
            <HighlightedText text={node.displayName} query={searchQuery} />
          </span>
          {node.code ? (
            <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
              {node.code}
            </span>
          ) : (
            <span
              className="text-[11px] text-amber-600 shrink-0"
              title="No HMIS OrgUnit code configured"
            >
              No code
            </span>
          )}
        </button>
      </div>

      {node.loadError && isExpanded && (
        <div
          className="text-xs text-red-600 py-1 pr-2"
          style={{ paddingLeft: `${(depth + 1) * 14 + 12}px` }}
        >
          {node.loadError}
        </div>
      )}

      {isExpanded && visibleChildren.length > 0 && (
        <ul className="border-l border-slate-200 ml-[15px]">
          {visibleChildren.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              expandedIds={expandedIds}
              searchQuery={searchQuery}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function OrgUnitTree({
  roots,
  selectedOrgUnit,
  loadingRoots,
  rootsError,
  onSelect,
  onLoadChildren,
  onRetryRoots,
}: OrgUnitTreeProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredRoots = useMemo(() => {
    if (!normalizedQuery) return roots;
    return roots.filter((r) => nodeMatchesQuery(r, normalizedQuery));
  }, [roots, normalizedQuery]);

  const handleToggle = async (node: OrgUnitNode) => {
    const next = new Set(expandedIds);
    if (next.has(node.id)) {
      next.delete(node.id);
      setExpandedIds(next);
      return;
    }
    next.add(node.id);
    setExpandedIds(next);
    if (node.hasChildren && !node.isLoaded && !node.isLoading) {
      await onLoadChildren(node.id);
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter organisation units or code..."
          className="w-full h-8 pl-8 pr-7 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7] focus:bg-white transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="border border-slate-200 rounded-md bg-white max-h-[230px] overflow-y-auto p-1.5">
        {loadingRoots ? (
          <div className="space-y-2 p-2">
            <div className="h-5 bg-slate-100 rounded animate-pulse w-4/5" />
            <div className="h-5 bg-slate-100 rounded animate-pulse w-3/5 ml-4" />
            <div className="h-5 bg-slate-100 rounded animate-pulse w-2/3 ml-4" />
          </div>
        ) : rootsError ? (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded space-y-2">
            <p>{rootsError}</p>
            <button
              type="button"
              onClick={onRetryRoots}
              className="text-xs font-medium text-[#147CD7] hover:underline"
            >
              Retry loading organisation units
            </button>
          </div>
        ) : filteredRoots.length === 0 ? (
          <div className="p-3 text-xs text-slate-500 text-center">
            No matching organisation units found.
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filteredRoots.map((root) => (
              <TreeRow
                key={root.id}
                node={root}
                depth={0}
                selectedId={selectedOrgUnit?.id ?? null}
                expandedIds={expandedIds}
                searchQuery={normalizedQuery}
                onToggle={handleToggle}
                onSelect={onSelect}
              />
            ))}
          </ul>
        )}
      </div>

      {selectedOrgUnit && !selectedOrgUnit.code && (
        <div className="flex items-start gap-2 p-2 rounded-md border border-amber-200 bg-amber-50 text-[12px] text-amber-900">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Selected unit has no HMIS <code className="font-mono">code</code>. Local verification
            works, but remote HMIS submission requires an OrgUnit code.
          </span>
        </div>
      )}
    </div>
  );
}
