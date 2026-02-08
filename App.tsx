import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  MoreHorizontal, 
  Plus, 
  Trash2, 
  Edit2, 
  Home,
  CornerUpLeft,
  Search,
  Loader2,
  FolderOpen,
  FolderInput,
  Check,
  X,
  ChevronRight,
  ChevronDown,
  Box,
  ArrowRight,
  Hash,
  Download
} from 'lucide-react';
import { 
  useQuery, 
  useMutation, 
  useQueryClient, 
  QueryClient, 
  QueryClientProvider 
} from '@tanstack/react-query';

// --- Types ---
interface Item {
  _id: string;
  name: string;
  icon: string;
  quantity: number;
  parent_id: string | null;
  isPending?: boolean; // UI state for optimistic items
}

// --- Mock Database & API Layer (Simulating Server) ---
let MOCK_DB: Item[] = [
  { _id: '1', name: 'Electronics', icon: '🔌', quantity: 0, parent_id: null },
  { _id: '2', name: 'Office Supplies', icon: '📎', quantity: 0, parent_id: null },
  { _id: '11', name: 'Laptops', icon: '💻', quantity: 5, parent_id: '1' },
  { _id: '12', name: 'Cables', icon: '🧵', quantity: 50, parent_id: '1' },
  { _id: '21', name: 'Paper', icon: '📄', quantity: 500, parent_id: '2' },
  { _id: '22', name: 'Notebooks', icon: '📒', quantity: 20, parent_id: '2' },
];

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const api = {
  fetchItems: async (parentId: string | null) => {
    await delay(600); 
    return MOCK_DB.filter(i => i.parent_id === parentId);
  },

  // Fetch all items to build the directory tree for moving
  fetchAllItems: async () => {
    await delay(600);
    return [...MOCK_DB];
  },
  
  createItem: async (item: Omit<Item, '_id'>) => {
    await delay(800);
    const newItem = { ...item, _id: Math.random().toString(36).substr(2, 9) };
    MOCK_DB.push(newItem);
    return newItem;
  },

  updateItem: async (item: Partial<Item> & { _id: string }) => {
    await delay(500);
    const index = MOCK_DB.findIndex(i => i._id === item._id);
    if (index === -1) throw new Error("Not found");
    MOCK_DB[index] = { ...MOCK_DB[index], ...item };
    return MOCK_DB[index];
  },

  deleteItem: async (id: string) => {
    await delay(500);
    const deleteRecursive = (targetId: string) => {
      const children = MOCK_DB.filter(i => i.parent_id === targetId);
      children.forEach(c => deleteRecursive(c._id));
      MOCK_DB = MOCK_DB.filter(i => i._id !== targetId);
    };
    deleteRecursive(id);
    return true;
  }
};

// --- React Query Client ---
const queryClient = new QueryClient();

// --- Custom Hooks ---

const useItems = (parentId: string | null) => {
  return useQuery({
    queryKey: ['items', parentId],
    queryFn: () => api.fetchItems(parentId),
    staleTime: 60000,
  });
};

const useAllItems = () => {
  return useQuery({
    queryKey: ['allItems'],
    queryFn: api.fetchAllItems,
    staleTime: 60000,
  });
};

const useCreateItem = (parentId: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.createItem,
    onMutate: async (newItemData) => {
      await queryClient.cancelQueries({ queryKey: ['items', parentId] });
      const previousItems = queryClient.getQueryData(['items', parentId]);
      queryClient.setQueryData(['items', parentId], (old: Item[] = []) => [
        ...old,
        { ...newItemData, _id: 'temp-' + Date.now(), isPending: true },
      ]);
      return { previousItems };
    },
    onError: (err, newItem, context) => {
      if (context?.previousItems) {
        queryClient.setQueryData(['items', parentId], context.previousItems);
      }
      alert('Failed to add item. Rolling back.');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['items', parentId] });
      queryClient.invalidateQueries({ queryKey: ['allItems'] }); // Refresh tree
    },
  });
};

const useUpdateItem = (parentId: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.updateItem,
    onMutate: async (updatedItem) => {
      await queryClient.cancelQueries({ queryKey: ['items', parentId] });
      const previousItems = queryClient.getQueryData(['items', parentId]);
      queryClient.setQueryData(['items', parentId], (old: Item[] = []) => 
        old.map(item => item._id === updatedItem._id ? { ...item, ...updatedItem } : item)
      );
      return { previousItems };
    },
    onError: (err, newItem, context) => {
      if (context?.previousItems) {
        queryClient.setQueryData(['items', parentId], context.previousItems);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['items', parentId] });
      queryClient.invalidateQueries({ queryKey: ['allItems'] });
    },
  });
};

const useDeleteItem = (parentId: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.deleteItem,
    onMutate: async (itemId) => {
      await queryClient.cancelQueries({ queryKey: ['items', parentId] });
      const previousItems = queryClient.getQueryData(['items', parentId]);
      queryClient.setQueryData(['items', parentId], (old: Item[] = []) => 
        old.filter(item => item._id !== itemId)
      );
      return { previousItems };
    },
    onError: (err, itemId, context) => {
      if (context?.previousItems) queryClient.setQueryData(['items', parentId], context.previousItems);
      alert("Delete failed.");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['items', parentId] });
      queryClient.invalidateQueries({ queryKey: ['allItems'] });
    },
  });
};

// --- New Move Hook ---
const useMoveItem = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ item, newParentId }: { item: Item, newParentId: string | null }) => {
      return api.updateItem({ _id: item._id, parent_id: newParentId });
    },
    onMutate: async ({ item, newParentId }) => {
      const oldParentId = item.parent_id;

      // Cancel queries for both source and destination
      await queryClient.cancelQueries({ queryKey: ['items', oldParentId] });
      await queryClient.cancelQueries({ queryKey: ['items', newParentId] });

      // Snapshot
      const previousOld = queryClient.getQueryData(['items', oldParentId]);
      const previousNew = queryClient.getQueryData(['items', newParentId]);

      // 1. Remove from Old Parent List (Immediate feedback in current view)
      queryClient.setQueryData(['items', oldParentId], (old: Item[] = []) => 
        old.filter(i => i._id !== item._id)
      );

      // 2. Add to New Parent List (if cached)
      // This ensures if we navigate there immediately, we see it
      if (queryClient.getQueryData(['items', newParentId])) {
        queryClient.setQueryData(['items', newParentId], (dest: Item[] = []) => [
          ...dest,
          { ...item, parent_id: newParentId, isPending: true }
        ]);
      }

      return { previousOld, previousNew, oldParentId, newParentId };
    },
    onError: (err, vars, context) => {
      // Rollback
      if (context) {
        queryClient.setQueryData(['items', context.oldParentId], context.previousOld);
        if (context.newParentId !== undefined) {
           queryClient.setQueryData(['items', context.newParentId], context.previousNew);
        }
      }
      alert("Move failed");
    },
    onSettled: (data, err, vars) => {
      queryClient.invalidateQueries({ queryKey: ['items', vars.item.parent_id] });
      queryClient.invalidateQueries({ queryKey: ['items', vars.newParentId] });
      queryClient.invalidateQueries({ queryKey: ['allItems'] });
    },
  });
};

// --- Components ---

// Search Results List Component (Reusable for Mobile & Desktop)
const SearchResultsList = ({ 
  items, 
  onItemClick, 
  getPathString 
}: { 
  items: Item[], 
  onItemClick: (item: Item) => void,
  getPathString: (id: string | null) => string
}) => {
  return (
    <div className="pb-20 md:pb-0">
      {items.length > 0 ? (
        items.map(item => (
          <div 
            key={item._id}
            onMouseDown={(e) => { e.preventDefault(); onItemClick(item); }}
            className="px-4 py-4 md:py-3 hover:bg-blue-50 cursor-pointer border-b border-gray-50 last:border-0 group active:bg-blue-100 transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="text-2xl md:text-xl shrink-0">{item.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="text-base md:text-sm font-medium text-gray-900 group-hover:text-blue-700 truncate">{item.name}</div>
                <div className="text-xs text-gray-400 flex items-center gap-1 truncate mt-0.5">
                  <span>In:</span>
                  <span className="font-medium text-gray-500">{getPathString(item.parent_id)}</span>
                </div>
              </div>
              <ArrowRight size={16} className="text-gray-300 group-hover:text-blue-500 md:opacity-0 md:group-hover:opacity-100 transition-all" />
            </div>
          </div>
        ))
      ) : (
        <div className="px-4 py-12 text-center">
          <div className="bg-gray-50 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3">
            <Search className="text-gray-400" size={20} />
          </div>
          <p className="text-gray-500 font-medium">No results found</p>
          <p className="text-sm text-gray-400 mt-1">Try a different keyword</p>
        </div>
      )}
    </div>
  );
};

// Recursive Tree Node Component for Move Modal
const TreeNode = ({ 
  item, 
  level = 0, 
  selectedId, 
  onSelect, 
  childNodes,
  expandedIds,
  toggleExpand
}: { 
  item: Item | null, // null represents Root
  level: number, 
  selectedId: string | null, 
  onSelect: (id: string | null) => void,
  childNodes: (parentId: string | null) => Item[],
  expandedIds: Set<string>,
  toggleExpand: (id: string) => void
}) => {
  const itemId = item ? item._id : null;
  const children = childNodes(itemId);
  const hasChildren = children.length > 0;
  const isExpanded = itemId === null ? true : expandedIds.has(itemId);
  const isSelected = selectedId === itemId;

  return (
    <div className="select-none">
      <div 
        className={`flex items-center py-2 px-4 cursor-pointer transition-colors ${isSelected ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50 text-gray-700'}`}
        style={{ paddingLeft: `${Math.max(1, level * 1.5)}rem` }}
        onClick={() => onSelect(itemId)}
      >
        <button 
          className={`p-1 mr-1 rounded hover:bg-black/5 text-gray-400 ${hasChildren ? '' : 'opacity-0 pointer-events-none'}`}
          onClick={(e) => {
            e.stopPropagation();
            if (itemId) toggleExpand(itemId);
          }}
        >
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        
        <span className="mr-2 text-lg">
          {item ? item.icon : '🏠'}
        </span>
        <span className={`text-sm truncate font-medium ${isSelected ? 'text-blue-700' : ''}`}>
          {item ? item.name : 'Root'}
        </span>
        {isSelected && <Check size={16} className="ml-auto text-blue-600" />}
      </div>

      {isExpanded && children.map(child => (
        <TreeNode 
          key={child._id} 
          item={child} 
          level={level + 1} 
          selectedId={selectedId} 
          onSelect={onSelect}
          childNodes={childNodes}
          expandedIds={expandedIds}
          toggleExpand={toggleExpand}
        />
      ))}
    </div>
  );
};

function ItemManager() {
  const [currentParentId, setCurrentParentId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<Item[]>([]);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [lastUsedIcon, setLastUsedIcon] = useState('📦');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  
  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  // Move Modal State
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [movingItem, setMovingItem] = useState<Item | null>(null);
  const [moveSearchQuery, setMoveSearchQuery] = useState('');
  const [selectedMoveTarget, setSelectedMoveTarget] = useState<string | null>(null);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());

  // Data Hooks
  const { data: items = [], isLoading, isFetching } = useItems(currentParentId);
  const { data: allItems = [] } = useAllItems(); // For the move tree & global search
  
  const createMutation = useCreateItem(currentParentId);
  const updateMutation = useUpdateItem(currentParentId);
  const deleteMutation = useDeleteItem(currentParentId);
  const moveMutation = useMoveItem();

  // --- Search & Navigation Logic ---

  // Calculate full breadcrumb path for a given parentId
  const getPathChain = (parentId: string | null): Item[] => {
    if (!parentId) return [];
    const path: Item[] = [];
    let currentId = parentId;
    
    // Safety break to prevent infinite loops in bad data
    let depth = 0;
    while(currentId && depth < 50) {
      const found = allItems.find(i => i._id === currentId);
      if (!found) break;
      path.unshift(found);
      currentId = found.parent_id;
      depth++;
    }
    return path;
  };

  // Generate text representation of path (e.g. "Home > Electronics")
  const getPathString = (parentId: string | null) => {
    const chain = getPathChain(parentId);
    if (chain.length === 0) return 'Home';
    return 'Home > ' + chain.map(i => i.name).join(' > ');
  };

  const handleGlobalSearchClick = (item: Item) => {
    const parentId = item.parent_id;
    
    // 1. Update Breadcrumbs (Logic to reconstruct navigation state)
    const newBreadcrumbs = getPathChain(parentId);
    setBreadcrumbs(newBreadcrumbs);
    
    // 2. Navigate
    setCurrentParentId(parentId);
    
    // 3. Reset Search
    setSearchQuery('');
    setIsSearchFocused(false);
    
    // 4. Highlight the item
    setHighlightedId(item._id);
    setTimeout(() => setHighlightedId(null), 2000);
  };

  const filteredGlobalItems = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return allItems.filter(i => 
      i.name.toLowerCase().includes(searchQuery.toLowerCase())
    ).slice(0, 10); // Limit results
  }, [allItems, searchQuery]);


  // Navigation Logic
  const handleNavigate = (item: Item) => {
    if (item.isPending) return;
    setCurrentParentId(item._id);
    setBreadcrumbs(prev => [...prev, item]);
  };

  const handleBreadcrumbClick = (index: number) => {
    if (index === -1) {
      setCurrentParentId(null);
      setBreadcrumbs([]);
    } else {
      const targetItem = breadcrumbs[index];
      setCurrentParentId(targetItem._id);
      setBreadcrumbs(prev => prev.slice(0, index + 1));
    }
  };

  // CRUD Handlers
  const handleCreateOrUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const name = formData.get('name') as string;
    const icon = (formData.get('icon') as string) || lastUsedIcon;
    const quantity = Number(formData.get('quantity'));

    if (editingItem) {
      updateMutation.mutate({ _id: editingItem._id, name, icon, quantity });
    } else {
      setLastUsedIcon(icon); // Save last used icon
      createMutation.mutate({ name, icon, quantity, parent_id: currentParentId });
    }
    closeModal();
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Delete this item?')) {
      deleteMutation.mutate(id);
    }
  };

  // Recursive Quantity Calculation
  const handleCalculateTotal = () => {
    let sum = 0;
    
    const getRecursiveSum = (parentId: string | null) => {
      const children = allItems.filter(item => item.parent_id === parentId);
      children.forEach(child => {
        sum += (child.quantity || 0);
        getRecursiveSum(child._id); // Recurse
      });
    };

    getRecursiveSum(currentParentId);
    
    setToastMessage(`Total Recursive Quantity: ${sum}`);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // --- EXPORT FUNCTIONALITY ---
  const handleExport = () => {
    // Recursive function to build the tree text
    const generateLines = (parentId: string | null, depth: number): string[] => {
      const children = allItems.filter(i => i.parent_id === parentId);
      let lines: string[] = [];
      children.forEach(child => {
        const indent = "  ".repeat(depth);
        // Format: - [Icon] Name (Quantity)
        lines.push(`${indent}- [${child.icon}] ${child.name} (${child.quantity})`);
        lines = lines.concat(generateLines(child._id, depth + 1));
      });
      return lines;
    };

    const textContent = generateLines(null, 0).join('\n');
    
    // Create download trigger
    const blob = new Blob([textContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'home_items.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Move Logic
  const openMoveModal = (item: Item, e: React.MouseEvent) => {
    e.stopPropagation();
    setMovingItem(item);
    setSelectedMoveTarget(item.parent_id); // Default to current parent
    setMoveSearchQuery('');
    setExpandedFolderIds(new Set()); // Reset expansions or maybe expand path to current?
    setIsMoveModalOpen(true);
  };

  const confirmMove = () => {
    if (!movingItem) return;
    if (selectedMoveTarget === movingItem._id) {
       alert("Cannot move item into itself.");
       return;
    }
    
    // Check if moving into a child (prevent circular dependency)
    let curr = allItems.find(i => i._id === selectedMoveTarget);
    let invalid = false;
    while(curr) {
      if (curr._id === movingItem._id) {
        invalid = true;
        break;
      }
      curr = allItems.find(i => i._id === curr?.parent_id);
    }

    if (invalid) {
      alert("Cannot move an item into its own child.");
      return;
    }

    moveMutation.mutate({ item: movingItem, newParentId: selectedMoveTarget });
    setIsMoveModalOpen(false);
    setMovingItem(null);
  };

  // Helper for Move Tree
  const getChildNodes = (parentId: string | null) => {
    return allItems.filter(i => i.parent_id === parentId);
  };

  const toggleExpand = (id: string) => {
    const next = new Set(expandedFolderIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedFolderIds(next);
  };

  const filteredMoveItems = useMemo(() => {
    if (!moveSearchQuery.trim()) return null;
    return allItems.filter(i => 
      i.name.toLowerCase().includes(moveSearchQuery.toLowerCase()) && 
      i._id !== movingItem?._id // Exclude self
    );
  }, [allItems, moveSearchQuery, movingItem]);


  const openEdit = (item: Item, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingItem(item);
    setIsModalOpen(true);
  };

  const openCreate = () => {
    setEditingItem(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingItem(null);
  };

  const getCurrentTitle = () => breadcrumbs.length === 0 ? 'Inventory' : breadcrumbs[breadcrumbs.length - 1].name;
  const getCurrentIcon = () => breadcrumbs.length === 0 ? '🏠' : breadcrumbs[breadcrumbs.length - 1].icon;

  return (
    <div className="min-h-screen bg-white pb-32 md:pb-24">
      
      {/* Navbar */}
      <nav className="sticky top-0 z-50 bg-white/90 backdrop-blur border-b border-gray-100 px-4 h-14 flex items-center justify-between gap-4">
        
        {/* Breadcrumbs (Left) - Hidden on mobile if search is focused */}
        <div className={`flex items-center gap-1 text-sm text-gray-500 overflow-x-auto no-scrollbar mask-gradient flex-1 min-w-0 transition-opacity duration-200 ${isSearchFocused ? 'opacity-0 hidden md:flex md:opacity-100' : 'opacity-100'}`}>
          <button 
            onClick={() => handleBreadcrumbClick(-1)}
            className={`flex items-center gap-1 hover:bg-gray-100 px-2 py-1 rounded transition-colors shrink-0 ${currentParentId === null ? 'text-gray-900 font-semibold' : ''}`}
          >
            <Home size={16} />
          </button>
          {breadcrumbs.map((crumb, index) => (
            <React.Fragment key={crumb._id}>
              <span className="text-gray-300 shrink-0">/</span>
              <button 
                onClick={() => handleBreadcrumbClick(index)}
                className={`flex items-center gap-1 hover:bg-gray-100 px-2 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${index === breadcrumbs.length - 1 ? 'text-gray-900 font-semibold' : ''}`}
              >
                <span>{crumb.icon}</span>
                <span className="max-w-[100px] truncate">{crumb.name}</span>
              </button>
            </React.Fragment>
          ))}
        </div>

        {/* Right Action Area (Export + Search) */}
        <div 
          className={`flex items-center gap-2 relative transition-all duration-300 ${isSearchFocused ? 'w-full md:w-auto' : 'w-auto'}`}
        >
          {/* Export Button - Hidden when searching on mobile to give space */}
          <button 
            onClick={handleExport}
            className={`p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-all ${isSearchFocused ? 'hidden md:block' : 'block'}`}
            title="Export to TXT"
          >
            <Download size={20} />
          </button>

          {/* Search Bar */}
          <div 
            className={`${isSearchFocused ? 'flex-1 md:w-auto' : ''}`}
            onClick={() => {
              if (!isSearchFocused) {
                setIsSearchFocused(true);
                setTimeout(() => searchInputRef.current?.focus(), 50);
              }
            }}
          >
            <div className={`flex items-center bg-gray-100 rounded-lg transition-all ${isSearchFocused ? 'px-3 py-2 bg-white ring-2 ring-gray-900 md:bg-gray-100 md:ring-0' : 'px-2 py-2 cursor-pointer hover:bg-gray-200'}`}>
              <Search size={16} className={`shrink-0 transition-colors ${isSearchFocused ? 'text-gray-900' : 'text-gray-500'}`} />
              <input 
                ref={searchInputRef}
                type="text"
                placeholder="Search..."
                className={`bg-transparent border-none focus:outline-none ml-2 placeholder-gray-400 transition-all text-base md:text-sm ${isSearchFocused ? 'w-full' : 'w-0 opacity-0 md:w-32 md:opacity-100'}`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setIsSearchFocused(true)}
              />
              {isSearchFocused && searchQuery && (
                 <button onClick={(e) => { e.stopPropagation(); setSearchQuery(''); searchInputRef.current?.focus(); }} className="p-0.5 rounded-full hover:bg-gray-200 ml-2">
                   <X size={14} className="text-gray-500" />
                 </button>
              )}
              {isSearchFocused && (
                 <button 
                  onClick={(e) => { 
                    e.stopPropagation(); 
                    setIsSearchFocused(false); 
                    setSearchQuery(''); 
                  }} 
                  className="text-sm text-gray-500 ml-3 font-medium whitespace-nowrap hover:text-gray-900"
                >
                  Cancel
                </button>
              )}
            </div>

            {/* DESKTOP Search Results Dropdown (Inside Nav) */}
            {isSearchFocused && searchQuery && (
              <div className="hidden md:block absolute top-full right-0 w-96 mt-2 bg-white rounded-xl shadow-2xl border border-gray-100 overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200">
                 <div className="max-h-[60vh] overflow-y-auto">
                   <SearchResultsList items={filteredGlobalItems} onItemClick={handleGlobalSearchClick} getPathString={getPathString} />
                 </div>
              </div>
            )}
          </div>
        </div>

      </nav>

      {/* MOBILE Search Results Overlay (Outside Nav to prevent clipping) */}
      {isSearchFocused && searchQuery && (
        <div className="md:hidden fixed inset-x-0 top-14 bottom-0 bg-white z-40 overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200 border-t border-gray-100">
           <SearchResultsList items={filteredGlobalItems} onItemClick={handleGlobalSearchClick} getPathString={getPathString} />
        </div>
      )}

      {/* Mobile Dimmed Background when focused but empty */}
      {isSearchFocused && !searchQuery && (
         <div className="md:hidden fixed inset-0 top-14 bg-white/80 backdrop-blur-sm z-30" onClick={() => setIsSearchFocused(false)} />
      )}

      {/* Main Content */}
      <main className="max-w-4xl mx-auto mt-8 px-4 sm:px-8">
        {breadcrumbs.length > 0 && (
          <header className="mb-6 flex items-end gap-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <div className="text-5xl select-none">{getCurrentIcon()}</div>
            <div className="flex-1 pb-1 min-w-0">
              <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 tracking-tight truncate">{getCurrentTitle()}</h1>
            </div>
          </header>
        )}

        <div className="flex items-center text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2 px-3">
          <div className="flex-1">Name</div>
          <div className="w-16 text-right mr-10 sm:mr-14">Qty</div>
        </div>

        <div className="space-y-1">
          {isLoading && items.length === 0 ? (
            [1, 2, 3].map(i => <div key={i} className="h-14 bg-gray-50 rounded-xl animate-pulse" />)
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-gray-400 border-2 border-dashed border-gray-100 rounded-xl">
              <FolderOpen className="w-10 h-10 mx-auto mb-2 text-gray-200" />
              <p>Empty folder</p>
              <button onClick={openCreate} className="mt-2 text-sm text-gray-900 font-medium hover:underline">Create new item</button>
            </div>
          ) : (
            items.map((item) => (
              <div 
                key={item._id}
                onClick={() => handleNavigate(item)}
                className={`group flex items-center py-3 px-3 hover:bg-gray-50 active:bg-gray-100 active:scale-[0.99] rounded-xl cursor-pointer transition-all duration-300 border border-transparent hover:border-gray-100 ${
                  item.isPending ? 'opacity-60 bg-gray-50' : ''
                } ${
                  highlightedId === item._id ? 'bg-yellow-50 ring-2 ring-yellow-200 scale-[1.01]' : ''
                }`}
              >
                <div className="flex-1 flex items-center gap-3 min-w-0">
                  <span className="text-2xl w-8 flex justify-center shrink-0">{item.icon}</span>
                  <span className={`text-gray-700 font-medium truncate text-base ${item.isPending ? 'italic' : ''}`}>{item.name}</span>
                  {item.isPending && <Loader2 className="w-3 h-3 animate-spin text-gray-400" />}
                </div>
                <div className="w-16 text-right mr-4 sm:mr-8 text-sm text-gray-500 font-mono group-hover:text-gray-900">
                  {item.quantity > 0 ? item.quantity : <span className="text-gray-300">-</span>}
                </div>
                <div className="relative group/menu w-8 h-8 flex items-center justify-center">
                  <button 
                    onClick={(e) => { e.stopPropagation(); }}
                    className="p-1.5 rounded-md text-gray-300 hover:bg-gray-200 hover:text-gray-600 transition-colors"
                  >
                    <MoreHorizontal size={20} />
                  </button>
                  <div className="absolute right-0 top-8 w-40 bg-white border border-gray-100 shadow-xl rounded-xl py-1 hidden group-hover/menu:block z-20 origin-top-right animate-in fade-in zoom-in-95 duration-100">
                    <button onClick={(e) => openEdit(item, e)} className="w-full text-left px-4 py-2.5 text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-2">
                      <Edit2 size={14} /> Rename
                    </button>
                    <button onClick={(e) => openMoveModal(item, e)} className="w-full text-left px-4 py-2.5 text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-2">
                      <FolderInput size={14} /> Move to...
                    </button>
                    <div className="h-px bg-gray-100 my-1" />
                    <button onClick={(e) => handleDelete(item._id, e)} className="w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2">
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <button 
          onClick={openCreate}
          className="mt-4 flex items-center gap-3 py-3 px-3 text-gray-400 hover:text-gray-800 hover:bg-gray-50 w-full text-left rounded-xl transition-colors group border border-dashed border-gray-200 hover:border-gray-300 md:hidden"
        >
          <div className="w-8 flex justify-center"><Plus size={20} /></div>
          <span className="text-sm font-medium">New Page</span>
        </button>
      </main>

      {/* Fixed Bottom Buttons (FABs) */}
      <div className="fixed bottom-6 left-6 z-40">
        <button 
          onClick={handleCalculateTotal}
          className="w-14 h-14 bg-white text-gray-900 rounded-full shadow-xl border border-gray-100 flex items-center justify-center hover:scale-105 active:scale-95 transition-all"
        >
          <Hash size={24} />
        </button>
      </div>

      <div className="fixed bottom-6 right-6 z-40">
        <button 
          onClick={openCreate}
          className="w-14 h-14 bg-gray-900 text-white rounded-full shadow-xl shadow-gray-900/20 flex items-center justify-center hover:bg-black hover:scale-105 active:scale-95 transition-all"
        >
          <Plus size={28} />
        </button>
      </div>

      {/* Toast Message */}
      {toastMessage && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-full shadow-2xl z-50 animate-in slide-in-from-bottom-5 fade-in duration-300 font-medium text-sm flex items-center gap-3 whitespace-nowrap">
           <Hash size={16} className="text-gray-400" />
           {toastMessage}
        </div>
      )}

      {/* Edit/Create Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="absolute inset-0" onClick={closeModal} />
          <div className="bg-white w-full sm:rounded-2xl sm:max-w-md overflow-hidden animate-in slide-in-from-bottom-10 sm:slide-in-from-bottom-5 duration-300 shadow-2xl rounded-t-2xl relative z-10">
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <h3 className="font-semibold text-gray-900">{editingItem ? 'Edit Item' : 'New Item'}</h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 p-1 bg-gray-100 rounded-full"><CornerUpLeft size={18} /></button>
            </div>
            <form onSubmit={handleCreateOrUpdate} className="p-6 space-y-6">
              <div className="flex gap-4">
                <div className="w-20 space-y-1.5">
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wide">Icon</label>
                  <input type="text" name="icon" defaultValue={editingItem?.icon || lastUsedIcon} className="w-full h-12 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900 text-center text-2xl bg-gray-50 focus:bg-white transition-all" />
                </div>
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wide">Name</label>
                  <input type="text" name="name" defaultValue={editingItem?.name} autoFocus required placeholder="e.g. Project Docs" className="w-full h-12 px-4 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900 bg-gray-50 focus:bg-white transition-all text-gray-800" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wide">Quantity</label>
                <div className="flex items-center gap-3">
                   <button type="button" className="w-12 h-12 rounded-xl border border-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-100 active:bg-gray-200 active:scale-95 transition-all text-xl" onClick={(e) => {const input = e.currentTarget.parentElement?.querySelector('input');if(input) input.value = Math.max(0, Number(input.value) - 1).toString();}}>−</button>
                   <input type="number" name="quantity" defaultValue={editingItem ? editingItem.quantity : 1} className="flex-1 h-12 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900 font-mono text-center text-lg bg-gray-50 focus:bg-white" />
                  <button type="button" className="w-12 h-12 rounded-xl border border-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-100 active:bg-gray-200 active:scale-95 transition-all text-xl" onClick={(e) => {const input = e.currentTarget.parentElement?.querySelector('input');if(input) input.value = (Number(input.value) + 1).toString();}}>+</button>
                </div>
              </div>
              <div className="pt-2">
                <button type="submit" className="w-full py-4 text-base font-semibold text-white bg-gray-900 hover:bg-black active:scale-[0.98] rounded-xl shadow-lg transition-all">{editingItem ? 'Save Changes' : 'Create Item'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move Full-Screen Modal */}
      {isMoveModalOpen && (
        <div className="fixed inset-0 z-[60] bg-white flex flex-col animate-in fade-in duration-200">
          {/* Header */}
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between bg-white/80 backdrop-blur-sm sticky top-0 z-10">
            <h3 className="font-semibold text-gray-900 flex items-center gap-2">
              Moving <span className="bg-gray-100 px-2 py-0.5 rounded text-sm font-normal">{movingItem?.icon} {movingItem?.name}</span>
            </h3>
            <button 
              onClick={() => setIsMoveModalOpen(false)}
              className="p-2 rounded-full hover:bg-gray-100 text-gray-500"
            >
              <X size={20} />
            </button>
          </div>

          {/* Search */}
          <div className="p-4 border-b border-gray-100">
            <div className="relative">
              <Search className="absolute left-3 top-3 text-gray-400" size={18} />
              <input 
                type="text" 
                placeholder="Search destination..." 
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                value={moveSearchQuery}
                onChange={(e) => setMoveSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {/* Tree / List */}
          <div className="flex-1 overflow-y-auto p-2">
            <div className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2 px-4 mt-2">Select Destination</div>
            
            {moveSearchQuery.trim() ? (
              // Flat Search Results
              <div className="space-y-1">
                {filteredMoveItems?.length === 0 ? (
                  <div className="p-8 text-center text-gray-400">No folders found</div>
                ) : (
                  filteredMoveItems?.map(item => (
                    <div 
                      key={item._id}
                      onClick={() => setSelectedMoveTarget(item._id)}
                      className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer ${selectedMoveTarget === item._id ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50'}`}
                    >
                      <span className="text-xl">{item.icon}</span>
                      <div className="flex-1">
                        <div className="font-medium">{item.name}</div>
                        <div className="text-xs text-gray-400">ID: {item._id}</div>
                      </div>
                      {selectedMoveTarget === item._id && <Check size={18} />}
                    </div>
                  ))
                )}
              </div>
            ) : (
              // Recursive Tree
              <div className="space-y-1">
                 {/* Root Option */}
                 <TreeNode 
                    item={null}
                    level={0}
                    selectedId={selectedMoveTarget}
                    onSelect={setSelectedMoveTarget}
                    childNodes={getChildNodes}
                    expandedIds={expandedFolderIds}
                    toggleExpand={toggleExpand}
                 />
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="p-4 border-t border-gray-100 bg-gray-50/50 safe-area-pb">
            <button 
              onClick={confirmMove}
              disabled={moveMutation.isPending}
              className="w-full py-3.5 bg-gray-900 text-white font-semibold rounded-xl hover:bg-black active:scale-[0.98] transition-all disabled:opacity-50 disabled:scale-100 flex items-center justify-center gap-2 shadow-lg shadow-gray-200"
            >
              {moveMutation.isPending ? <Loader2 className="animate-spin" /> : <FolderInput size={18} />}
              Move to {selectedMoveTarget === null ? 'Root' : allItems.find(i => i._id === selectedMoveTarget)?.name}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ItemManager />
    </QueryClientProvider>
  );
}