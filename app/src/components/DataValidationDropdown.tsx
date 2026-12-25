// DataValidationDropdown

interface Props {
  x?: number;
  y?: number;
  width?: number;
  items: string[];
  onSelect: (value: string) => void;
  onClose: () => void;
}

export function DataValidationDropdown({ x = 0, y = 0, width = 160, items, onSelect, onClose }: Props) {
  return (
    <>
      <div
        style={{ position: 'fixed', inset: 0, zIndex: 200 }}
        onMouseDown={onClose}
      />
      <div
        style={{
          position: 'absolute',
          left: x,
          top: y,
          minWidth: width,
          maxHeight: 220,
          overflowY: 'auto',
          background: 'var(--fs-bg, #1e1e2e)',
          border: '1px solid var(--fs-border, #333)',
          borderRadius: 4,
          boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
          zIndex: 201,
        }}
      >
        {items.length === 0 ? (
          <div style={{ padding: '6px 10px', fontSize: 12, color: 'var(--fs-text-muted)' }}>No items</div>
        ) : (
          items.map((item) => (
            <div
              key={item}
              onMouseDown={(e) => {
                e.stopPropagation();
                onSelect(item);
              }}
              style={{
                padding: '6px 10px',
                fontSize: 12,
                cursor: 'pointer',
                color: 'var(--fs-text, #eee)'
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--fs-accent, #16a06d)'; (e.currentTarget as HTMLElement).style.color = 'var(--fs-accent-foreground, #000)'; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'transparent'; (e.currentTarget as HTMLElement).style.color = 'var(--fs-text, #eee)'; }}
            >
              {item}
            </div>
          ))
        )}
      </div>
    </>
  );
}
