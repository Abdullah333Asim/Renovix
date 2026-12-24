import { useState, useMemo } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { Search, X, Plus } from 'lucide-react';
import {
  CATALOG_ITEMS,
  CATALOG_CATEGORIES,
  getTemplatesForGroup,
} from '../../catalog/furnitureCatalog';
import type {
  CatalogCategoryFilter,
  CatalogTemplate,
} from '../../catalog/furnitureCatalog';
import { useRoomStore } from '../../store/roomStore';
import { FurnitureThumbnail } from '../../catalog/furnitureThumbnails';

const CATEGORY_LABELS: Record<CatalogCategoryFilter, string> = {
  All: 'All',
  Seating: 'Seating',
  Tables: 'Tables',
  Storage: 'Storage',
  Lighting: 'Lighting',
  'Decor & Greenery': 'Decor',
  Beds: 'Beds',
};

export function FurnitureCatalogSidebar() {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<CatalogCategoryFilter>('All');
  const addFurnitureItem = useRoomStore((s) => s.addFurnitureItem);

  const filteredItems = useMemo(() => {
    let items = getTemplatesForGroup(activeCategory);

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          (item.tags && item.tags.some((t) => t.toLowerCase().includes(q)))
      );
    }

    return items;
  }, [activeCategory, searchQuery]);

  const handleDragStart = (e: DragEvent<HTMLDivElement>, template: CatalogTemplate) => {
    e.dataTransfer.setData('application/renovix-template', template.id);
    e.dataTransfer.setData('text/plain', template.id);
    e.dataTransfer.effectAllowed = 'copy';
    e.currentTarget.style.opacity = '0.5';
  };

  const handleDragEnd = (e: DragEvent<HTMLDivElement>) => {
    e.currentTarget.style.opacity = '1';
  };

  const handleSpawnCenter = (templateId: string) => {
    addFurnitureItem(templateId, [0, 0, 0]);
  };

  const handleCardKeyDown = (e: KeyboardEvent<HTMLDivElement>, templateId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleSpawnCenter(templateId);
    }
  };

  return (
    <div className="dock-panel dock-panel-fade" id="furniture-catalog-sidebar">
      {/* Header */}
      <div className="dock-header">
        <div className="dock-title-group">
          <h2 className="dock-title">Catalog</h2>
        </div>
        <span className="dock-count">{CATALOG_ITEMS.length}</span>
      </div>

      {/* Search */}
      <div className="catalog-search-wrap">
        <div className="search-box">
          <Search size={13} className="search-icon" aria-hidden="true" />
          <input
            type="text"
            placeholder="Search furniture…"
            aria-label="Search furniture catalog"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="search-input"
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              title="Clear search"
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Pills (Wrapping 2-Row Bar — Zero Clipping) */}
      <div className="catalog-category-pills" role="group" aria-label="Furniture categories">
        {CATALOG_CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              aria-pressed={isActive}
              className={`category-pill ${isActive ? 'active' : ''}`}
              onClick={() => setActiveCategory(cat)}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          );
        })}
      </div>

      {/* Items Grid */}
      <div className="catalog-grid-container">
        {filteredItems.length === 0 ? (
          <div className="catalog-empty-state">
            <p className="text-xs text-stone-400">No matching items</p>
            <button
              type="button"
              className="clear-filter-btn"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('All');
              }}
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="catalog-grid">
            {filteredItems.map((template) => {
              const [w, , d] = template.defaultDimensions;
              return (
                <div
                  key={template.id}
                  role="button"
                  tabIndex={0}
                  className="catalog-card"
                  draggable
                  onDragStart={(e) => handleDragStart(e, template)}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleSpawnCenter(template.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, template.id)}
                  title={`Click to add ${template.name} or drag into room`}
                >
                  <div className="card-thumb-wrap">
                    <FurnitureThumbnail
                      templateId={template.id}
                      category={template.category}
                    />
                    <span className="card-hover-cue" aria-hidden="true">
                      <Plus size={11} />
                    </span>
                  </div>

                  <div className="card-body">
                    <span className="card-title">{template.name}</span>
                    <span className="card-dim">
                      {w.toFixed(1)} × {d.toFixed(1)} m
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
